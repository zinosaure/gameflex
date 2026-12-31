// GAMEFLEX FE, LE CLIENT DE LA FÉDÉRATION (chantier 100, B3) — la même page, ouverte sous `/fe/`, sans kernel à elle.
//
// Elle ne tient que des connexions : UNE ENTRÉE PAR COMPTE FÉDÉRÉ (chantier 107 ; le porteur, 2026-12-23), comme la liste
// FE d'un compte chez un serveur — l'adresse de son serveur, son nom, le compte, et le jeton de la connexion que le code
// de « Fédérer mon compte » a fait naître. Tout le reste se lit chez chaque serveur, avec ce jeton, aux routes que son
// kernel sert aux autres (`/api/v1/federation/…`, ouvertes aux pages de toute origine) :
//   - l'en-tête de son listing (S7) : ses consoles, leurs nombres de jeux ;
//   - les jeux d'une console, déjà mis en forme (S3) ;
//   - la session du compte ;
//   - son registre des consoles (`/api/v1/consoles`, sans jeton).
// L'accès d'un appareil (le code du mode appairage d'un serveur, `kind: "federation"`) n'y sert plus : c'est le jumelage
// de GameFlex EX, entre serveurs.
//
// LES ÉCRANS NE CHANGENT PAS, CE SONT LEURS SOURCES : libs/api.js, libs/data.jsx et libs/federation.js prennent ici ce
// qu'ils demandaient à notre kernel. Ce que rien ne remplace encore répond « pas encore sur cet appareil »
// (`not_served`, le filet de libs/api.js), au lieu d'appeler un kernel qui n'existe pas.
//
// L'APPAREIL N'A PAS DE COMPTE : la page ne lui retient aucun droit. Ce sont les comptes qui décident, par leur session
// (`consoles`, `pinRequired`).

import { isLocalAddress } from "./address.js";
import { FEDERATION_PROTOCOL, FEDERATION_PROTOCOL_HEADER, explained, isOutdated, kernel } from "./api.js";
import { accountCode } from "./server-code.js";

export const CLIENT_BASE = "/fe";

// Le mode client se choisit par l'adresse, comme l'accueil d'un appareil (`/setup`, index.js) : la même construction sert
// les deux, chez le serveur comme chez le téléphone (shared/webpage rend la page sous tout chemin).
export const CLIENT = window.location.pathname === CLIENT_BASE || window.location.pathname.startsWith(`${CLIENT_BASE}/`);

// L'UTILISATEUR DE LA PAGE : l'appareil, qui n'a pas de compte. Toutes les consoles, parce qu'il ne retient rien —
// la session du compte choisi chez chaque serveur dit ce qu'il lance (playBlock, libs/federation.js).
export const DEVICE_USER = { id: "fe", username: "", displayName: "", consoles: ["*"], role_level: 2 };

// LE NOM SOUS LEQUEL L'APPAREIL SE PRÉSENTE (`from`) : la fenêtre du code d'appairage le montre chez le serveur (« Code
// utilisé par … »), et la liste des accès délivrés le garde.
export const DEVICE_NAME = "GameFlex FE";

const STORE_KEY = "gameflex-fe";

// LA MÉMOIRE DU CLIENT, dans ce navigateur : `{servers: [{id, link, hostname, account, displayName, token}], pin}` — une
// entrée par compte fédéré, `token` le jeton de sa connexion ; `pin`, le code de l'appareil (B3.7, clientPin). Une entrée
// sans compte (l'accès d'appareil d'avant le chantier 107) ne se lit plus : elle part à la prochaine écriture.
const isEntry = (entry) => Boolean(entry && typeof entry.account === "string" && entry.account && typeof entry.token === "string" && entry.token);

function readStore() {
    try {
        const stored = JSON.parse(localStorage.getItem(STORE_KEY) || "{}");

        return { servers: Array.isArray(stored?.servers) ? stored.servers.filter(isEntry) : [], pin: typeof stored?.pin === "string" ? stored.pin : "" };
    } catch {
        return { servers: [], pin: "" };
    }
}

const listeners = new Set();

// `servers` faux : seul le jeton d'une entrée a changé — la liste n'a pas à se relire (libs/federation.js prévient ceux
// qui dépendent de la session).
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

// Une entrée ajoutée ou retirée : data.jsx relit la liste.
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
        link = `${isLocalAddress(link) ? "http" : "https"}://${link}`;
    }

    try {
        const parsed = new URL(link);

        return (parsed.protocol === "http:" || parsed.protocol === "https:") && parsed.host ? link : "";
    } catch {
        return "";
    }
}

