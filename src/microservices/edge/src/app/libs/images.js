import { createContext, useContext, useEffect, useState } from "react";
import { gameImagePath, readToken, remoteTargetNow, stateThumbnailPath, tokenFor } from "./api.js";
import { CLIENT, clientAddress } from "./client.js";

// LES IMAGES D'UN JEU — `GET /api/v1/retrogaming/{console}/roms/{ref}/images/{kind}?w=`
// (chantier 49), `kind` ∈ icon (carrée), background (16:9), logo (transparent) — et
// celles d'une console : les fonds de sa bande (`…/consoles/{id}/backgrounds/{nom}?w=`), ses huit emplacements.
// Un seul chargeur, par adresse.
//
// La route demande le jeton : une balise <img> ne peut pas le porter, donc
// `fetch`, puis `URL.createObjectURL` (plan du chantier 51, « Le chargement »).
// L'image reste en cache dans la page tant qu'un écran s'en sert, et se
// libère (`revokeObjectURL`) un moment après le dernier. Un 404 — le jeu n'a
// pas cette image, ou la route n'existe pas encore — se retient aussi : on ne
// redemande pas, et l'affiche générée prend la place.
//
// LE CACHE DU NAVIGATEUR D'ABORD (`#1088` ; le porteur, 2026-12-30 : « Est-ce qu'on peut faire en sorte que les images sont
// préchargées dans le cache du navigateur ? Les prochains jeux et consoles »). La route fait revalider chaque image : un aller-retour
// par image, même quand le navigateur l'avait. Une image à l'écran vient maintenant de sa copie, sans attendre, et le serveur dit ENSUITE
// si elle a changé : la nouvelle prend sa place (`verify`). Vérifiée depuis moins de FRESH_MS, elle ne se redemande pas. Et celles des
// pages d'après (libs/pager.js) entrent dans ce cache d'avance, sans se décoder ni rester en mémoire ici.

const LINGER_MS = 20000;
const FRESH_MS = 5 * 60 * 1000;
const entries = new Map();

// À CHACUNE SON TOUR, par rang : la page qu'on regarde, ses voisines, puis ce qui peut attendre (les pages d'après, la vérification d'une copie
// déjà montrée). Les deux premiers rangs se partagent PARALLEL places ; le dernier n'en a que FURTHER_PARALLEL, et seulement quand les autres
// n'ont plus rien en route depuis QUIET_MS : le réseau est d'abord à ce qu'on regarde.
export const SHOWN = 0;
export const BESIDE = 1;
export const FURTHER = 2;
const PARALLEL = 6;
const FURTHER_PARALLEL = 3;
const QUIET_MS = 400;
const turns = [[], [], []];
const running = [0, 0, 0];
let busyAt = 0;
let timer = 0;

const start = (rank) => {
    running[rank] += 1;
    turns[rank].shift()().catch(() => {}).finally(() => {
        running[rank] -= 1;
        busyAt = rank === FURTHER ? busyAt : performance.now();
        pump();
    });
};

const pump = () => {
    clearTimeout(timer);

    while (running[SHOWN] + running[BESIDE] < PARALLEL && (turns[SHOWN].length || turns[BESIDE].length)) {
        start(turns[SHOWN].length ? SHOWN : BESIDE);
    }

    if (running[SHOWN] + running[BESIDE] || !turns[FURTHER].length) {
        return;
    }
    const rest = busyAt + QUIET_MS - performance.now();

    if (rest > 0) {
        timer = setTimeout(pump, rest);

        return;
    }

    while (running[FURTHER] < FURTHER_PARALLEL && turns[FURTHER].length) {
        start(FURTHER);
    }
};

// L'économiseur de données de l'appareil, ou un réseau 2G : rien ne se charge d'avance au-delà des pages voisines.
const sparing = () => Boolean(navigator.connection?.saveData) || String(navigator.connection?.effectiveType || "").includes("2g");

// LE RANG DE CE QUI EST MONTÉ DESSOUS (libs/pager.js, `rankOf`) : les mêmes composants et la même règle de repli pour la page qu'on regarde et
// celles qu'on prépare.
export const Rank = createContext(SHOWN);

