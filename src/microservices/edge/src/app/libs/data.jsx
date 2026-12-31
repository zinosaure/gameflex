import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
    endConsoleSession, fetchConsoles, fetchMe, listConsoleCounts, listDevices, listDisks, listEmulatorParams, listFederatedDevices, listRoms,
    listExchangeServers, listHiddenDisks, listServers, login as loginRequest, onAuthLost, onIdentityChanged, readToken, setDiskHidden, subscribeInvites, takeMissedRead, within,
    writeToken,
} from "./api.js";
import { applyLook } from "./appearance.js";
import { capabilities as hostCapabilities, loadHostCapabilities, refreshCapabilities, WEB_DEFAULTS } from "./capabilities.js";
import { followReach, subscribeSessions, subscribeTopic } from "./kernel-channel.js";
import { onWake } from "./open-socket.js";
import { CLIENT, DEVICE_USER, onClientServersChanged } from "./client.js";
import { goToServer, MINE, useServerPrefix } from "./server-route.js";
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

// UN JEU QU'UN AMI TIENT D'UNE DE SES RESSOURCES EXTERNES (Samba, WebDAV, kDrive, FTP, SFTP ; `#808`) : son serveur ne
// le lance pas, il ne fait que le prêter — la règle des jeux de gameflex-federation (le porteur, 2026-11-18 : « ne
// doivent apparaître que dans catalogue/jeux »), désormais intégré à GameFlex. Son listing le dit par ses sources. Il
// se télécharge, depuis le catalogue ; aucune bibliothèque ne le montre.
export const fromResource = (rom) => rom?.peer != null && Boolean(rom.sources?.length);

// LE SERVEUR FÉDÉRÉ EXPLORÉ (chantier 107) : son identifiant dans le choix du serveur (`chosenServer`), « » pour Mon
// GameFlex et pour un code que rien ne nomme encore (`?…`). L'en-tête (shell/Shell.jsx) et About (about/ThisServer.jsx).
export const federatedId = (chosenServer) => (chosenServer && !chosenServer.startsWith("?") ? chosenServer : "");

// LE CLIENT DE LA FÉDÉRATION (libs/client.js) est toujours « connecté » : l'appareil, sans compte ; les comptes vivent
// chez chaque serveur.
// LE SERVEUR PRINCIPAL NE RÉPOND PAS QUAND LA PAGE S'OUVRE (`#1020`) : il redémarre, ou le réseau manque. Le jeton reste — la page
// l'effaçait, et il fallait se reconnecter pour une coupure de quelques secondes — et la page le dit (`unreachable`,
// screens/access/Unreachable.jsx) ; elle redemande, de moins en moins souvent, et dès que l'appareil revient. SEUL UN
// REFUS FERME LA SESSION (REFUSALS) : une panne du serveur, ou la page d'accueil d'un Wi-Fi public à sa place, n'en est
// pas un. `expired` : le jeton a été refusé, ici ou en route ; la page de connexion dit pourquoi on y est.
const ASK_FIRST_MS = 1000;
const ASK_MAX_MS = 10000;
const ASK_WITHIN_MS = 6000;
const REFUSALS = [401, 403, 404];

// LES LECTURES QUE TOUT ÉCRAN ATTEND PARTENT AVEC CELLE DU COMPTE (le porteur, 2026-12-30 : « le temps de chargement est plus long qu'avant ») :
// l'une après l'autre, un serveur lointain coûtait un aller-retour de plus avant le premier écran. `readAhead` les lance, `aheadOr(nom, lire)`
// rend celle qui est partie, une fois, sinon une lecture neuve. Elles ne valent que pour l'ouverture de la page et pour ce compte : un compte
// refusé, un serveur qui n'a pas répondu, une autre connexion les oublient. PAS POUR UNE PARTIE, qui se regarde sans compte : son jeton périmé
// ne doit fermer aucune session (`lose`, libs/api.js).
let ahead = {};
const forgetAhead = () => {
    ahead = {};
};
onIdentityChanged(forgetAhead);

function readAhead() {
    if (!CLIENT && !/\/play\//.test(window.location.pathname)) {
        ahead = { consoles: fetchConsoles(), capabilities: loadHostCapabilities(), counts: listConsoleCounts(), servers: listServers(), disks: listDisks() };
    }
}