const postJson = (body, extra = {}) => ({ method: "POST", headers: { "Content-Type": "application/json", ...extra }, body: JSON.stringify(body) });

// ÉCHANGER LE CODE D'UN COMPTE CHEZ SON SERVEUR (`POST /federation/redeem`, `kind: "account"`), avec le nom du compte qui
// l'a créé (chantier 107 : le code ne vaut que pour lui). L'appareil se dit client (`X-GameFlex-Kind`) : la connexion le
// garde ; et il annonce la version de la fédération qu'il parle, sans laquelle le serveur refuse l'échange. Rend la
// réponse du kernel (`data` : `{kind, token, identity, displayName, hostname}`) ; un serveur d'une autre version, son
// refus (`peerOutdated`, `selfOutdated`, kernelAt).
const redeemAccount = (link, code, username) => kernel("/federation/redeem",
    postJson({ code, kind: "account", username, from: DEVICE_NAME },
        { "X-GameFlex-Kind": "client", [FEDERATION_PROTOCOL_HEADER]: String(FEDERATION_PROTOCOL) }), { origin: link, token: "" });

// UN REFUS À LA FORME DU KERNEL (`{ok, status, data, errorCode, errorMessage}`), dit par son code (common.errorCodes).
const refusal = (errorCode, status = 400) => ({ ok: false, status, data: null, errorCode, errorMessage: explained(errorCode) });
const sameAccount = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
const entryOf = (link, account) => clientServers().find((server) => server.link === link && sameAccount(server.account, account)) || null;

// LA CONNEXION NÉE D'UN CODE : il s'échange chez le serveur contre le jeton, qui s'essaie en ouvrant une session —
// refusé, il ne se garde pas. `{ok, token, session, hostname}`, ou le refus à la forme du kernel.
async function openAccount(link, code, username) {
    // UN SERVEUR D'UNE AUTRE VERSION NE SE FÉDÈRE PAS (chantier 107) : dit par le côté à mettre à jour, comme le kernel
    // le dit (remote.CheckProtocol). Sa version se lit AVANT de lui confier le code — son `/identity` sans jeton refuse
    // et l'annonce ; un GameFlex d'avant le module consommerait le code sans rien vérifier —, puis sur l'échange même
    // (kernelAt la lit à chaque réponse).
    const ahead = await kernel("/federation/identity", {}, { origin: link, token: "" });

    if (ahead.status === 0 || ahead.status >= 500) {
        return refusal("serverUnreachable", 502);
    }
    if (isOutdated(ahead.errorCode)) {
        return ahead;
    }
    const redeemed = await redeemAccount(link, code, username);

    if (isOutdated(redeemed.errorCode)) {
        return redeemed;
    }
    if (!redeemed.ok || !redeemed.data?.token) {
        return redeemed.status === 0 ? refusal("serverUnreachable", 502) : redeemed;
    }
    const answer = await sessionFor({ link }, redeemed.data.token);

    if (!answer.ok || !answer.data?.token) {
        return answer;
    }

    return { ok: true, token: redeemed.data.token, session: answer.data, answer, hostname: redeemed.data.hostname || "" };
}

// RAJOUTER UN COMPTE FÉDÉRÉ (chantier 107) : l'adresse de son serveur, le nom du compte là-bas et le code de son
// « Fédérer mon compte » — la réponse de `POST /api/v1/servers` de notre kernel, refaite ici. UNE ENTRÉE PAR COMPTE (le
// porteur, 2026-12-23) : le même compte du même serveur, déjà là, est refusé AVANT l'échange (le code ne se perd pas) ;
// un autre compte du même serveur en fait une autre. Un identifiant jamais repris : la session gardée d'une entrée
// retirée (libs/federation.js) ne sert pas à la suivante. `data` : l'entrée.
export async function addClientAccount({ link = "", username = "", code = "" }) {
    const address = normalizeLink(link);
    const name = String(username).trim();
    const typed = String(code).replace(/\s/g, "");

    if (!address) {
        return refusal("invalidLink");
    }
    if (!/^\d{6}$/.test(typed)) {
        return refusal("notPairingCode");
    }
    if (entryOf(address, name)) {
        return refusal("alreadyRegistered", 409);
    }
    const opened = await openAccount(address, typed, name);

    if (!opened.ok) {
        return opened;
    }
    if (entryOf(address, opened.session.username)) {
        revokeAccount(address, opened.token);

        return refusal("alreadyRegistered", 409);
    }
    const store = readStore();
    const entry = { id: Date.now(), link: address, hostname: opened.hostname || address, account: opened.session.username,
        displayName: opened.session.displayName || "", token: opened.token };
    writeStore({ ...store, servers: [...store.servers, entry] });

    return { ok: true, status: 201, data: { id: entry.id, link: entry.link, hostname: entry.hostname, account: entry.account, accountName: entry.displayName },
        errorCode: "", errorMessage: "" };
}