// PRENDRE SON TOUR (`job` rend une promesse) : une image, ou la liste qui dit lesquelles demander (les fonds d'une console, les jeux de celle qu'on
// va ouvrir). Rien ne part dans l'instant : une page montée le temps d'un rendu (la première d'une liste, avant la bonne) prenait les places de
// celle qu'on regarde.
export const takeTurn = (rank, job) => {
    if (rank !== FURTHER || !sparing()) {
        turns[rank].push(job);
        clearTimeout(timer);
        timer = setTimeout(pump, 0);
    }
};

const isFresh = (entry) => Date.now() - entry.checkedAt < FRESH_MS;
// Ce qui distingue une image de celle qui l'a remplacée à la même adresse : la date et la taille du fichier servi, que tout serveur laisse lire.
const stampOf = (response) => `${response.headers.get("last-modified")}/${response.headers.get("content-length")}`;
const tell = (entry) => entry.listeners.forEach((listener) => listener());

// « force-cache » prend la copie du navigateur, et le serveur s'il n'en a pas ; « no-cache » la fait confirmer (If-None-Match ou
// If-Modified-Since, 304 quand rien n'a changé), comme la route le demande.
const request = (entry, cache, priority, signal) => {
    // Une image d'un serveur fédéré administré d'ici (chantier 73), ou d'un serveur du client de la fédération : son
    // jeton à lui (tokenFor).
    const token = tokenFor(entry.path);

    return fetch(entry.path, { cache, priority, signal, headers: token ? { Authorization: `Bearer ${token}` } : {} });
};

// CE QUI A ÉTÉ RÉPONDU : une image, ou aucune (404). Une autre erreur (un 504 pendant que le kernel redémarre) n'apprend rien.
const take = async (entry, response) => {
    if (!response.ok && response.status !== 404 && response.status !== 405) {
        throw new Error(`image : ${response.status}`);
    }
    const blob = response.ok ? await response.blob() : null;
    const previous = entry.url;
    entry.stamp = stampOf(response);

    if (!blob?.type.startsWith("image/")) {
        Object.assign(entry, { state: "none", url: null, decoded: null });
    } else if (!entry.users) {
        // Préchargée : le navigateur l'a, rien à garder ici.
        entry.state = "idle";
    } else {
        // DÉCODÉE AVANT D'ÊTRE MONTRÉE (le porteur, 2026-12-07, les transitions) : une image donnée à l'écran dès
        // son arrivée se décode pendant le défilement, et la page saute une image ou la pose en deux temps.
        // Gardée tant que l'entrée vit : le navigateur garde le décodage d'une image qu'on tient.
        const url = URL.createObjectURL(blob);
        const decoded = new Image();
        decoded.src = url;
        await decoded.decode().catch(() => {});
        Object.assign(entry, { state: "ok", url, type: blob.type, decoded });
    }

    if (previous && previous !== entry.url) {
        setTimeout(() => URL.revokeObjectURL(previous), 1000);
    }
};

// LA COPIE DU NAVIGATEUR, VÉRIFIÉE APRÈS COUP : montrée sans attendre, elle a pu être remplacée depuis (le porteur : « Ça retourne toujours à
// l'image Astro Bot »).
const verify = async (entry) => {
    if (!entry.users || isFresh(entry)) {
        return;
    }
    const response = await request(entry, "no-cache", "low");

    if (stampOf(response) !== entry.stamp) {
        await take(entry, response);
        tell(entry);
    }
    entry.checkedAt = Date.now();
};

const load = async (entry, priority) => {
    // L'autre file l'a déjà prise, ou l'écran est parti avant son tour.
    if (entry.state !== "queued" || (!entry.users && !entry.waiting)) {
        entry.state = entry.state === "queued" ? "idle" : entry.state;

        return;
    }
    // Une image que cette page vient de remplacer (`#v=`) se demande au serveur : le navigateur a encore l'ancienne.
    const copied = entry.users > 0 && (isFresh(entry) || !entry.path.includes("#v="));
    entry.state = "loading";
    entry.stop = new AbortController();

    try {
        await take(entry, await request(entry, copied ? "force-cache" : "no-cache", priority, entry.stop.signal));

        if (!copied) {
            entry.checkedAt = Date.now();
        } else if (!isFresh(entry)) {
            turns[FURTHER].push(() => verify(entry));
        }
    } catch (error) {
        entry.state = "idle";

        // Celle d'une page d'après se redemandera quand on y viendra.
        if (error.name !== "AbortError" && entry.users > 0) {
            retryLater(entry);
        }
    }
    tell(entry);
};

