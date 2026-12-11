import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
    fetchConsoles, fetchMe, listConsoleCounts, listDevices, listDisks, listEmulatorParams, listFederatedDevices, listRoms,
    listHiddenDisks, listHiddenServers, listServers, login as loginRequest, onAuthLost, readToken, setDiskHidden, setServerHidden, subscribeInvites, writeToken,
} from "./api.js";
import { capabilities as hostCapabilities, refreshCapabilities, WEB_DEFAULTS } from "./capabilities.js";
import { subscribeSessions } from "./kernel-channel.js";
import { CLIENT, DEVICE_USER, onClientServersChanged } from "./client.js";
import { onFederationSessionChanged } from "./federation.js";

// CE QUE LE BACKEND FOURNIT, chargé une fois pour toute la page : le compte,
// le registre des consoles, les disques internes, les serveurs fédérés, les
// appareils Remote Play et la liste vivante des parties. Rien d'inventé : une
// donnée absente reste absente (règle « ne montrer que ce que le backend fournit »).

const AuthContext = createContext(null);
const DataContext = createContext(null);

export const useAuth = () => useContext(AuthContext);
// Le registre des consoles déjà lu (le moteur, la page de jeu).
const NO_CONSOLES = [];
export const useConsoles = () => useContext(DataContext)?.consoles || NO_CONSOLES;

// CE QUE L'HÔTE DÉCLARE (`GET /api/v1/capabilities`), complété par les défauts — une seule table et une seule lecture,
// celles de libs/capabilities.js (chantier 85) : le moteur (`can(name)`) et les écrans (`can(capabilities, name)`, la
// déclaration tenue dans le contexte, qui redessine quand elle change) lisent la même chose. Il y avait ici une copie
// de la table, et une seconde lecture.
export const can = (capabilities, name) => Boolean(capabilities?.[name] ?? WEB_DEFAULTS[name]);

// CE QUE L'HÔTE REFUSE DE LANCER (chantier 56, T1 et T3 ; le porteur, 2026-11-14 : « Oui ») — deux capacités que le
// téléphone déclare et que la webapp lisait :
//   `onlyAdminsLaunch` — seul un administrateur lance ce qui tourne ici (le propriétaire ; c'est aussi le contrôle
//     parental : le parent lance pour l'enfant, mobilekernel.go). Ses consoles Remote Play, elles, sont à tout compte
//     valide (`#757`, Platforms.jsx) ;
//   `localEmulators` — les consoles récentes que l'appareil fait tourner lui-même, quand il ne fait pas naître de
//     conteneurs (`spawnsSessions` faux) : une autre n'y part pas, et la page ne propose pas un lancement qui échouerait.
// Rend la clé de la raison (`noLaunch.<clé>`), ou null. Un jeu d'un serveur fédéré part chez lui, sous notre compte de
// là-bas : rien ici ne le retient.
export function hostRefusal(console, rom, capabilities, isAdmin) {
    if (!console || rom?.peer) {
        return null;
    }

    if (can(capabilities, "onlyAdminsLaunch") && !isAdmin) {
        return "adminOnly";
    }
    const local = capabilities?.localEmulators;

    if (console.method === "streamex" && capabilities?.spawnsSessions === false && Array.isArray(local) && !local.includes(console.id)) {
        return "emulatorNotHere";
    }

    return null;
}
export const useData = () => useContext(DataContext);

// UN JEU QU'UN AMI TIENT D'UNE DE SES RESSOURCES EXTERNES (Samba, WebDAV, kDrive, FTP, SFTP ; `#808`) : son serveur ne le
// lance pas, il ne fait que le prêter — la règle des jeux de gameflex-federation (le porteur, 2026-11-18 : « ne doivent
// apparaître que dans catalogue/jeux »), désormais intégré à GameFlex. Son listing le dit par ses sources. Il se
// télécharge, depuis le catalogue ; aucune bibliothèque ne le montre.
export const fromResource = (rom) => rom?.peer != null && Boolean(rom.sources?.length);

