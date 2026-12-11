// GAMEFLEX FE, LE CLIENT DE LA FÉDÉRATION (chantier 100, B3) — la même page, ouverte sous `/fe/`, sans kernel à elle.
//
// Elle ne tient que des connexions : pour chaque serveur rejoint, son adresse, son nom, le jeton de l'accès qu'il a
// délivré à cet appareil, et les comptes qu'on y a. Tout le reste se lit chez chaque serveur, aux routes que son kernel
// sert aux autres serveurs (`/api/v1/federation/…`, ouvertes aux pages de toute origine) :
//   - l'en-tête de son listing (S7) : ses consoles, leurs nombres de jeux, ce que l'accès laisse lancer ;
//   - les jeux d'une console, déjà mis en forme (S3) ;
//   - la session d'un compte, ouverte par le jeton de ce compte ET le jeton de l'accès ;
//   - son registre des consoles (`/api/v1/consoles`, sans jeton).
//
// LES ÉCRANS NE CHANGENT PAS, CE SONT LEURS SOURCES : libs/api.js, libs/data.jsx et libs/federation.js prennent ici ce
// qu'ils demandaient à notre kernel. Ce que rien ne remplace encore répond « pas encore sur cet appareil »
// (`not_served`, le filet de libs/api.js), au lieu d'appeler un kernel qui n'existe pas.
//
// L'APPAREIL N'A PAS DE COMPTE : la page ne lui retient aucun droit. Ce sont les comptes de chaque serveur qui décident,
// par leur session (`consoles`) et par l'accès délivré (`granted`).

import { explained, kernel } from "./api.js";
import { openSocket } from "./open-socket.js";

export const CLIENT_BASE = "/fe";

// Le mode client se choisit par l'adresse, comme la console du PC (`/desktop`, index.js) : la même construction sert
// les deux, chez le serveur comme chez le téléphone (shared/webpage rend la page sous tout chemin).
export const CLIENT = window.location.pathname === CLIENT_BASE || window.location.pathname.startsWith(`${CLIENT_BASE}/`);

// L'UTILISATEUR DE LA PAGE : l'appareil, qui n'a pas de compte. Toutes les consoles, parce qu'il ne retient rien —
// la session du compte choisi chez chaque serveur dit ce qu'il lance (playBlock, libs/federation.js).
export const DEVICE_USER = { id: "fe", username: "", displayName: "", consoles: ["*"], role_level: 2 };

// LE NOM SOUS LEQUEL L'APPAREIL SE PRÉSENTE (`from`) : la fenêtre du code d'appairage le montre chez le serveur (« Code
// utilisé par … »), et la liste des accès délivrés le garde.
export const DEVICE_NAME = "GameFlex FE";

const STORE_KEY = "gameflex-fe";

// LA MÉMOIRE DU CLIENT, dans ce navigateur : `{servers: [{id, link, hostname, token, accounts, chosen}], pin}`. `token` est
// le jeton de l'accès au serveur (catalogue) ; `accounts`, `[{username, displayName, token, expiresAt}]`, les comptes qu'on
// y a (B3.4) ; `chosen`, le nom du compte qui joue ; `pin`, le code de l'appareil (B3.7, clientPin).
function readStore() {
    try {
        const stored = JSON.parse(localStorage.getItem(STORE_KEY) || "{}");

        return { servers: Array.isArray(stored?.servers) ? stored.servers : [], pin: typeof stored?.pin === "string" ? stored.pin : "" };
    } catch {
        return { servers: [], pin: "" };
    }
}

const listeners = new Set();

// `servers` faux : seuls les comptes ont changé — la liste des serveurs n'a pas à se relire (libs/federation.js prévient
// ceux qui dépendent de la session).
function writeStore(store, servers = true) {
    try {
        localStorage.setItem(STORE_KEY, JSON.stringify(store));
    } catch {
        // Stockage refusé (navigation privée) : rien ne se garde, la page le dira au prochain chargement.
    }
    if (servers) {
        listeners.forEach((listener) => listener());
    }
}

// Un serveur rejoint ou retiré : data.jsx relit la liste.
export function onClientServersChanged(listener) {
    listeners.add(listener);

    return () => listeners.delete(listener);
}

// LES SERVEURS DE NOUVEAU JOIGNABLES (chantier 101, V5b) : le tunnel du client VPN les porte désormais — la page les avait
// lus hors ligne avant lui, à son ouverture loin de la maison (libs/client-vpn.js). Ils se relisent.
export const clientServersReached = () => listeners.forEach((listener) => listener());