const ask = (entry, rank = BESIDE) => {
    if (entry.state === "idle" || entry.state === "queued") {
        entry.state = "queued";
        takeTurn(rank, () => load(entry, rank === FURTHER ? "low" : "auto"));
    }
};

const retryLater = (entry) => {
    entry.failures = (entry.failures || 0) + 1;

    if (entry.failures > 3) {
        entry.state = "none";

        return;
    }
    setTimeout(() => entry.users > 0 && ask(entry), 2000 * entry.failures);
};

// Une entrée par adresse.
const entryFor = (path) => {
    if (!entries.has(path)) {
        entries.set(path, { path, state: "idle", url: null, type: "", users: 0, waiting: 0, checkedAt: 0, stamp: null, stop: null, listeners: new Set(), timer: null });
    }

    return entries.get(path);
};

// UNE IMAGE CHOISIE GARDE L'ADRESSE DE CELLE QU'ELLE REMPLACE. Deux choses, chacune à sa place (chantier 53, P12 ; le
// porteur : « Ça retourne toujours à l'image Astro Bot ») :
//   - LE NAVIGATEUR : la route répond `no-cache` et un ETag (api/console_images.go, serveChangingImage). La copie se montre, puis se fait
//     confirmer (`verify`) : 304 tant que rien n'a changé, la nouvelle image à sa place sinon, rechargement compris. La route répondait
//     `max-age=86400`, et un numéro dans l'adresse (`&v=`) ne tenait que le temps de la page : rechargée, elle reprenait
//     l'ancienne image dans le cache du navigateur, un jour durant ;
//   - CETTE PAGE : ses entrées sont gardées par adresse, et une image affichée garde la sienne tant qu'un écran la montre.
//     Après un remplacement, un numéro propre à chaque jeu et à chaque console, dans un fragment (`#v=`, qui ne part pas
//     au serveur et n'entre pas dans la clé du cache HTTP), donne une nouvelle entrée aux écrans qui la montrent ensuite :
//     la carte, la fiche, la bande, l'apparence.
const versions = new Map();
const versioned = (path, key) => (versions.get(key) ? `${path}#v=${versions.get(key)}` : path);
const bump = (key) => versions.set(key, (versions.get(key) || 0) + 1);

export const gamePath = (consoleId, reference, kind, width, game) => versioned(gameImagePath(consoleId, reference, kind, width, game), `game:${consoleId}/${reference}`);

// Oublier les images gardées d'un jeu (après qu'un administrateur les a changées) : la prochaine
// carte, fiche ou bande qui les montre les redemande. Celles affichées à l'instant restent jusqu'à
// ce qu'on les quitte.
export function forgetGameImages(consoleId, reference) {
    bump(`game:${consoleId}/${reference}`);
    const prefix = `/api/v1/retrogaming/${encodeURIComponent(consoleId)}/roms/${encodeURIComponent(reference)}/images/`;

    for (const [path, entry] of entries) {
        if (path.startsWith(prefix) && entry.users === 0) {
            if (entry.url) {
                URL.revokeObjectURL(entry.url);
            }
            entries.delete(path);
        }
    }
}
// `server` : le serveur fédéré qui prête le fond d'une console qui n'a aucune image ici (sa liste le nomme, `#740`) —
// le kernel relaie l'image de chez lui.
export const consoleBackgroundPath = (consoleId, name, width, server = null) => {
    // Au client de la fédération, chez ce serveur lui-même (libs/client.js).
    if (CLIENT && server) {
        return versioned(clientAddress(server, `/metadata/${encodeURIComponent(consoleId)}/backgrounds/${encodeURIComponent(name)}?w=${width}`), `band:${consoleId}`);
    }
    const peer = server ? `&server=${encodeURIComponent(server)}` : "";

    return versioned(`/api/v1/retrogaming/consoles/${encodeURIComponent(consoleId)}/backgrounds/${encodeURIComponent(name)}?w=${width}${peer}`, `band:${consoleId}`);
};
// Un emplacement du fond d'une console changé : ses images se relisent (et la bande relit sa liste, ConsoleVisual.jsx).
export const forgetConsoleBackgrounds = (consoleId) => bump(`band:${consoleId}`);