// UNE ENTRÉE À LA FORME DE `GET /api/v1/servers` (federation.Known, kiosk.go du module), tirée de l'en-tête du listing de
// son serveur, lu chez lui (S7) : les écrans la lisent comme si elle venait de notre kernel. `state` : sa réponse à
// l'instant — `refused` quand il refuse le jeton de la connexion (révoquée), `offline` quand il ne répond pas. `code` :
// l'adresse de ses pages (`/fe/<code>/…`, chantier 107), celle que le registre lui donnerait (libs/server-code.js).
function knownServer(server, answer, code) {
    const header = answer.ok ? answer.data : null;
    const roms = header?.sections?.roms || {};

    return {
        id: server.id,
        code,
        link: server.link,
        account: server.account,
        // Le nom affiché de ce compte là-bas, que sa dernière connexion a dit : l'entrée se montre sous lui (libs/api.js
        // `entryNamed`).
        accountName: server.displayName || "",
        // Le nom que le serveur avait à l'ajout ; gardé sous son adresse (il ne s'en donnait pas), celui que son listing dit.
        hostname: (server.hostname && server.hostname !== server.link ? server.hostname : header?.name) || server.link,
        state: answer.ok ? "online" : answer.status === 401 ? "refused" : isOutdated(answer.errorCode) ? answer.errorCode : "offline",
        listing: header ? {
            updatedAt: header.updatedAt,
            server: header.server,
            machine: header.machine,
            scopes: header.scopes || [],
            consoles: roms.consoles || {},
            lent: roms.lent,
            disabled: header.disabledConsoles || [],
            // Les résolutions du flux de chaque console (chantier 108) ; absentes d'un serveur d'avant.
            streamSizes: header.streamSizes,
            relayAllowed: Boolean(header.relayAllowed),
        } : undefined,
    };
}

// LES COMPTES FÉDÉRÉS, chacun lu chez son serveur : `{ok, data}` comme `listServers` (libs/api.js). Un serveur qui ne
// répond pas reste dans la liste, sans listing, marqué hors ligne. Le code d'une entrée se tire de son lien et de son
// compte (accountCode) ; deux entrées au même code : la seconde prend le suivant, dans l'ordre où on les a ajoutées.
export async function readClientServers() {
    const servers = clientServers();
    const answers = await Promise.all(servers.map((server) => kernel("/federation/listing/header", {}, hostOf(server))));
    const taken = new Set();

    return {
        ok: true,
        status: 200,
        data: servers.map((server, index) => {
            const code = accountCode(server.link, server.account, (candidate) => taken.has(candidate));
            taken.add(code);

            return knownServer(server, answers[index], code);
        }),
    };
}