export const clientServers = () => readStore().servers;

// LES SERVEURS ATTENDENT LES ROUTES DU VPN (chantier 101, V5b) : le temps que le client VPN décide, en direct ou par le
// tunnel, la page n'appelle pas ses serveurs (libs/api.js, kernelAt ; les consoles ; les parties en cours). Une connexion
// commencée avant le tunnel resterait coincée dans Chromium (libs/client-vpn.js).
let routes = Promise.resolve();

export const holdClientServers = (ready) => {
    routes = ready;
};
export const clientRoutes = () => routes;
const storedServer = (serverId) => clientServers().find((server) => String(server.id) === String(serverId)) || null;
const hostOf = (server) => ({ origin: server.link, token: server.token });

// L'ADRESSE TAPÉE, complétée comme le kernel la complète (remote.NormalizeLink) : sans schéma, http pour une adresse du
// réseau local, https ailleurs. Vide : ce n'est pas une adresse.
export function normalizeLink(text) {
    let link = String(text || "").trim().replace(/\/+$/, "");

    if (!link) {
        return "";
    }
    if (!link.includes("://")) {
        const host = link.split("/")[0].replace(/:\d+$/, "").replace(/^\[|\]$/g, "").toLowerCase();
        const ipv4 = /^\d{1,3}(\.\d{1,3}){3}$/.test(host) && /^(10|127)\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\.|^169\.254\./.test(host);
        const local = ipv4 || (host.includes(":") && /^(::1$|f[cd]|fe80)/.test(host));
        link = `${local || host.endsWith(".local") || !host.includes(".") ? "http" : "https"}://${link}`;
    }

    try {
        const parsed = new URL(link);

        return (parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.host ? link : "";
    } catch {
        return "";
    }
}

// UNE INVITATION (`<serveur>/invite/<code>`) : son adresse et son code (remote.ParseInvitation). Null : ce n'en est pas une.
export function parseInvitation(text) {
    try {
        const parsed = new URL(String(text || "").trim());
        const at = parsed.pathname.lastIndexOf("/invite/");
        const code = at < 0 ? "" : parsed.pathname.slice(at + "/invite/".length).replace(/^\/+|\/+$/g, "");

        return /^[A-Za-z0-9_-]{22}$/.test(code) ? { link: `${parsed.protocol}//${parsed.host}${parsed.pathname.slice(0, at)}`, code } : null;
    } catch {
        return null;
    }
}

const postJson = (body, extra = {}) => ({ method: "POST", headers: { "Content-Type": "application/json", ...extra }, body: JSON.stringify(body) });

// ÉCHANGER UN CODE CHEZ UN SERVEUR (`POST /federation/redeem`) — celui d'un accès au serveur (`federation`) ou d'un
// compte (`account`, B3.4). L'appareil se dit client (`X-GameFlex-Kind`) : l'accès délivré le garde. Rend la réponse du
// kernel (`data` : `{kind, token, identity, displayName, scopes, hostname}`).
const redeem = (link, code, kind) => kernel("/federation/redeem", postJson({ code, kind, from: DEVICE_NAME }, { "X-GameFlex-Kind": "client" }),
    { origin: link, token: "" });

// UN REFUS À LA FORME DU KERNEL (`{ok, status, data, errorCode, errorMessage}`), dit par son code (common.errorCodes).
const refusal = (errorCode, status = 400) => ({ ok: false, status, data: null, errorCode, errorMessage: explained(errorCode) });
const known = (link) => clientServers().some((server) => server.link === link);

// VÉRIFIER LE JETON D'UN ACCÈS chez son serveur (`/federation/identity`) : `data` `{hostname, identity, scopes}` — ce
// que rend `POST /api/v1/servers/check` de notre kernel, que la page « Rejoindre un serveur » appelle.
export const checkAccess = (link, token) => kernel("/federation/identity", {}, { origin: normalizeLink(link), token: String(token || "").trim() });

// ÉCHANGER LE CODE D'UN ACCÈS AU SERVEUR (celui que montre son mode appairage, ou d'une invitation) puis vérifier le jeton né :
// la réponse de `POST /api/v1/servers/redeem` de notre kernel, refaite ici — `data` `{link, token, hostname, identity,
// scopes}`. Un serveur déjà rejoint est refusé AVANT l'échange : le code ne se perd pas. Une vérification qui échoue ne
// perd pas le jeton né : il se garde sous le nom que l'échange a rendu.
export async function redeemAccess(link, code) {
    const address = normalizeLink(link);

    if (!address) {
        return refusal("invalidLink");
    }
    if (known(address)) {
        return refusal("alreadyRegistered", 409);
    }
    const redeemed = await redeem(address, String(code || "").replace(/\s/g, ""), "federation");

    if (!redeemed.ok || !redeemed.data?.token) {
        return redeemed.status === 0 ? refusal("serverUnreachable", 502) : redeemed;
    }
    const probe = await checkAccess(address, redeemed.data.token);
    const seen = probe.ok ? probe.data : redeemed.data;

    return { ...redeemed, data: { link: address, token: redeemed.data.token, hostname: seen.hostname, identity: seen.identity, scopes: seen.scopes || [] } };
}

// Ou son invitation (`<serveur>/invite/<code>`).
export function redeemInvitation(invitation) {
    const parsed = parseInvitation(invitation);

    return parsed ? redeemAccess(parsed.link, parsed.code) : Promise.resolve(refusal("notInvitation"));
}

// GARDER UN SERVEUR REJOINT, son jeton vérifié : la réponse de `POST /api/v1/server-registry` (le service des comptes,
// `{ok, item: {id}, detail}`). Un identifiant jamais repris : la session gardée d'un serveur retiré (libs/federation.js)
// ne sert pas au suivant.
export function addClientServer({ link, serverToken, hostname }) {
    const address = normalizeLink(link);

    if (!address || known(address)) {
        return Promise.resolve({ ok: false, status: address ? 409 : 400, item: null, detail: explained(address ? "alreadyRegistered" : "invalidLink") });
    }
    const store = readStore();
    const server = { id: Date.now(), link: address, hostname: hostname || address, token: String(serverToken || "").trim(), accounts: [], chosen: "" };
    writeStore({ ...store, servers: [...store.servers, server] });

    return Promise.resolve({ ok: true, status: 201, item: { id: server.id }, detail: "" });
}

// LES SERVEURS GARDÉS, à la forme de `GET /api/v1/server-registry` (le service des comptes) : la liste des serveurs
// rejoints (settings/Federation.jsx, `loadServers`) les montre, et lit leur état dans `listServers`. Sans leur jeton.
export const clientRegistry = () => Promise.resolve({ ok: true, status: 200, items: clientServers().map(({ id, link, hostname }) => ({ id, link, hostname })), detail: "" });

// RETIRER UN SERVEUR de ce client : la réponse de `DELETE /api/v1/server-registry/{id}`. Son accès reste valable chez
// lui tant qu'il ne le révoque pas (Réglages › Fédération › Accès délivrés, de son côté).
export function removeClientServer(serverId) {
    const store = readStore();
    writeStore({ ...store, servers: store.servers.filter((server) => String(server.id) !== String(serverId)) });

    return Promise.resolve({ ok: true, status: 204, item: null, detail: "" });
}

// RENOMMER UN SERVEUR de ce client (chantier 106) : la réponse de `PATCH /api/v1/server-registry/{id}`. Vide, il
// reprend son adresse, comme au service des comptes.
export function renameClientServer(serverId, hostname) {
    const store = readStore();
    let renamed = null;
    const servers = store.servers.map((server) => {
        if (String(server.id) !== String(serverId)) {
            return server;
        }
        renamed = { ...server, hostname: String(hostname || "").trim() || server.link };

        return renamed;
    });

    if (!renamed) {
        return Promise.resolve({ ok: false, status: 404, item: null, detail: "" });
    }
    writeStore({ ...store, servers });

    return Promise.resolve({ ok: true, status: 200, item: { id: renamed.id, link: renamed.link, hostname: renamed.hostname }, detail: "" });
}

// UN SERVEUR À LA FORME DE `GET /api/v1/servers` (knownServer, federation_devices.go), tiré de l'en-tête de son listing
// lu chez lui (S7) : les écrans le lisent comme s'il venait de notre kernel. `state` : sa réponse à l'instant —
// `refused` quand il refuse le jeton de l'accès (révoqué), `offline` quand il ne répond pas.
function knownServer(server, answer) {
    const header = answer.ok ? answer.data : null;
    const roms = header?.sections?.roms || {};

    return {
        id: server.id,
        link: server.link,
        // LE NOM GARDÉ ICI D'ABORD : celui du serveur à l'ajout, ou celui qu'on lui a donné depuis (chantier 106) ; gardé
        // sous son adresse (il ne s'en donnait pas), celui que son listing dit.
        hostname: (server.hostname && server.hostname !== server.link ? server.hostname : header?.name) || server.link,
        state: answer.ok ? "online" : answer.status === 401 ? "refused" : "offline",
        listing: header ? {
            updatedAt: header.updatedAt,
            server: header.server,
            machine: header.machine,
            scopes: header.scopes || [],
            consoles: roms.consoles || {},
            lent: roms.lent,
            granted: header.consoles,
            disabled: header.disabledConsoles || [],
            relayAllowed: Boolean(header.relayAllowed),
        } : undefined,
    };
}

// LES SERVEURS REJOINTS, chacun lu chez lui : `{ok, data}` comme `listServers` (libs/api.js). Un serveur qui ne répond
// pas reste dans la liste, sans listing, marqué hors ligne.
export async function readClientServers() {
    const servers = clientServers();
    const answers = await Promise.all(servers.map((server) => kernel("/federation/listing/header", {}, hostOf(server))));

    return { ok: true, status: 200, data: servers.map((server, index) => knownServer(server, answers[index])) };
}

// LE REGISTRE DES CONSOLES, réuni : celui de chaque serveur rejoint (`GET /api/v1/consoles`, sans jeton), la première
// entrée de chaque console gardée. Une console n'est coupée que si tous ses serveurs l'ont coupée : la coupure d'un
// serveur se lit dans son listing (`disabled`, playBlock).
export async function clientConsoles() {
    await clientRoutes();
    const registries = await Promise.all(clientServers().map(async (server) => {
        try {
            const body = await (await fetch(`${server.link}/api/v1/consoles`)).json();
            const items = Array.isArray(body) ? body : body?.data;

            return Array.isArray(items) ? items : [];
        } catch {
            return [];
        }
    }));
    const union = new Map();

    registries.flat().forEach((entry) => {
        const kept = union.get(entry.id);
        union.set(entry.id, kept ? { ...kept, disabled: Boolean(kept.disabled && entry.disabled) } : entry);
    });

    return [...union.values()];
}

// LES JEUX D'UNE CONSOLE CHEZ UN SERVEUR, déjà mis en forme chez lui (S3) : la réponse de `listRoms` (libs/api.js).
export function clientGames(consoleId, serverId, query = "") {
    const server = storedServer(serverId);

    if (!server) {
        return Promise.resolve({ ok: false, status: 404, data: null, errorCode: "", errorMessage: "" });
    }

    return kernel(`/federation/games/${encodeURIComponent(consoleId)}${query ? `?${new URLSearchParams({ q: query })}` : ""}`, {}, hostOf(server));
}

// LES PARTIES EN COURS D'UN SERVEUR, POUSSÉES (B3.6) : son WebSocket `/federation/sessions` (`#747`), ouvert avec le jeton
// de l'accès — ce que notre kernel tient pour la page d'un serveur (le sujet `servers/<id>/sessions`,
// facade.FollowPeerSessions). Le jeton passe dans l'adresse : un navigateur ne pose pas d'en-tête sur un WebSocket. Le
// serveur pousse la liste entière à chaque changement ; perdu, le socket se rouvre à un pas qui double, borné, comme chez
// l'ami du kernel — sauf si l'accès est refusé (révoqué) : il reste fermé. UN SOCKET PAR SERVEUR, partagé par les écrans
// qui l'écoutent (l'en-tête et En direct en ont chacun besoin) : le dernier parti le ferme. Rend de quoi arrêter.
const FOLLOW_RETRY_FIRST = 2000;
const FOLLOW_RETRY_MAX = 60000;
const FOLLOW_HELD_LONG = 30000;
const followed = new Map();

export function followClientSessions(serverId, onList) {
    const key = String(serverId);
    let entry = followed.get(key);

    if (!entry) {
        entry = { listeners: new Set(), list: null };
        const shared = entry;
        shared.stop = followServer(serverId, (list) => {
            shared.list = list;
            shared.listeners.forEach((listener) => listener(list));
        });
        followed.set(key, shared);
    }
    const shared = entry;
    shared.listeners.add(onList);

    if (shared.list) {
        onList(shared.list);
    }

    return () => {
        shared.listeners.delete(onList);

        if (!shared.listeners.size && followed.get(key) === shared) {
            followed.delete(key);
            shared.stop();
        }
    };
}

function followServer(serverId, onList) {
    const server = storedServer(serverId);

    if (!server) {
        return () => {};
    }
    let socket = null;
    let stopped = false;
    let retry = null;
    let wait = FOLLOW_RETRY_FIRST;
    const open = async () => {
        await clientRoutes();
        if (stopped) {
            return;
        }
        const since = Date.now();
        let admitted = false;

        socket = openSocket(`${server.link.replace(/^http/, "ws")}/api/v1/federation/sessions?token=${encodeURIComponent(server.token)}`);
        socket.onopen = () => {
            admitted = true;
        };
        socket.onmessage = (event) => {
            try {
                const frame = JSON.parse(event.data);

                onList(Array.isArray(frame?.data) ? frame.data : []);
            } catch {
                // Une trame illisible ne change rien à la liste.
            }
        };
        socket.onclose = async () => {
            socket = null;

            if (stopped) {
                return;
            }
            onList([]);
            // Une poignée de main manquée ne dit pas pourquoi : l'accès se revérifie, et un refus arrête là.
            if (!admitted && (await checkAccess(server.link, server.token)).status === 401) {
                return;
            }
            wait = Date.now() - since > FOLLOW_HELD_LONG ? FOLLOW_RETRY_FIRST : Math.min(wait * 2, FOLLOW_RETRY_MAX);

            if (!stopped) {
                retry = setTimeout(open, wait);
            }
        };
    };
    open();

    return () => {
        stopped = true;
        clearTimeout(retry);
        socket?.close();
    };
}

// LA COQUILLE ANDROID (B4.3) : dans l'application GameFlex FE, la page a un pont, `GameFlexFE`
// (WebViewCompat.addWebMessageListener, réservé à l'origine de la page embarquée) ; dans un navigateur, rien.
export const SHELL = CLIENT ? window.GameFlexFE || null : null;

// UN MESSAGE DE LA COQUILLE, d'une sorte (`{type, …}`), à chaque fois qu'il arrive ; rend de quoi ne plus écouter.
// `tellShell` lui écrit (`discovery.start`, `update.check`…). Hors de la coquille, rien.
export function listenShell(type, onMessage) {
    if (!SHELL) {
        return () => {};
    }
    const heard = (event) => {
        try {
            const message = JSON.parse(event.data);

            if (message?.type === type) {
                onMessage(message);
            }
        } catch {
            // Un message illisible ne dit rien.
        }
    };

    SHELL.addEventListener("message", heard);

    return () => SHELL.removeEventListener("message", heard);
}

export const tellShell = (message) => SHELL?.postMessage(message);

// LES SERVEURS DU RÉSEAU LOCAL, CHERCHÉS PAR LA COQUILLE (B4.3) : ce que le sujet `discovery` du kernel donne à la page
// d'un serveur (`[{instance, name, link, address}]`), que la coquille trouve par le DNS-SD d'Android et pousse à chaque
// changement. Elle ne cherche que tant qu'une page écoute. Rend de quoi arrêter.
export function followShellDiscovery(onServers) {
    if (!SHELL) {
        return () => {};
    }
    const stop = listenShell("discovery", (message) => onServers(Array.isArray(message.servers) ? message.servers : []));

    tellShell("discovery.start");

    return () => {
        stop();
        tellShell("discovery.stop");
    };
}

// « Chercher de nouveau » : la coquille repart d'une recherche neuve.
export const searchShellDiscovery = () => tellShell("discovery.search");

// LES MANETTES DE L'APPAREIL (B3.7) : la correspondance des touches d'une manette physique et les dispositions de la
// manette à l'écran, que le serveur range sous le compte (service des comptes, `/key-mapping` et `/key-positioning`) —
// ici dans ce navigateur, l'appareil n'ayant pas de compte. Les mêmes réponses que ces routes, servies par `credential`
// (libs/api.js) : Réglages › Manettes et la manette d'une partie ne changent pas. Null pour toute autre route.
const PADS_KEY = "gameflex-fe-pads";

function readPads() {
    try {
        const stored = JSON.parse(localStorage.getItem(PADS_KEY) || "{}");

        return { mappings: Array.isArray(stored?.mappings) ? stored.mappings : [], positionings: Array.isArray(stored?.positionings) ? stored.positionings : [] };
    } catch {
        return { mappings: [], positionings: [] };
    }
}

function writePads(pads) {
    try {
        localStorage.setItem(PADS_KEY, JSON.stringify(pads));

        return true;
    } catch {
        return false;
    }
}

const served = (status, { item = null, items = null } = {}) => ({
    ok: true, status, item, items, pagination: items ? { total: items.length, page: 1 } : null, detail: "", codes: [], refusal: "", retryAfter: 0,
});
const unserved = (code, status) => ({ ok: false, status, item: null, items: null, pagination: null, detail: explained(code), codes: [], refusal: code, retryAfter: 0 });

export function deviceCredential(path, options = {}) {
    const [route, query = ""] = String(path).split("?");

    if (route !== "/key-mapping" && route !== "/key-positioning") {
        return null;
    }
    const params = new URLSearchParams(query);
    const method = String(options.method || "GET").toUpperCase();
    let body = {};

    try {
        body = options.body ? JSON.parse(options.body) : {};
    } catch {
        body = {};
    }
    const pads = readPads();
    const at = new Date().toISOString();
    const kept = (status, extra) => (method === "GET" || writePads(pads) ? served(status, extra) : unserved("device_storage_failed", 507));

    if (route === "/key-mapping") {
        const device = body.physical_device_id ?? params.get("physical_device_id") ?? "";
        const controller = body.controller_name ?? params.get("controller_name") ?? "";
        const same = (entry) => entry.physical_device_id === device && entry.controller_name === controller;

        if (method === "GET") {
            return served(200, { items: pads.mappings.filter((entry) => (!device || entry.physical_device_id === device) && (!controller || entry.controller_name === controller)) });
        }
        if (method === "DELETE") {
            pads.mappings = pads.mappings.filter((entry) => !same(entry));

            return kept(204);
        }
        const item = { physical_device_id: device, physical_device_type: body.physical_device_type || "", controller_name: controller, mapping: body.mapping || {}, updated_at: at };
        pads.mappings = [...pads.mappings.filter((entry) => !same(entry)), item];

        return kept(201, { item });
    }
    const controller = body.controller_name ?? params.get("controller_name") ?? "";

    if (method === "GET") {
        return served(200, { items: pads.positionings.filter((entry) => !controller || entry.controller_name === controller).sort((a, b) => a.slot_index - b.slot_index) });
    }
    if (method === "DELETE") {
        const slot = Number(params.get("slot_index"));
        pads.positionings = pads.positionings.filter((entry) => !(entry.controller_name === controller && entry.slot_index === slot));

        return kept(204);
    }
    // Cinq dispositions par manette ; celle « en jeu » est unique (le service des comptes fait de même).
    if (!(body.slot_index >= 1 && body.slot_index <= 5)) {
        return unserved("bad_request", 400);
    }
    const item = { controller_name: controller, slot_index: body.slot_index, is_default: Boolean(body.is_default), layout: body.layout ?? [],
        opacity: typeof body.opacity === "number" ? body.opacity : 1, updated_at: at };
    pads.positionings = [...pads.positionings.filter((entry) => !(entry.controller_name === controller && entry.slot_index === item.slot_index))
        .map((entry) => (item.is_default && entry.controller_name === controller ? { ...entry, is_default: false } : entry)), item];

    return kept(201, { item });
}

// L'ADRESSE D'UNE ROUTE DE LA FÉDÉRATION CHEZ UN SERVEUR (`/api/v1/federation…`), pour ce qu'une page lit elle-même —
// une image, une fiche (libs/images.js, libs/metadata.js) ; vide pour un serveur inconnu.
export function clientAddress(serverId, path) {
    const server = storedServer(serverId);

    return server ? `${server.link}/api/v1/federation${path}` : "";
}

// LE JETON D'UNE TELLE ADRESSE : celui de l'accès du serveur qu'elle vise (tokenFor, libs/api.js).
export const clientTokenFor = (address) => clientServers().find((server) => String(address).startsWith(`${server.link}/`))?.token || "";

// LE FOND D'UNE CONSOLE : celui du premier serveur rejoint qui en prête un (`/federation/metadata/{console}/backgrounds`,
// `#740`), à la forme de `GET /retrogaming/consoles/{id}/backgrounds` — `server` nomme ce serveur, comme quand notre
// kernel emprunte le fond d'un serveur fédéré.
export async function clientConsoleBackgrounds(consoleId) {
    for (const server of clientServers()) {
        const answer = await kernel(`/federation/metadata/${encodeURIComponent(consoleId)}/backgrounds`, {}, hostOf(server));

        if (answer.ok && (answer.data?.slots || []).some((slot) => slot.name)) {
            return { ...answer, data: { ...answer.data, server: server.id, serverName: server.hostname } };
        }
    }

    return { ok: true, status: 200, data: { slots: [], extra: [] }, errorCode: "", errorMessage: "" };
}

// LE COMPTE QUI JOUE CHEZ UN SERVEUR : celui qu'on a choisi, sinon le premier ; null sans compte.
const chosenAccount = (server) => server?.accounts?.find((entry) => entry.username === server.chosen) || server?.accounts?.[0] || null;

// LES COMPTES DE CET APPAREIL CHEZ UN SERVEUR (B3.4 ; idée 8 du plan) : `{accounts, chosen}` — chacun
// `{username, displayName, token, expiresAt}` (`expiresAt` : l'échéance de sa connexion, nulle « jusqu'à déconnexion »),
// et le nom de celui qui joue.
export function clientAccounts(serverId) {
    const server = storedServer(serverId);

    return { accounts: server?.accounts || [], chosen: chosenAccount(server)?.username || "" };
}

// Ranger les comptes d'un serveur (et celui qui joue).
function keepAccounts(serverId, change) {
    const store = readStore();
    writeStore({ ...store, servers: store.servers.map((server) => (String(server.id) === String(serverId) ? { ...server, ...change(server) } : server)) }, false);
}

// CHOISIR LE COMPTE QUI JOUE chez ce serveur : il reste choisi pour lui, sur cet appareil.
export function chooseClientAccount(serverId, username) {
    keepAccounts(serverId, () => ({ chosen: username }));
}

// UNE SESSION CHEZ UN SERVEUR (`POST /federation/session`) : le jeton du compte, et celui de l'accès
// (`X-GameFlex-Access`) sans lequel le serveur n'ouvre rien. À la forme de la réponse de `GET /servers/{id}/session`
// (libs/federation.js) : `accountRefused` quand il refuse le jeton du compte (révoqué, échu, régénéré),
// `federationRefused` quand il refuse celui de l'accès, `serverUnreachable` quand il ne répond pas.
async function sessionFor(server, token) {
    const answer = await kernel("/federation/session", {
        method: "POST",
        headers: { "X-GameFlex-Access": server.token, "X-GameFlex-Kind": "client", "X-GameFlex-From": DEVICE_NAME },
    }, { origin: server.link, token });

    if (answer.status === 0) {
        return { ...answer, errorCode: "serverUnreachable" };
    }

    return answer.ok ? answer : { ...answer, errorCode: answer.status === 401 ? "accountRefused" : answer.status === 403 ? "federationRefused" : answer.errorCode };
}

// LA SESSION DU COMPTE CHOISI CHEZ UN SERVEUR : `noFederatedAccount` sans compte ici.
export async function openClientSession(serverId) {
    const server = storedServer(serverId);
    const account = chosenAccount(server);

    if (!account) {
        return { ok: false, status: 401, data: null, errorCode: "noFederatedAccount" };
    }

    return sessionFor(server, account.token);
}

// RÉVOQUER UNE CONNEXION chez son serveur (`POST /federation/session/revoke`, S4), avec son jeton même. Vrai si elle
// n'y vaut plus : révoquée, ou déjà inconnue de lui (401) ; faux s'il ne répond pas.
async function revokeAccount(server, token) {
    const answer = await kernel("/federation/session/revoke", { method: "POST" }, { origin: server.link, token });

    return answer.ok || answer.status === 401;
}

// SE CONNECTER À UN COMPTE CHEZ UN SERVEUR (B3.4) : son code d'appairage (celui de son mode appairage), son invitation
// ou son jeton — la réponse de `PUT /api/v1/servers/{id}/account` de notre kernel, refaite ici. Le code s'échange chez lui
// (`kind: "account"`) ; le jeton s'essaie en ouvrant une session, et un jeton refusé ne se garde pas. Le compte se range
// avec les autres — ceux déjà là restent — et devient celui qui joue. Le même compte connecté de nouveau remplace son
// ancienne connexion, révoquée chez lui. `data` : la session.
export async function signInClientAccount(serverId, { token = "", invitation = "", code = "" }) {
    const server = storedServer(serverId);

    if (!server) {
        return refusal("not_found", 404);
    }
    let accountToken = String(token).trim();

    if (String(code).trim() || String(invitation).trim()) {
        const typed = String(code).replace(/\s/g, "");
        const parsed = typed ? null : parseInvitation(invitation);

        if (typed && !/^\d{6}$/.test(typed)) {
            return refusal("notPairingCode");
        }
        if (!typed && !parsed) {
            return refusal("notInvitation");
        }
        const redeemed = await redeem(server.link, typed || parsed.code, "account");

        if (!redeemed.ok || !redeemed.data?.token) {
            return redeemed.status === 0 ? refusal("serverUnreachable", 502) : redeemed;
        }
        accountToken = redeemed.data.token;
    }
    const answer = await sessionFor(server, accountToken);

    if (!answer.ok || !answer.data?.token) {
        return answer;
    }
    const session = answer.data;
    const replaced = (server.accounts || []).find((entry) => entry.username === session.username && entry.token !== accountToken);

    if (replaced) {
        revokeAccount(server, replaced.token);
    }
    keepAccounts(serverId, (kept) => ({
        accounts: [...(kept.accounts || []).filter((entry) => entry.username !== session.username),
            { username: session.username, displayName: session.displayName || "", token: accountToken, expiresAt: session.connectionExpiresAt || null }],
        chosen: session.username,
    }));

    return answer;
}

// SE DÉCONNECTER DU COMPTE CHOISI chez ce serveur (B3.4) : sa connexion se révoque chez lui (« Par sécurité », le
// porteur, 2026-12-07), puis il quitte cet appareil ; le suivant joue. La réponse de `DELETE /api/v1/servers/{id}/account`
// de notre kernel : `revoked` faux quand le serveur n'a pas répondu — la connexion y vaut encore, la page le dit.
export async function signOutClientAccount(serverId) {
    const server = storedServer(serverId);
    const account = chosenAccount(server);

    if (!account) {
        return { ok: false, status: 404, data: null, errorCode: "noFederatedAccount", errorMessage: "" };
    }
    const revoked = await revokeAccount(server, account.token);
    keepAccounts(serverId, (kept) => {
        const accounts = (kept.accounts || []).filter((entry) => entry.username !== account.username);

        return { accounts, chosen: accounts[0]?.username || "" };
    });

    return { ok: true, status: 200, data: { revoked }, errorCode: "", errorMessage: "" };
}

// LE CODE PIN DE L'APPAREIL (B3.7) : quatre chiffres, facultatif, demandés à l'ouverture de la page (screens/access/
// PinLock.jsx) — ce qui garde les comptes de cet appareil de qui passe devant. Il se range EN CLAIR avec les serveurs :
// le chiffrer n'ajouterait rien, dix mille combinaisons s'essaient en un instant, et les jetons qu'il garde sont à côté.
// Ce n'est qu'un verrou d'écran. Vide : pas de code.
export const clientPin = () => readStore().pin;

export const isPin = (text) => /^\d{4}$/.test(String(text || ""));

// Poser (quatre chiffres) ou retirer ("") le code ; faux si le navigateur ne garde rien.
export function setClientPin(pin) {
    const store = { ...readStore(), pin: isPin(pin) ? String(pin) : "" };

    try {
        localStorage.setItem(STORE_KEY, JSON.stringify(store));
    } catch {
        return false;
    }

    return clientPin() === store.pin;
}

// CODE OUBLIÉ : les comptes de cet appareil le quittent (leurs connexions révoquées chez leurs serveurs, au mieux), et
// le code avec eux — les serveurs rejoints restent. Ce que le code gardait part avec lui : sans cela, l'oublier
// suffirait à l'ouvrir.
export async function forgetClientAccounts() {
    const store = readStore();
    await Promise.all(store.servers.flatMap((server) => (server.accounts || []).map((account) => revokeAccount(server, account.token).catch(() => false))));
    const servers = readStore().servers.map((server) => ({ ...server, accounts: [], chosen: "" }));

    try {
        localStorage.setItem(STORE_KEY, JSON.stringify({ servers, pin: "" }));
    } catch {
        return false;
    }

    return true;
}