const acquire = (entry, rank = SHOWN) => {
    entry.users += 1;
    clearTimeout(entry.timer);
    ask(entry, rank);
};

const release = (entry) => {
    entry.users -= 1;

    if (entry.users > 0) {
        return;
    }
    clearTimeout(entry.timer);
    entry.timer = setTimeout(() => {
        if (entry.users === 0 && entry.url) {
            URL.revokeObjectURL(entry.url);
            entry.url = null;
            entry.decoded = null;
            entry.state = "idle";
        }
    }, LINGER_MS);
};

// L'IMAGE D'UNE PAGE D'APRÈS, dans le cache du navigateur seulement. Plus personne ne l'attend (on lance un jeu, on est parti ailleurs) : ce qui
// descend s'arrête, le débit d'une partie se mesure à ce moment-là (network-probe.js). Le navigateur reprend plus tard où il en était.
const prepare = (entry) => {
    entry.waiting += 1;

    if (entry.state === "idle" && !isFresh(entry) && !sparing()) {
        ask(entry, FURTHER);
    }
};

const unprepare = (entry) => {
    entry.waiting -= 1;
    // Un instant après : une page d'après devenue voisine change de main dans le même geste.
    setTimeout(() => entry.waiting === 0 && entry.users === 0 && entry.stop?.abort(), 0);
};

// Une image demandée au rang de sa page, et de quoi la rendre.
const hold = (entry, rank) => {
    if (rank === FURTHER) {
        prepare(entry);

        return () => unprepare(entry);
    }
    acquire(entry, rank);

    return () => release(entry);
};

// Les largeurs que la route sait rendre : une carte en demande 256 ou 512,
// un fond 1280 ou 1920.
export const widthFor = (cssWidth) => {
    const wanted = cssWidth * Math.min(2, window.devicePixelRatio || 1);

    return [256, 512, 1280, 1920].find((width) => width >= wanted) || 1920;
};
// LE LOGO D'UN JEU NE PREND JAMAIS TOUT L'ÉCRAN (`#1022` ; `.slogo`, launcher.css) : 60 % de sa largeur en portrait, 35 %
// en paysage. Demandé à 1280 px partout, il pesait jusqu'à 770 Ko sur un téléphone qui en montre 470.
export const logoWidth = () => widthFor(innerWidth * (innerHeight > innerWidth ? 0.6 : 0.35));

// L'état d'une image : `undefined` tant qu'on ne sait pas, `null` sans image,
// sinon `{url, type}` (l'adresse locale, le type reçu). `path` nul n'en demande rien.
// Chez un serveur fédéré administré d'ici (chantier 73), ses images : son adresse devant le chemin, qui les garde aussi à
// part des nôtres dans le cache.
const remoteImage = (path) => {
    const remote = remoteTargetNow();

    return remote && typeof path === "string" && path.startsWith("/api/") ? `${remote.origin}${path}` : path;
};

export function useImage(given) {
    const path = remoteImage(given);
    const rank = useContext(Rank);
    const [, redraw] = useState(0);
    const entry = path ? entryFor(path) : null;

    useEffect(() => {
        if (!entry) {
            return undefined;
        }
        const listener = () => redraw((value) => value + 1);
        entry.listeners.add(listener);
        const letGo = hold(entry, rank);

        return () => {
            entry.listeners.delete(listener);
            letGo();
        };
    }, [entry, rank]);

    if (!entry || entry.state === "none") {
        return entry ? null : undefined;
    }

    // Celle d'une page d'après n'a rien à montrer : une adresse vide dit seulement qu'elle existe (la règle de repli, HeroArt.jsx).
    if (rank === FURTHER) {
        return isFresh(entry) || entry.state === "ok" ? { url: "", type: "" } : undefined;
    }

    return entry.state === "ok" ? { url: entry.url, type: entry.type } : undefined;
}