// LE REGISTRE DES CONSOLES, réuni : celui de chaque serveur (`GET /api/v1/consoles`, sans jeton, une fois par serveur
// même s'il porte plusieurs comptes), la première entrée de chaque console gardée. Une console n'est coupée que si tous
// ses serveurs l'ont coupée : la coupure d'un serveur se lit dans son listing (`disabled`, playBlock).
export async function clientConsoles() {
    await clientRoutes();
    const registries = await Promise.all([...new Set(clientServers().map((server) => server.link))].map(async (link) => {
        try {
            const body = await (await fetch(`${link}/api/v1/consoles`)).json();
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

// LE JETON D'UNE TELLE ADRESSE : celui d'une connexion au serveur qu'elle vise (tokenFor, libs/api.js).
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

// UNE SESSION CHEZ UN SERVEUR (`POST /federation/session`) : le jeton de la connexion d'un compte. À la forme de la
// réponse de `GET /servers/{id}/session` (libs/federation.js) : `accountRefused` quand il refuse le jeton (révoqué,
// régénéré), le code qu'il donne quand le compte est suspendu ou désactivé, `serverUnreachable` quand il ne répond pas.
async function sessionFor(server, token) {
    const answer = await kernel("/federation/session", {
        method: "POST",
        headers: { "X-GameFlex-Kind": "client", "X-GameFlex-From": DEVICE_NAME },
    }, { origin: server.link, token });

    if (answer.status === 0) {
        return { ...answer, errorCode: "serverUnreachable" };
    }

    return answer.ok ? answer : { ...answer, errorCode: answer.status === 401 ? "accountRefused" : answer.errorCode };
}

// LA SESSION DU COMPTE D'UNE ENTRÉE : `not_found` pour une entrée qui n'est plus là.
export async function openClientSession(serverId) {
    const server = storedServer(serverId);

    return server ? sessionFor(server, server.token) : refusal("not_found", 404);
}

// RÉVOQUER UNE CONNEXION chez son serveur (`POST /federation/session/revoke`, S4), avec son jeton même. Vrai si elle
// n'y vaut plus : révoquée, ou déjà inconnue de lui (401) ; faux s'il ne répond pas.
async function revokeAccount(link, token) {
    const answer = await kernel("/federation/session/revoke", { method: "POST" }, { origin: link, token });

    return answer.ok || answer.status === 401;
}

// SE RECONNECTER AU COMPTE D'UNE ENTRÉE, sa connexion révoquée là-bas : le code de son « Fédérer mon compte », avec le nom
// du compte — la réponse de `PUT /api/v1/servers/{id}/account` de notre kernel, refaite ici. Le compte de l'entrée, jamais
// un autre (409 `otherAccount` : un autre compte de ce serveur est une autre entrée). La nouvelle connexion remplace
// l'ancienne, révoquée chez lui. `data` : la session.
export async function signInClientAccount(serverId, { code = "", username = "" }) {
    const server = storedServer(serverId);

    if (!server) {
        return refusal("not_found", 404);
    }
    if (username && !sameAccount(username, server.account)) {
        return refusal("otherAccount", 409);
    }
    const typed = String(code).replace(/\s/g, "");

    if (!/^\d{6}$/.test(typed)) {
        return refusal("notPairingCode");
    }
    const opened = await openAccount(server.link, typed, server.account);

    if (!opened.ok) {
        return opened;
    }
    if (!sameAccount(opened.session.username, server.account)) {
        revokeAccount(server.link, opened.token);

        return refusal("otherAccount", 409);
    }
    revokeAccount(server.link, server.token);
    const store = readStore();
    writeStore({ ...store, servers: store.servers.map((entry) => (String(entry.id) === String(serverId)
        ? { ...entry, token: opened.token, displayName: opened.session.displayName || entry.displayName } : entry)) }, false);

    return opened.answer;
}

// SE DÉCONNECTER D'UN COMPTE FÉDÉRÉ (B3.4) : sa connexion se révoque chez son serveur (« Par sécurité », le porteur,
// 2026-12-07), puis l'entrée quitte cet appareil — la réponse de `DELETE /api/v1/servers/{id}/account` de notre kernel :
// `revoked` faux quand le serveur n'a pas répondu, la connexion y vaut encore, la page le dit.
export async function signOutClientAccount(serverId) {
    const server = storedServer(serverId);

    if (!server) {
        return { ok: false, status: 404, data: null, errorCode: "not_found", errorMessage: "" };
    }
    const revoked = await revokeAccount(server.link, server.token);
    const store = readStore();
    writeStore({ ...store, servers: store.servers.filter((entry) => String(entry.id) !== String(serverId)) });

    return { ok: true, status: 200, data: { revoked }, errorCode: "", errorMessage: "" };
}

// LE CODE PIN DE L'APPAREIL (B3.7) : quatre chiffres, facultatif, demandés à l'ouverture de la page (screens/access/
// PinLock.jsx) — ce qui garde les comptes de cet appareil de qui passe devant. Il se range EN CLAIR avec les entrées :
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

// CODE OUBLIÉ : les comptes fédérés de cet appareil le quittent (leurs connexions révoquées chez leurs serveurs, au
// mieux), et le code avec eux. Ce que le code gardait part avec lui : sans cela, l'oublier suffirait à l'ouvrir.
export async function forgetClientAccounts() {
    await Promise.all(readStore().servers.map((server) => revokeAccount(server.link, server.token).catch(() => false)));

    try {
        localStorage.setItem(STORE_KEY, JSON.stringify({ servers: [], pin: "" }));
    } catch {
        return false;
    }
    listeners.forEach((listener) => listener());

    return true;
}