function aheadOr(name, read) {
    const sent = ahead[name];
    delete ahead[name];

    return sent || read();
}

export function AuthProvider({ children }) {
    const [user, setUser] = useState(CLIENT ? DEVICE_USER : null);
    const [status, setStatus] = useState(CLIENT ? "in" : readToken() ? "loading" : "out");
    const [unreachable, setUnreachable] = useState(false);
    const [expired, setExpired] = useState(false);
    const askAgain = useRef(() => {});

    useEffect(() => {
        if (status !== "loading") {
            return undefined;
        }
        let cancelled = false;
        let timer = 0;
        let wait = ASK_FIRST_MS;
        const ask = () => {
            clearTimeout(timer);

            return fetchMe(null, within(ASK_WITHIN_MS)).then((result) => {
                if (cancelled) {
                    return;
                }
                clearTimeout(timer);

                if (!result.ok) {
                    forgetAhead();
                }
                if (result.ok && result.item) {
                    setUser(result.item);
                    setStatus("in");
                    setUnreachable(false);
                } else if (REFUSALS.includes(result.status)) {
                    writeToken(null);
                    setExpired(result.status === 401);
                    setStatus("out");
                    setUnreachable(false);
                } else {
                    setUnreachable(true);
                    timer = setTimeout(ask, wait);
                    wait = Math.min(wait * 2, ASK_MAX_MS);
                }
            });
        };
        askAgain.current = ask;
        readAhead();
        ask();
        const leave = onWake(ask);

        return () => {
            cancelled = true;
            clearTimeout(timer);
            leave();
        };
    }, [status]);

    // PERDUE (« lost ») n'est pas « out » : la session de cette page est tombée — compte suspendu, supprimé,
    // réinitialisé (`#852`). La page revient à la connexion, même sur l'adresse d'une partie, qui sans compte se
    // regarde (index.js) : qui jouait ne devient pas spectateur de la partie qu'on vient de lui arrêter.
    useEffect(() => onAuthLost(() => {
        setUser(null);
        setExpired(true);
        setStatus("lost");
    }), []);

    // L'APPARENCE ARRIVE AVEC LE COMPTE (`#1073`, libs/appearance.js), et part avec lui : sans compte, celle d'un compte neuf.
    // Tant qu'on relit le mien, la page garde celle qu'elle a retenue ; ensuite c'est elle qui la change (Appearance.jsx), et
    // une relecture du compte ne la touche pas : elle serait en retard d'un geste. Le client de la fédération, sans compte, a
    // celle de l'appareil.
    const account = user?.id ?? null;
    useLayoutEffect(() => {
        if (!CLIENT && status !== "loading") {
            applyLook(user?.appearance);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [status, account]);

    // Une session ouverte (`{access_token, user}`) : par la connexion, ou par le lien d'un compte (chantier 55,
    // Join.jsx). Un navigateur connecté à un autre compte passe à celui-ci.
    const adopt = useCallback((item) => {
        writeToken(item.access_token);
        setExpired(false);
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

    // Se déconnecter n'efface que le jeton de CETTE page. Devant la télé, la machine oublie d'abord sa session : la page de connexion
    // la lui demande, et rouvrirait celle qu'on vient de fermer.
    const logout = useCallback(async () => {
        await endConsoleSession();
        writeToken(null);
        setExpired(false);
        setUser(null);
        setStatus("out");
    }, []);
    const retry = useCallback(() => askAgain.current(), []);

    const value = useMemo(() => ({ user, status, unreachable, retry, expired, login, adopt, logout, refreshMe, isAdmin: Boolean(user) && user.role_level <= 1 }),
        [user, status, unreachable, retry, expired, login, adopt, logout, refreshMe]);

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

// AFFICHER LES CONSOLES SANS JEU (Réglages › Application › Apparence) : NON PAR DÉFAUT (`#983` ; le porteur,
// 2026-12-13 : « Le show consoles without games ne doit pas être actif (checked) par défaut ») — un appareil qui l'a
// déjà réglé garde son choix. Gardé dans CE navigateur, comme la langue et l'orientation ; ce qui suit le compte est
// l'apparence (libs/appearance.js). La liste des consoles des Réglages avancés les montre toutes, elle (son filtre,
// admin/Consoles.jsx, décision du 2026-11-26).
const SHOW_EMPTY_KEY = "gameflex-edge-show-empty";

const readShowEmpty = () => {
    try {
        return localStorage.getItem(SHOW_EMPTY_KEY) === "on";
    } catch {
        return false;
    }
};

// Le nombre de jeux par console, `{<id>: N}` ; null si le kernel n'a pas répondu (on ne sait pas).
const toCounts = (answer) => (answer.ok && Array.isArray(answer.data)
    ? Object.fromEntries(answer.data.map((entry) => [entry.id, entry.count]))
    : null);

// Les appareils Remote Play : ceux de cet hôte quand il en appaire (`pairsConsoles`, RemotePlay.jsx), puis ceux
// des serveurs fédérés — jamais chez un serveur administré d'ici (`remote`) : ce sont les nôtres.
const NONE = { ok: true, data: [] };
const readDevices = (declared, remote = false) => Promise.all([declared.pairsConsoles !== false ? listDevices() : Promise.resolve(NONE),
    remote ? Promise.resolve(NONE) : listFederatedDevices()])
    .then(([own, federated]) => [...(own.ok ? own.data || [] : []), ...(federated.ok ? federated.data || [] : [])]);

// LA PREMIÈRE COPIE DE CHAQUE JEU (sa référence), dans l'ordre des sources : la bibliothèque, puis les disques par nom.
const firstCopies = (copies) => {
    const seen = new Set();

    return copies.filter((rom) => !seen.has(rom.reference) && seen.add(rom.reference));
};

// `remote` : LES DONNÉES D'UN SERVEUR FÉDÉRÉ QU'ON ADMINISTRE D'ICI (chantier 73) — les mêmes listes, lues chez lui
// (libs/api.js, la cible posée par admin/Admin.jsx › RemoteAdmin), sans les abonnements du canal, qui parlent
// à notre kernel.
export function DataProvider({ children, idle = false, remote = false }) {
    const { user } = useAuth();
    // CHEZ UN SERVEUR ADMINISTRÉ D'ICI, MA LISTE FE RESTE LA MIENNE (chantier 107) : c'est elle qui traduit le code de
    // l'adresse en serveur exploré. La sienne ne se lit pas d'une session venue d'ailleurs (localOnly, 403) : vide,
    // l'en-tête ne retrouvait plus le code et ramenait au serveur principal.
    const outer = useContext(DataContext);
    const mine = remote && outer ? outer : null;
    const [registry, setConsoles] = useState(null);
    const [capabilities, setCapabilities] = useState(hostCapabilities);
    const [disks, setDisks] = useState([]);
    // LA LISTE FE DE CE COMPTE (chantier 107, `GET /servers`) : les serveurs qu'il a ajoutés lui-même, ceux de
    // « Changer de serveur ».
    const [ownServers, setServers] = useState([]);
    // LES JUMELAGES (GameFlex EX, chantier 107), à l'administrateur seul : ce que lisent ses pages d'échange (le
    // stockage d'un pair, ses correctifs, ses paramètres, ses fournisseurs de métadonnées). Jamais dans la liste d'un
    // compte. Au client de la fédération, ses serveurs.
    const [exchanges, setExchanges] = useState([]);
    // LA LISTE DES SERVEURS FÉDÉRÉS EST-ELLE LUE ? Une fiche demandée par son adresse attend ses sources (Library.jsx,
    // `awaited`) : une liste encore vide n'y dit pas « aucun serveur » (#748).
    const [ownServersRead, setServersRead] = useState(false);
    const servers = mine ? mine.servers : ownServers;
    const serversRead = mine ? mine.serversRead : ownServersRead;
    const [devices, setDevices] = useState([]);
    const [sessions, setSessions] = useState([]);
    const [invites, setInvites] = useState([]);
    const [paramsConsoles, setParamsConsoles] = useState(() => new Set());
    const [counts, setCounts] = useState(null);
    // LES MÊMES NOMBRES SANS LES DISQUES QUE CE COMPTE A CACHÉS (`hide`), quand il en a : ceux de la bibliothèque.
    const [shownCounts, setShownCounts] = useState(null);
    const [showEmpty, setShowEmptyState] = useState(readShowEmpty);
    // LES DISQUES INTERNES QUE CE COMPTE A CACHÉS (chantier 88 ; hidden_disks.go) : leurs noms, lus au service des
    // comptes — le choix suit le compte d'un appareil à l'autre. Tous montrés par défaut, et tant qu'ils se lisent.
    const [hiddenDisks, setHiddenDisks] = useState(() => new Set());
    const [channelReady, setChannelReady] = useState(false);
    // LE SERVEUR PRINCIPAL RÉPOND-IL (`#1020`) ? Son canal le dit (libs/kernel-channel.js, onReach) ; l'en-tête le montre (la croix
    // des serveurs hors ligne, shell/Shell.jsx). QUAND IL RÉPOND DE NOUVEAU (`returns`), les données communes se relisent ;
    // et si la page à l'écran avait une lecture restée sans réponse (takeMissedRead), elle aussi (`reloads`, index.js).
    const [reachable, setReachable] = useState(true);
    const [returns, setReturns] = useState(0);
    const [reloads, setReloads] = useState(0);
    const lists = useRef(new Map());
    const disksPromise = useRef(Promise.resolve([]));
    // Les disques internes répondent lentement (leur liste se relit) : ils ne retiennent pas l'écran, et les listes de jeux
    // les attendent. Une relecture sans réponse garde ceux d'avant.
    const readDisks = useCallback(() => {
        const before = disksPromise.current;

        disksPromise.current = aheadOr("disks", listDisks).then((answer) => {
            if (!answer.ok) {
                return before;
            }
            const present = (answer.data || []).filter((disk) => disk.present);
            setDisks(present);

            return present;
        });
    }, []);

    useEffect(() => {
        if (idle) {
            return undefined;
        }
        let cancelled = false;
        readDisks();
        if (!remote) {
            aheadOr("servers", listServers).then((answer) => {
                if (!cancelled) {
                    setServers(answer.ok ? answer.data || [] : []);
                    setServersRead(true);
                }
            });
        }
        // Les nombres de jeux arrivent AVEC le registre : un écran de consoles qui cache
        // celles sans jeu ne se dessine pas d'abord avec, puis sans.
        Promise.all([aheadOr("consoles", fetchConsoles), aheadOr("capabilities", refreshCapabilities), aheadOr("counts", listConsoleCounts)]).then(([listed, declared, counted]) => {
            if (cancelled) {
                return;
            }
            setCounts(toCounts(counted));
            setConsoles(listed);
            setCapabilities(declared);
            // LE CANAL APRÈS UNE PREMIÈRE REQUÊTE : le relais de webpack
            // (http-proxy-middleware) n'écoute les poignées de main WebSocket
            // qu'après avoir servi une requête HTTP de ce service — ouvert
            // trop tôt, le canal échoue une première fois.
            setChannelReady(true);

            readDevices(declared, remote).then((read) => {
                if (!cancelled) {
                    setDevices(read);
                }
            });
        });

        return () => {
            cancelled = true;
        };
    }, [idle, returns, readDisks]);

    useEffect(() => (idle || remote || !channelReady ? undefined : subscribeSessions(setSessions)), [idle, remote, channelReady]);
    useEffect(() => {
        if (idle || remote || CLIENT || !channelReady) {
            return undefined;
        }
        let gone = false;

        return followReach((answers) => {
            setReachable(answers);
            if (answers && gone) {
                setReturns((count) => count + 1);
                if (takeMissedRead()) {
                    setReloads((count) => count + 1);
                }
            }
            gone = !answers;
        });
    }, [idle, remote, channelReady]);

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
    }, [idle, user, returns]);
    // LES INVITATIONS REÇUES, et leur réponse (`state` : « watched », « ignored » ; `endedAt`) : répondue, une
    // invitation reste un moment dans les notifications d'En direct (RecentNotices), puis part d'elle-même.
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
            // TOUTES LES COPIES, chacune sous son disque (`copies`) : un jeu copié sur deux disques reste là quand l'un
            // est caché (`shownHere`, chantier 88).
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

    // UN JEU D'ICI A CHANGÉ (son statut, Réglages › … › un jeu › Informations ; admin/consoles/GameMetadata.jsx) : la
    // liste gardée de sa console le prend tout de suite — la fiche, la recherche de la bibliothèque, ses sous-titres et
    // ses filtres la lisent au retour (Library.jsx, loadHere). Rien ne se relit : la réponse du serveur porte déjà ce
    // que la liste aurait dit. Une console pas encore lue n'a rien à changer.
    const patchHere = useCallback((consoleId, reference, changes) => {
        const kept = lists.current.get(consoleId);

        if (kept) {
            const patched = (roms) => (roms || []).map((rom) => (rom.reference === reference ? { ...rom, ...changes } : rom));

            lists.current.set(consoleId, kept.then((result) => ({ ...result, roms: patched(result.roms), copies: patched(result.copies) })));
        }
    }, []);

    // LA LISTE GARDÉE D'UNE CONSOLE OUBLIÉE : un changement qui touche tous ses jeux à la fois (le statut de toute la
    // console, admin/consoles/Status.jsx) — la prochaine lecture la redemande au serveur.
    const forgetHere = useCallback((consoleId) => {
        lists.current.delete(consoleId);
    }, []);

    // Les disques éteints de ce compte, relus à chaque connexion (un autre compte, sur la même page, a les siens).
    useEffect(() => {
        if (idle || !user) {
            return undefined;
        }
        let cancelled = false;
        listHiddenDisks().then((answer) => {
            if (!cancelled && (answer.ok || !returns)) {
                setHiddenDisks(new Set(answer.ok ? (answer.items || []).map((item) => item.name) : []));
            }
        });

        return () => {
            cancelled = true;
        };
    }, [idle, user?.id, returns]);

    // LE SERVEUR QU'ON EXPLORE (chantier 107 ; le porteur, 2026-12-16 : « au lieu de tout avoir d'un seul coup, ce
    // serait d'avoir des connexions vers les serveurs directement […] un peu comme switch de serveur ») : le sélecteur
    // de l'en-tête (Shell.jsx, ServerSelect) le choisit, « » pour le serveur principal. Le même corps de page pour tous, seul
    // son contenu change : le serveur principal montre ses jeux et ses disques, un serveur fédéré les siens et rien d'ici.
    // L'ADRESSE LE DIT (libs/server-route.js) : `/mine/…`, ou `/<code>/…` que l'on traduit ici en son identifiant. Tant
    // que la liste des serveurs n'est pas lue, un code ne désigne personne — rien du serveur principal ne s'affiche à sa
    // place ; un code qu'elle ne connaît pas, le sélecteur le dit et ramène au serveur principal. GAMEFLEX FE
    // (`/fe/<code>/…`) N'A PAS DE SERVEUR PRINCIPAL : sans code, aucun serveur n'est encore choisi (« ? ») — le sélecteur
    // mène au premier qui répond, et rien ne s'affiche d'ici là.
    const prefix = useServerPrefix();
    const code = prefix && prefix !== MINE ? prefix : "";
    const explored = code ? servers.find((server) => server.code === code) : null;
    const chosen = explored ? String(explored.id) : (code || CLIENT) ? `?${code}` : "";
    const setChosenServer = useCallback((id) => {
        goToServer(id ? servers.find((server) => String(server.id) === String(id))?.code : "");
    }, [servers]);

    // `explores(serverId)` : ce serveur est-il celui qu'on explore — « » ou absent pour le serveur principal. Au client de la
    // fédération aussi, un seul : ses jeux ne se mélangent plus (le porteur, 2026-12-16).
    const explores = useCallback((serverId) => String(serverId || "") === chosen, [chosen]);
    // LE SERVEUR FÉDÉRÉ DONT LA BIBLIOTHÈQUE MONTRE LES JEUX (Library.jsx) et ses nombres (libraryCountOf) : celui
    // qu'on explore, seul — aucun pour le serveur principal.
    const shownServers = useMemo(() => servers.filter((server) => explores(server.id)), [servers, explores]);
    // LES DISQUES DONT CE COMPTE VOIT LES JEUX, pareil : la bibliothèque (Library.jsx, `shownHere`) et ses nombres ;
    // les Réglages et le Catalogue lisent toujours `disks`. Aucun quand on explore un serveur fédéré.
    const shownDisks = useMemo(() => (chosen ? [] : disks.filter((disk) => !hiddenDisks.has(disk.name))), [disks, hiddenDisks, chosen]);
    // LES JEUX D'ICI QUE MONTRE LA BIBLIOTHÈQUE, d'une réponse de `loadHere` : la première copie de chaque jeu parmi
    // celles des disques montrés — un jeu aussi sur un disque caché vient de l'autre. Aucun quand on explore un serveur
    // fédéré.
    const shownHere = useCallback((result) => (chosen ? [] : hiddenDisks.size
        ? firstCopies((result.copies || []).filter((rom) => !(rom.disk && hiddenDisks.has(rom.disk))))
        : result.roms || []), [hiddenDisks, chosen]);

    // LE NOMBRE DE JEUX D'ICI d'une console (besoin B4) : `GET /retrogaming/consoles`, la
    // bibliothèque de cet hôte et ses disques internes — ce que comptent Réglages › Consoles
    // et la vitrine d'En direct. 0 pour une console absente de la réponse ; null si le kernel
    // n'a pas répondu. Relu à chaque écran de consoles (une requête légère) : un jeu importé
    // ou un nouveau parcours change le compte pendant qu'on navigue.
    const countOf = useCallback((consoleId) => (counts ? counts[consoleId] || 0 : null), [counts]);
    // « PC (Ports) » N'EST LÀ QUE SI UN PORT TOURNE (`#1102`), ici ou chez un serveur de ma liste : sans jeu porté, cette page ne la connaît pas.
    const withoutGames = (registry || []).filter((entry) => entry.gamesOf && !(countOf(entry.id) > 0)
        && (remote || !servers.some((server) => server.listing?.consoles?.[entry.id] > 0))).map((entry) => entry.id).join("|");
    const consoles = useMemo(() => registry && registry.filter((entry) => !withoutGames.split("|").includes(entry.id)), [registry, withoutGames]);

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
    // Un serveur sans copie ne compte rien ; null si l'on ne sait pas ce qu'il y a ici. SEUL LE SERVEUR EXPLORÉ COMPTE
    // (`shownServers`) : les jeux des autres ne sont pas dans la bibliothèque. Ni un disque
    // caché (`hiddenDisks`) : le kernel compte sans lui (`shownCounts`). La page retirait du total tout ce que le
    // disque caché avait, même les jeux aussi sur un disque montré : *FF XVI* sur Gamebox et Nuxbox, Nuxbox caché,
    // « Bibliothèque (1) » pour deux ports (le porteur, 2026-11-30).
    const libraryCountOf = useCallback((consoleId) => {
        const here = chosen ? 0 : hiddenDisks.size ? (shownCounts ? shownCounts[consoleId] || 0 : null) : countOf(consoleId);

        // Moins ceux qu'il ne fait que prêter (ses ressources externes, `lent`) : la bibliothèque ne les montre pas.
        return here === null ? null : shownServers.reduce((total, server) => total + Math.max(0, (server.listing?.consoles?.[consoleId] || 0) - (server.listing?.lent?.[consoleId] || 0)), here);
    }, [countOf, hiddenDisks, shownCounts, shownServers, chosen]);

    const refreshCounts = useCallback(() => {
        listConsoleCounts().then((answer) => {
            const next = toCounts(answer);

            if (next) {
                setCounts(next);
            }
        });
        readShownCounts();
    }, [readShownCounts]);

    // LES JEUX D'ICI ONT CHANGÉ (chantier 111, `#1038`) : un jeu posé dans le dossier, téléchargé, retiré, un disque relu. Le
    // kernel le dit console par console (le sujet `library` : l'instant de son dernier changement). Leur liste gardée
    // s'oublie, les nombres et les disques se relisent, et la bibliothèque ouverte sur l'une d'elles relit la sienne
    // (`gamesChanged`, Library.jsx). La première nouvelle dit où l'on en est : les listes viennent d'être lues.
    const [gamesChanged, setGamesChanged] = useState({});
    const lastChanged = useRef(null);

    useEffect(() => (idle || remote || CLIENT || !channelReady ? undefined : subscribeTopic("library", (changed) => {
        const before = lastChanged.current;
        const now = changed || {};
        const moved = before ? Object.keys({ ...before, ...now }).filter((id) => before[id] !== now[id]) : [];
        lastChanged.current = now;

        if (moved.length) {
            moved.forEach((id) => lists.current.delete(id));
            readDisks();
            refreshCounts();
            setGamesChanged(now);
        }
    })), [idle, remote, channelReady, readDisks, refreshCounts]);

    // Relire les appareils Remote Play (après en avoir enregistré ou supprimé un, Réglages › Remote Play) : l'écran
    // Remote Play les montre sans recharger la page.
    const refreshDevices = useCallback(() => readDevices(capabilities, remote).then(setDevices), [capabilities, remote]);
    // UNE CONSOLE COUPÉE OU RALLUMÉE POUR TOUT LE SERVEUR (chantier 66) : la page la grise ou la rend tout de suite.
    const markConsoleDisabled = useCallback((id, disabled) => setConsoles((current) => (current
        ? current.map((entry) => (entry.id === id ? { ...entry, disabled } : entry))
        : current)), []);
    // LES RÉSOLUTIONS DU FLUX D'UNE CONSOLE, réglées sur sa page (chantier 108) : l'engrenage de ses jeux
    // les suit aussitôt.
    const markStreamSizes = useCallback((id, streamSizes) => setConsoles((current) => (current
        ? current.map((entry) => (entry.id === id ? { ...entry, streamSizes } : entry))
        : current)), []);

    // Relire ma liste FE (après y avoir ajouté ou retiré un serveur, Réglages › Profil › Fédération).
    const refreshOwnServers = useCallback(() => listServers().then((answer) => {
        if (answer.ok) {
            setServers(answer.data || []);
        }

        return answer.ok ? answer.data || [] : [];
    }), []);
    const refreshServers = mine ? mine.refreshServers : refreshOwnServers;
    // Relire les jumelages (après en avoir fait ou retiré un, Réglages › Fédération). Rien pour un joueur.
    const isAdmin = CLIENT || Boolean(user && user.role_level <= 1);
    const refreshExchanges = useCallback(() => (isAdmin ? listExchangeServers() : Promise.resolve({ ok: true, data: [] })).then((answer) => {
        if (answer.ok) {
            setExchanges(answer.data || []);
        }

        return answer.ok ? answer.data || [] : [];
    }), [isAdmin]);

    useEffect(() => {
        if (!idle) {
            refreshExchanges();
        }
    }, [idle, refreshExchanges, returns]);

    // LES CONSOLES REMOTE PLAY DES SERVEURS FÉDÉRÉS SE RELISENT (le porteur, 2026-12-07, `#874` : « le remoteplay de la
    // fédération ne s'affiche pas ») : elles n'étaient lues qu'au montage de la page, et la fenêtre de GameFlex OS ne
    // se recharge jamais. Un serveur ajouté ou retiré, un compte fédéré relié, oublié ou refusé, et toutes les deux
    // minutes (une console enregistrée chez un ami) : on les redemande. L'état des serveurs avec elles : celui qui
    // répond de nouveau perd sa croix sans qu'on recharge la page.
    useEffect(() => {
        if (idle || remote || !channelReady) {
            return undefined;
        }
        const reread = () => readDevices(capabilities, remote).then(setDevices);
        const timer = setInterval(reread, 120000);
        const leave = onFederationSessionChanged(() => {
            reread();
            refreshServers();
        });

        return () => {
            clearInterval(timer);
            leave();
        };
    }, [idle, remote, channelReady, capabilities, refreshServers]);
    useEffect(() => {
        if (!idle && !remote && channelReady && serversRead) {
            readDevices(capabilities, remote).then(setDevices);
        }
        // Les serveurs, pas leur relecture identique : un serveur de plus ou de moins.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [servers.map((server) => server.id).join(",")]);

    // LE CLIENT DE LA FÉDÉRATION (chantier 100, B3) : un serveur rejoint ou retiré change ses serveurs ET ses consoles
    // — le registre est celui de ses serveurs (libs/client.js).
    useEffect(() => (idle || !CLIENT ? undefined : onClientServersChanged(() => {
        refreshServers();
        refreshExchanges();
        fetchConsoles().then(setConsoles);
    })), [idle, refreshServers, refreshExchanges]);

    const setShowEmpty = useCallback((on) => {
        setShowEmptyState(on);

        try {
            localStorage.setItem(SHOW_EMPTY_KEY, on ? "on" : "off");
        } catch {
            // Sans stockage, le choix ne vaut que pour cette page.
        }
    }, []);

    // MONTRER OU CACHER LES JEUX D'UN DISQUE INTERNE pour ce compte (chantier 88) : tout de suite à l'écran, puis au
    // service des comptes ; refusé, le choix revient — la page dit pourquoi (la réponse est rendue).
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
        consoles, capabilities, disks, servers, serversRead, refreshServers, exchanges, refreshExchanges, devices, refreshDevices, invites, answerInvite, loadHere, patchHere, forgetHere,
        countOf, libraryCountOf, refreshCounts, paramsConsoles, showEmpty, setShowEmpty, shownServers, markConsoleDisabled, markStreamSizes,
        shownDisks, hiddenDisks, setDiskShown, shownHere, gamesChanged, chosenServer: chosen, setChosenServer, explores, reachable, reloads,
        // UNE PARTIE PRIVÉE (`#838`) — ce qu'un administrateur ouvre depuis les Réglages pour y travailler : Steam sans
        // jeu, l'installation d'un jeu PC. Jamais « En direct », ni comptée sur son onglet : son propriétaire la
        // retrouve dans « Ma partie en cours » ; un autre administrateur, à qui le kernel la donne pour l'aider, la
        // regarde par le lien qu'on lui envoie (la page de jeu lit la liste entière, libs/session-pool.js).
        sessions: sessions.filter((session) => !session.private),
        ownSessions: sessions.filter((session) => isOwnSession(session, user?.username)),
    }), [consoles, capabilities, disks, servers, serversRead, refreshServers, exchanges, refreshExchanges, devices, refreshDevices, sessions, invites, answerInvite, loadHere, patchHere,
        forgetHere, countOf, libraryCountOf, refreshCounts, paramsConsoles, showEmpty, setShowEmpty, shownServers, markConsoleDisabled, markStreamSizes,
        shownDisks, hiddenDisks, setDiskShown, shownHere, gamesChanged, chosen, setChosenServer, explores, reachable, reloads, user]);

    return <DataContext.Provider value={value}>{children}</DataContext.Provider>;
}

// LES ÉCRANS DE PLATEFORME, par famille — une famille par onglet (Streamex,
// Retrogaming, Remote Play ; libs/tabs.js). Chaque famille par ordre alphabétique, comme le
// menu de la webapp (le porteur, 2026-10-11). Remote Play : LES APPAREILS ENREGISTRÉS, seuls,
// des consoles accordées au compte (le porteur, 2026-11-14, chantier 53, P12 : « il faut retirer
// la Playstation 4 de remoteplay car j'avais dit qu'on affiche que les consoles enregistrées ») —
// un type sans appareil n'a plus d'écran ; une console s'enregistre dans Réglages › Remote Play.
// LES CONSOLES ET LES APPAREILS DU SERVEUR EXPLORÉ (chantier 107, `chosenServer`) : le serveur principal montre les siens, un
// serveur fédéré les siens — les consoles où son listing compte des jeux (moins celles qu'il a coupées), ses appareils
// Remote Play — et rien d'ici. Une console qu'il a et que notre registre ne connaît pas (coupée ici, ou plus récente
// chez lui) ne se montre pas encore : son nom et sa façon de jouer viennent de notre registre.
export function usePlatforms() {
    const { consoles, devices, servers, chosenServer, explores } = useData();
    const { user } = useAuth();

    return useMemo(() => {
        if (!consoles) {
            return null;
        }
        const explored = chosenServer ? servers.find((server) => String(server.id) === chosenServer) : null;
        const listed = explored?.listing?.consoles || {};
        const cut = new Set(explored?.listing?.disabled || []);
        const its = (entry) => !chosenServer || (listed[entry.id] > 0 && !cut.has(entry.id));
        const recent = consoles.filter((entry) => entry.method === "streamex" && its(entry)).sort(byName);
        const retro = consoles.filter((entry) => entry.method === "retrogaming" && its(entry)).sort(byName);
        const remote = [];

        for (const entry of consoles.filter((item) => item.method === "remoteplay" && allows(user?.consoles, item)).sort(byName)) {
            const hostType = entry.id.replace(/^rp-/, "").toUpperCase();
            const own = devices.filter((device) => String(device.hostType).toUpperCase() === hostType && explores(device.serverId));

            own.forEach((device) => remote.push({ id: `device-${device.serverId ? device.serverId + "-" : ""}${device.id}`, kind: "device", family: "remote", console: entry, device,
                name: device.hostName || device.name || entry.name }));
        }

        return [
            ...recent.map((entry) => ({ id: entry.id, kind: "console", family: "recent", console: entry, name: entry.name })),
            ...retro.map((entry) => ({ id: entry.id, kind: "console", family: "retro", console: entry, name: entry.name })),
            ...remote,
        ];
    }, [consoles, devices, servers, chosenServer, explores, user]);
}