// PRÉPARER SANS MONTRER (le porteur, 2026-12-07, les transitions : « Oui on suit ta recommandation ») : les images d'une
// page à deux pas de celle affichée — le pager n'en monte que la page et ses deux voisines (libs/pager.js) —, chargées et
// décodées avant qu'on y arrive ; le défilement n'attend plus ni le réseau ni le décodage. Les mêmes entrées que
// `useImage` : l'écran qui les montre ensuite les trouve prêtes. `paths` : leurs chemins, les nuls ignorés.
export function usePreloadImages(paths) {
    const rank = useContext(Rank);
    const key = paths.filter(Boolean).map(remoteImage).join("\n");

    useEffect(() => {
        if (!key) {
            return undefined;
        }
        const held = key.split("\n").map((path) => hold(entryFor(path), rank));

        return () => held.forEach((letGo) => letGo());
    }, [key, rank]);
}

// L'image d'un jeu : `undefined`, `null` ou l'adresse locale. `enabled` à faux n'en demande rien (une carte hors de vue).
// `game` — la source du jeu (libs/api.js, romSource) : `disk` ou `server`.
export function useGameImage(consoleId, reference, kind, width, enabled = true, game = {}) {
    const image = useImage(consoleId && reference && enabled ? gamePath(consoleId, reference, kind, width, game) : null);

    return image ? image.url : image;
}

// L'IMAGE D'UNE SAUVEGARDE D'ÉTAT, la capture que l'émulateur a faite : `undefined` tant qu'on ne sait pas, `null` sans image, son
// adresse sinon. `at` : { consoleId, reference, slot, source, host, version } — d'une copie (`source`), ou chez un serveur
// fédéré (`host`, sous notre compte de là-bas) ; `version` la redemande quand l'emplacement a été réécrit.
export function useStateImage(at, enabled = true) {
    const [url, setUrl] = useState(undefined);
    const { consoleId = "", reference = "", slot = null, source = "", host = null, version = "" } = at || {};
    const wanted = enabled && slot !== null;

    useEffect(() => {
        if (!wanted) {
            return undefined;
        }
        let cancelled = false;
        let made = null;
        const token = host ? host.token : readToken();
        const path = `${stateThumbnailPath(consoleId, reference, slot, source)}${version ? `&v=${encodeURIComponent(version)}` : ""}`;
        setUrl(undefined);
        fetch(host ? `${host.origin}${path}` : path, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
            .then((response) => (response.ok ? response.blob() : null))
            .then((blob) => {
                if (cancelled) {
                    return;
                }
                made = blob && blob.type.startsWith("image/") ? URL.createObjectURL(blob) : null;
                setUrl(made);
            })
            .catch(() => !cancelled && setUrl(null));

        return () => {
            cancelled = true;

            if (made) {
                URL.revokeObjectURL(made);
            }
        };
    }, [wanted, consoleId, reference, slot, source, host?.origin, host?.token, version]);

    // Un emplacement qu'on vient de vider ne garde pas l'image d'avant.
    return wanted ? url : undefined;
}

// UN JEU A-T-IL CETTE IMAGE ? Demandée hors d'un écran (la vitrine d'En direct choisit ses jeux parmi ceux qui en ont
// une, Live.jsx) : rend vrai ou faux une fois la réponse arrivée. Le même chargeur et la même entrée que `useGameImage` :
// l'écran qui la montre ensuite ne la redemande pas.
export function probeGameImage(consoleId, reference, kind, width, game = {}) {
    const entry = entryFor(gamePath(consoleId, reference, kind, width, game));

    return new Promise((resolve) => {
        const settle = () => {
            if (entry.state !== "ok" && entry.state !== "none") {
                return;
            }
            entry.listeners.delete(settle);
            release(entry);
            resolve(entry.state === "ok");
        };
        entry.listeners.add(settle);
        acquire(entry);
        settle();
    });
}