// LE CLIENT DE LA FÉDÉRATION (libs/client.js) est toujours « connecté » : l'appareil, sans compte ; les comptes vivent
// chez chaque serveur.
export function AuthProvider({ children }) {
    const [user, setUser] = useState(CLIENT ? DEVICE_USER : null);
    const [status, setStatus] = useState(CLIENT ? "in" : readToken() ? "loading" : "out");

    useEffect(() => {
        if (status !== "loading") {
            return undefined;
        }
        let cancelled = false;
        fetchMe().then((result) => {
            if (cancelled) {
                return;
            }

            if (result.ok && result.item) {
                setUser(result.item);
                setStatus("in");
            } else {
                writeToken(null);
                setStatus("out");
            }
        });

        return () => {
            cancelled = true;
        };
    }, [status]);

    // PERDUE (« lost ») n'est pas « out » : la session de cette page est tombée — compte suspendu, supprimé,
    // réinitialisé (`#852`). La page revient à la connexion, même sur l'adresse d'une partie, qui sans compte se
    // regarde (index.js) : qui jouait ne devient pas spectateur de la partie qu'on vient de lui arrêter.
    useEffect(() => onAuthLost(() => {
        setUser(null);
        setStatus("lost");
    }), []);

    // Une session ouverte (`{access_token, user}`) : par la connexion, ou par le lien d'un compte (chantier 55, Join.jsx).
    // Un navigateur connecté à un autre compte passe à celui-ci.
    const adopt = useCallback((item) => {
        writeToken(item.access_token);
        setUser(item.user || null);
        setStatus(item.user ? "in" : "loading");
    }, []);

    const login = useCallback(async (username, password) => {
        const result = await loginRequest(username, password);

        if (result.ok && result.item?.access_token) {
            adopt(result.item);
        }

        return result;
    }, [adopt]);

    // Relire mon compte (après un changement de nom, par exemple).
    const refreshMe = useCallback(async () => {
        const result = await fetchMe();

        if (result.ok && result.item) {
            setUser(result.item);
        }

        return result;
    }, []);

    // Se déconnecter n'efface que le jeton de CETTE page : la webapp garde le sien.
    const logout = useCallback(() => {
        writeToken(null);
        setUser(null);
        setStatus("out");
    }, []);

    const value = useMemo(() => ({ user, status, login, adopt, logout, refreshMe, isAdmin: Boolean(user) && user.role_level <= 1 }), [user, status, login, adopt, logout, refreshMe]);

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// Les droits d'un compte sur une console (libs/consoleGrants.js de la webapp, chantier 20).
export function allows(grants, console) {
    if (!Array.isArray(grants) || !console) {
        return false;
    }

    return grants.some((grant) => grant === "*" || grant === console.id || (grant === "retro" && console.method === "retrogaming"));
}

// Une partie est-elle la mienne ? Le nom sous lequel le kernel me connaît
// (`me.username`), sinon le mien d'ici. La seule définition : libs/session-pool.js la réexporte.
export const isOwnSession = (session, username) => {
    const name = session?.me?.username || username || "";

    return Boolean(name) && session?.owner === name;
};

// L'ORDRE DES NOMS, chiffres compris (« PS2 » avant « PS10 ») : les consoles, partout.
export const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });

// UN TEXTE PLIÉ POUR LA RECHERCHE : sans accents ni casse — la bibliothèque et le Catalogue cherchent pareil.
export const fold = (text) => String(text || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
export const matchesQuery = (rom, query) => !query || fold(rom.title).includes(fold(query));

// AFFICHER LES CONSOLES SANS JEU (Réglages › Application › Apparence) : oui par défaut,
// gardé dans CE navigateur, comme le thème et la langue de la webapp — le compte n'a pas
// de préférences d'affichage (PATCH /auth/me ne prend que le nom et le mot de passe).
const SHOW_EMPTY_KEY = "gameflex-edge-show-empty";

const readShowEmpty = () => {
    try {
        return localStorage.getItem(SHOW_EMPTY_KEY) !== "off";
    } catch {
        return true;
    }
};

// Le nombre de jeux par console, `{<id>: N}` ; null si le kernel n'a pas répondu (on ne sait pas).
const toCounts = (answer) => (answer.ok && Array.isArray(answer.data)
    ? Object.fromEntries(answer.data.map((entry) => [entry.id, entry.count]))
    : null);

// Les appareils Remote Play : ceux de cet hôte quand il en appaire (`pairsConsoles`, RemotePlay.jsx), puis ceux
// des serveurs fédérés.
const readDevices = (declared) => Promise.all([declared.pairsConsoles !== false ? listDevices() : Promise.resolve({ ok: true, data: [] }), listFederatedDevices()])
    .then(([own, federated]) => [...(own.ok ? own.data || [] : []), ...(federated.ok ? federated.data || [] : [])]);

// LA PREMIÈRE COPIE DE CHAQUE JEU (sa référence), dans l'ordre des sources : la bibliothèque, puis les disques par nom.
const firstCopies = (copies) => {
    const seen = new Set();

    return copies.filter((rom) => !seen.has(rom.reference) && seen.add(rom.reference));
};

// `remote` : LES DONNÉES D'UN SERVEUR FÉDÉRÉ QU'ON ADMINISTRE D'ICI (chantier 73) — les mêmes listes, lues chez lui
// (libs/api.js, la cible posée par settings/Settings.jsx › RemoteAdmin), sans les abonnements du canal, qui parlent
// à notre kernel.
export function DataProvider({ children, idle = false, remote = false }) {
    const { user } = useAuth();
    const [consoles, setConsoles] = useState(null);
    const [capabilities, setCapabilities] = useState(hostCapabilities);
    const [disks, setDisks] = useState([]);
    const [servers, setServers] = useState([]);
    // LA LISTE DES SERVEURS FÉDÉRÉS EST-ELLE LUE ? Une fiche demandée par son adresse attend ses sources (Library.jsx,
    // `awaited`) : une liste encore vide n'y dit pas « aucun serveur » (#748).
    const [serversRead, setServersRead] = useState(false);
    const [devices, setDevices] = useState([]);
    const [sessions, setSessions] = useState([]);
    const [invites, setInvites] = useState([]);
    const [paramsConsoles, setParamsConsoles] = useState(() => new Set());
    const [counts, setCounts] = useState(null);
    // LES MÊMES NOMBRES SANS LES DISQUES QUE CE COMPTE A CACHÉS (`hide`), quand il en a : ceux de la bibliothèque.
    const [shownCounts, setShownCounts] = useState(null);
    const [showEmpty, setShowEmptyState] = useState(readShowEmpty);
    // LES SERVEURS FÉDÉRÉS QUE CE COMPTE A ÉTEINTS (Réglages › Application ; le porteur, 2026-11-16 : « chaque utilisateur
    // choisit quel serveur fédéré il a envie de voir les jeux ») : leurs identifiants, lus au service des comptes
    // (hidden_servers.go) — le choix suit le compte d'un appareil à l'autre. Tous montrés par défaut, et tant qu'ils se
    // lisent ; un serveur ajouté plus tard aussi.
    const [hiddenServers, setHiddenServers] = useState(() => new Set());
    // LES DISQUES INTERNES QUE CE COMPTE A CACHÉS (chantier 88 ; hidden_disks.go) : leurs noms, pareil — tous montrés par
    // défaut, et tant qu'ils se lisent.
    const [hiddenDisks, setHiddenDisks] = useState(() => new Set());
    const [channelReady, setChannelReady] = useState(false);
    const lists = useRef(new Map());
    const disksPromise = useRef(Promise.resolve([]));

    useEffect(() => {
        if (idle) {
            return undefined;
        }
        let cancelled = false;
        // Les disques internes répondent lentement (leur liste se relit) : ils
        // ne retiennent pas l'écran, et les listes de jeux les attendent.
        disksPromise.current = listDisks().then((answer) => {
            const present = answer.ok ? (answer.data || []).filter((disk) => disk.present) : [];

            if (!cancelled) {
                setDisks(present);
            }

            return present;
        });
        listServers().then((answer) => {
            if (!cancelled) {
                setServers(answer.ok ? answer.data || [] : []);
                setServersRead(true);
            }
        });
        // Les nombres de jeux arrivent AVEC le registre : un écran de consoles qui cache
        // celles sans jeu ne se dessine pas d'abord avec, puis sans.
        Promise.all([fetchConsoles(), refreshCapabilities(), listConsoleCounts()]).then(([registry, declared, counted]) => {
            if (cancelled) {
                return;
            }
            setCounts(toCounts(counted));
            setConsoles(registry);
            setCapabilities(declared);
            // LE CANAL APRÈS UNE PREMIÈRE REQUÊTE : le relais de webpack
            // (http-proxy-middleware) n'écoute les poignées de main WebSocket
            // qu'après avoir servi une requête HTTP de ce service — ouvert
            // trop tôt, le canal échoue une première fois.
            setChannelReady(true);

            readDevices(declared).then((read) => {
                if (!cancelled) {
                    setDevices(read);
                }
            });
        });

        return () => {
            cancelled = true;
        };
    }, [idle]);

    useEffect(() => (idle || remote || !channelReady ? undefined : subscribeSessions(setSessions)), [idle, remote, channelReady]);

    // LES CONSOLES QUI ONT DES RÉGLAGES D'ÉMULATEUR (Réglages › Stockage ›
    // Paramètres des émulateurs, #347) : la liste n'est servie qu'aux
    // administrateurs — pour un autre compte, aucune, et l'engrenage reste grisé.
    useEffect(() => {
        if (idle || !user || user.role_level > 1) {
            return undefined;
        }
        let cancelled = false;
        listEmulatorParams().then((answer) => {
            if (!cancelled && answer.ok) {
                setParamsConsoles(new Set((answer.data?.emulators || []).map((emulator) => emulator.consoleId)));
            }
        });

        return () => {
            cancelled = true;
        };
    }, [idle, user]);
    // LES INVITATIONS REÇUES, et leur réponse (`state` : « watched », « ignored » ; `endedAt`) : répondue, une invitation
    // reste un moment dans les notifications d'En direct (RecentNotices), puis part d'elle-même.
    useEffect(() => (idle || remote ? undefined : subscribeInvites((invite) => setInvites((previous) => [...previous, { ...invite, at: Date.now() }]))), [idle, remote]);
    const answerInvite = useCallback((id, state) => setInvites((previous) => previous.map((invite) => (invite.id === id && !invite.endedAt ? { ...invite, state, endedAt: Date.now() } : invite))), []);

    // LES JEUX « ICI » D'UNE CONSOLE : la bibliothèque ET chaque disque interne
    // qui en a (chantier 23), réunis — une même référence n'apparaît qu'une
    // fois, la copie de la bibliothèque d'abord. Gardés pour la page : un
    // retour sur la console ne redemande rien.
    const loadHere = useCallback((consoleId) => {
        if (lists.current.has(consoleId)) {
            return lists.current.get(consoleId);
        }
        let sources = [null];
        const promise = disksPromise.current.then((present) => {
            sources = [null, ...present.filter((disk) => (disk.consoles?.[consoleId] || 0) > 0).map((disk) => disk.name)];

            return Promise.all(sources.map((disk) => listRoms(consoleId, { disk })));
        }).then((answers) => {
            const failed = answers.every((answer) => !answer.ok);
            // TOUTES LES COPIES, chacune sous son disque (`copies`) : un jeu copié sur deux disques reste là quand l'un est
            // caché (`shownHere`, chantier 88).
            const copies = answers.flatMap((answer, index) => (answer.ok ? answer.data || [] : [])
                .map((rom) => (sources[index] && !rom.disk ? { ...rom, disk: sources[index] } : rom)));

            if (failed) {
                lists.current.delete(consoleId);
            }

            return { ok: !failed, roms: firstCopies(copies), copies };
        });
        lists.current.set(consoleId, promise);

        return promise;
    }, []);

    // UN JEU D'ICI A CHANGÉ (son statut, Réglages › … › un jeu › Informations ; settings/server/consoles/GameMetadata.jsx) : la liste
    // gardée de sa console le prend tout de suite — la fiche, la recherche de la bibliothèque, ses sous-titres et ses
    // filtres la lisent au retour (Library.jsx, loadHere). Rien ne se relit : la réponse du serveur porte déjà ce que la
    // liste aurait dit. Une console pas encore lue n'a rien à changer.
    const patchHere = useCallback((consoleId, reference, changes) => {
        const kept = lists.current.get(consoleId);

        if (kept) {
            const patched = (roms) => (roms || []).map((rom) => (rom.reference === reference ? { ...rom, ...changes } : rom));

            lists.current.set(consoleId, kept.then((result) => ({ ...result, roms: patched(result.roms), copies: patched(result.copies) })));
        }
    }, []);

    // LA LISTE GARDÉE D'UNE CONSOLE OUBLIÉE : un changement qui touche tous ses jeux à la fois (le statut de toute la
    // console, settings/consoles/Status.jsx) — la prochaine lecture la redemande au serveur.
    const forgetHere = useCallback((consoleId) => {
        lists.current.delete(consoleId);
    }, []);

    // Les serveurs éteints de ce compte, relus à chaque connexion (un autre compte, sur la même page, a les siens).
    useEffect(() => {
        if (idle || !user) {
            return undefined;
        }
        let cancelled = false;
        listHiddenServers().then((answer) => {
            if (!cancelled) {
                setHiddenServers(new Set(answer.ok ? (answer.items || []).map((item) => String(item.server_id)) : []));
            }
        });
        listHiddenDisks().then((answer) => {
            if (!cancelled) {
                setHiddenDisks(new Set(answer.ok ? (answer.items || []).map((item) => item.name) : []));
            }
        });

        return () => {
            cancelled = true;
        };
    }, [idle, user?.id]);

    // LES SERVEURS FÉDÉRÉS DONT CE COMPTE VOIT LES JEUX : tous, moins ceux qu'il a éteints — la bibliothèque (Library.jsx)
    // et ses nombres (libraryCountOf) ne lisent que ceux-là ; les Réglages des consoles lisent toujours `servers`.
    const shownServers = useMemo(() => servers.filter((server) => !hiddenServers.has(String(server.id))),
        [servers, hiddenServers]);
    // LES DISQUES DONT CE COMPTE VOIT LES JEUX, pareil : la bibliothèque (Library.jsx, `shownHere`) et ses nombres ; les
    // Réglages et le Catalogue lisent toujours `disks`.
    const shownDisks = useMemo(() => disks.filter((disk) => !hiddenDisks.has(disk.name)), [disks, hiddenDisks]);
    // LES JEUX D'ICI QUE MONTRE LA BIBLIOTHÈQUE, d'une réponse de `loadHere` : la première copie de chaque jeu parmi celles
    // des disques montrés — un jeu aussi sur un disque caché vient de l'autre.
    const shownHere = useCallback((result) => (hiddenDisks.size
        ? firstCopies((result.copies || []).filter((rom) => !(rom.disk && hiddenDisks.has(rom.disk))))
        : result.roms || []), [hiddenDisks]);

    // LE NOMBRE DE JEUX D'ICI d'une console (besoin B4) : `GET /retrogaming/consoles`, la
    // bibliothèque de cet hôte et ses disques internes — ce que comptent Réglages › Consoles
    // et la vitrine d'En direct. 0 pour une console absente de la réponse ; null si le kernel
    // n'a pas répondu. Relu à chaque écran de consoles (une requête légère) : un jeu importé
    // ou un nouveau parcours change le compte pendant qu'on navigue.
    const countOf = useCallback((consoleId) => (counts ? counts[consoleId] || 0 : null), [counts]);

    // Les nombres sans les disques cachés : relus quand le compte en cache un ou le remontre.
    const readShownCounts = useCallback(() => {
        if (!hiddenDisks.size) {
            setShownCounts(null);

            return;
        }
        listConsoleCounts([...hiddenDisks]).then((answer) => {
            const next = toCounts(answer);

            if (next) {
                setShownCounts(next);
            }
        });
    }, [hiddenDisks]);

    useEffect(() => {
        if (!idle && user) {
            readShownCounts();
        }
    }, [idle, user?.id, readShownCounts]);

    // LE NOMBRE DE JEUX QUE MONTRE LA BIBLIOTHÈQUE d'une console : ceux d'ici, plus ceux de
    // chaque serveur fédéré tels que la copie de son listing les compte (`listing.consoles`
    // de `GET /servers`) — la bibliothèque réunit toutes ses sources (Library.jsx). Le bouton
    // « Bibliothèque (N) » et le choix de cacher les consoles sans jeu le lisent. Ils lisaient
    // ceux d'ici seulement, et un téléphone sans jeu à lui voyait « Bibliothèque (0) » grisée
    // sur chaque console : aucun jeu de ses serveurs ne s'atteignait (le porteur, 2026-11-15).
    // Un serveur sans copie ne compte rien ; null si l'on ne sait pas ce qu'il y a ici. UN SERVEUR QUE CE COMPTE A ÉTEINT
    // (Réglages › Application, `shownServers`) ne compte pas : ses jeux ne sont pas dans la bibliothèque. Ni un disque
    // caché (`hiddenDisks`) : le kernel compte sans lui (`shownCounts`). La page retirait du total tout ce que le disque
    // caché avait, même les jeux aussi sur un disque montré : *FF XVI* sur Gamebox et Nuxbox, Nuxbox caché,
    // « Bibliothèque (1) » pour deux ports (le porteur, 2026-11-30).
    const libraryCountOf = useCallback((consoleId) => {
        const here = hiddenDisks.size ? (shownCounts ? shownCounts[consoleId] || 0 : null) : countOf(consoleId);

        // Moins ceux qu'il ne fait que prêter (ses ressources externes, `lent`) : la bibliothèque ne les montre pas.
        return here === null ? null : shownServers.reduce((total, server) => total + Math.max(0, (server.listing?.consoles?.[consoleId] || 0) - (server.listing?.lent?.[consoleId] || 0)), here);
    }, [countOf, hiddenDisks, shownCounts, shownServers]);

    const refreshCounts = useCallback(() => {
        listConsoleCounts().then((answer) => {
            const next = toCounts(answer);

            if (next) {
                setCounts(next);
            }
        });
        readShownCounts();
    }, [readShownCounts]);

    // Relire les appareils Remote Play (après en avoir enregistré ou supprimé un, Réglages › Remote Play) : l'écran
    // Remote Play les montre sans recharger la page.
    const refreshDevices = useCallback(() => readDevices(capabilities).then(setDevices), [capabilities]);
    // UNE CONSOLE COUPÉE OU RALLUMÉE POUR TOUT LE SERVEUR (chantier 66) : la page la grise ou la rend tout de suite.
    const markConsoleDisabled = useCallback((id, disabled) => setConsoles((current) => (current
        ? current.map((entry) => (entry.id === id ? { ...entry, disabled } : entry))
        : current)), []);

    // Relire les serveurs fédérés (après en avoir ajouté ou retiré un, Réglages › Fédération).
    const refreshServers = useCallback(() => listServers().then((answer) => {
        if (answer.ok) {
            setServers(answer.data || []);
        }

        return answer.ok ? answer.data || [] : [];
    }), []);

    // LES CONSOLES REMOTE PLAY DES SERVEURS FÉDÉRÉS SE RELISENT (le porteur, 2026-12-07, `#874` : « le remoteplay de la
    // fédération ne s'affiche pas ») : elles n'étaient lues qu'au montage de la page, et la fenêtre de GameFlex OS ne se
    // recharge jamais. Un serveur ajouté ou retiré, un compte fédéré relié, oublié ou refusé, et toutes les deux minutes
    // (une console enregistrée chez un ami) : on les redemande.
    useEffect(() => {
        if (idle || remote || !channelReady) {
            return undefined;
        }
        const reread = () => readDevices(capabilities).then(setDevices);
        const timer = setInterval(reread, 120000);
        const leave = onFederationSessionChanged(reread);

        return () => {
            clearInterval(timer);
            leave();
        };
    }, [idle, remote, channelReady, capabilities]);
    useEffect(() => {
        if (!idle && !remote && channelReady && serversRead) {
            readDevices(capabilities).then(setDevices);
        }
        // Les serveurs, pas leur relecture identique : un serveur de plus ou de moins.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [servers.map((server) => server.id).join(",")]);

    // LE CLIENT DE LA FÉDÉRATION (chantier 100, B3) : un serveur rejoint ou retiré change ses serveurs ET ses consoles —
    // le registre est celui de ses serveurs (libs/client.js).
    useEffect(() => (idle || !CLIENT ? undefined : onClientServersChanged(() => {
        refreshServers();
        fetchConsoles().then(setConsoles);
    })), [idle, refreshServers]);

    const setShowEmpty = useCallback((on) => {
        setShowEmptyState(on);

        try {
            localStorage.setItem(SHOW_EMPTY_KEY, on ? "on" : "off");
        } catch {
            // Sans stockage, le choix ne vaut que pour cette page.
        }
    }, []);

    // MONTRER OU CACHER LES JEUX D'UN SERVEUR FÉDÉRÉ pour ce compte : tout de suite à l'écran, puis au service des
    // comptes ; refusé, le choix revient — la page dit pourquoi (la réponse est rendue).
    const setServerShown = useCallback(async (serverId, on) => {
        const id = String(serverId);
        const apply = (shown) => setHiddenServers((current) => {
            const next = new Set(current);

            if (shown) {
                next.delete(id);
            } else {
                next.add(id);
            }

            return next;
        });
        apply(on);
        const answer = await setServerHidden(serverId, !on);

        if (!answer.ok) {
            apply(!on);
        }

        return answer;
    }, []);

    // MONTRER OU CACHER LES JEUX D'UN DISQUE INTERNE pour ce compte (chantier 88) : comme un serveur fédéré.
    const setDiskShown = useCallback(async (name, on) => {
        const apply = (shown) => setHiddenDisks((current) => {
            const next = new Set(current);

            if (shown) {
                next.delete(name);
            } else {
                next.add(name);
            }

            return next;
        });
        apply(on);
        const answer = await setDiskHidden(name, !on);

        if (!answer.ok) {
            apply(!on);
        }

        return answer;
    }, []);

    const value = useMemo(() => ({
        consoles, capabilities, disks, servers, serversRead, refreshServers, devices, refreshDevices, invites, answerInvite, loadHere, patchHere, forgetHere, countOf, libraryCountOf,
        refreshCounts, paramsConsoles, showEmpty, setShowEmpty, shownServers, hiddenServers, setServerShown, markConsoleDisabled,
        shownDisks, hiddenDisks, setDiskShown, shownHere,
        // UNE PARTIE PRIVÉE (`#838`) — ce qu'un administrateur ouvre depuis les Réglages pour y travailler : Steam sans
        // jeu, l'installation d'un jeu PC. Jamais « En direct », ni comptée sur son onglet : son propriétaire la retrouve
        // dans « Ma partie en cours » ; un autre administrateur, à qui le kernel la donne pour l'aider, la regarde par le
        // lien qu'on lui envoie (la page de jeu lit la liste entière, libs/session-pool.js).
        sessions: sessions.filter((session) => !session.private),
        ownSessions: sessions.filter((session) => isOwnSession(session, user?.username)),
    }), [consoles, capabilities, disks, servers, serversRead, refreshServers, devices, refreshDevices, sessions, invites, answerInvite, loadHere, patchHere, forgetHere, countOf, libraryCountOf,
        refreshCounts, paramsConsoles, showEmpty, setShowEmpty, shownServers, hiddenServers, setServerShown, markConsoleDisabled,
        shownDisks, hiddenDisks, setDiskShown, shownHere, user]);

    return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

// LES ÉCRANS DE PLATEFORME, par famille — une famille par onglet (Streamex,
// Retrogaming, Remote Play ; libs/tabs.js). Chaque famille par ordre alphabétique, comme le
// menu de la webapp (le porteur, 2026-10-11). Remote Play : LES APPAREILS ENREGISTRÉS, seuls,
// des consoles accordées au compte (le porteur, 2026-11-14, chantier 53, P12 : « il faut retirer
// la Playstation 4 de remoteplay car j'avais dit qu'on affiche que les consoles enregistrées ») —
// un type sans appareil n'a plus d'écran ; une console s'enregistre dans Réglages › Remote Play.
// UN SERVEUR FÉDÉRÉ ÉTEINT PAR LE COMPTE (Réglages › Application › Serveurs fédérés) cache aussi ses consoles
// Remote Play (le porteur, 2026-11-16 : « le remoteplay affiche toujours les consoles des serveurs fédérés qu'on a
// décoché »), comme ses jeux ; les Réglages les montrent toujours.
export function usePlatforms() {
    const { consoles, devices, hiddenServers } = useData();
    const { user } = useAuth();

    return useMemo(() => {
        if (!consoles) {
            return null;
        }
        const recent = consoles.filter((entry) => entry.method === "streamex").sort(byName);
        const retro = consoles.filter((entry) => entry.method === "retrogaming").sort(byName);
        const remote = [];

        for (const entry of consoles.filter((item) => item.method === "remoteplay" && allows(user?.consoles, item)).sort(byName)) {
            const hostType = entry.id.replace(/^rp-/, "").toUpperCase();
            const own = devices.filter((device) => String(device.hostType).toUpperCase() === hostType && !(device.serverId && hiddenServers.has(String(device.serverId))));

            own.forEach((device) => remote.push({ id: `device-${device.serverId ? device.serverId + "-" : ""}${device.id}`, kind: "device", family: "remote", console: entry, device,
                name: device.hostName || device.name || entry.name }));
        }

        return [
            ...recent.map((entry) => ({ id: entry.id, kind: "console", family: "recent", console: entry, name: entry.name })),
            ...retro.map((entry) => ({ id: entry.id, kind: "console", family: "retro", console: entry, name: entry.name })),
            ...remote,
        ];
    }, [consoles, devices, hiddenServers, user]);
}
