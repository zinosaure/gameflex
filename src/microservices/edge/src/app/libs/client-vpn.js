// LE CLIENT VPN DE GAMEFLEX FE (chantier 101, V5b) — dans l'application GameFlex FE, la page joint les serveurs rejoints
// par le tunnel de chacun quand ils ne répondent pas en direct. C'est le travail que fait le kernel de GameFlex OS, de
// l'AppImage et de l'application (mobileapp/kernel/vpn_client.go), refait ici : le FE n'a pas de kernel, et c'est la page
// qui tient les serveurs et le jeton de leur accès (libs/client.js).
//
// LA COQUILLE FAIT CE QU'UNE PAGE NE FAIT PAS (client/…/VpnTunnel.java, par le pont `GameFlexFE`) :
//   - la clé de l'appareil : elle n'en donne que la publique, la privée n'en sort jamais ;
//   - l'autorisation d'Android (sa fenêtre, jamais en silence) ;
//   - le tunnel, par la bibliothèque WireGuard d'Android : la page lui donne les tunnels, sans clé privée ;
//   - les tunnels du démarrage, qu'elle lui confie : il les monte avant la page, au prochain démarrage (rememberBoot) ;
//   - les changements de réseau (le réseau sous le VPN) ;
//   - les essais des serveurs, que la page ne peut pas faire elle-même (voir reach, plus bas).
//
// LE TRAVAIL, À CHAQUE CHANGEMENT, JAMAIS À INTERVALLE : l'interrupteur, un serveur rejoint ou retiré, un changement de
// réseau ou l'autorisation, que la coquille annonce. Un passage à la fois ; ce qui arrive pendant, après lui.
//   1. Les tunnels manquants, demandés à chaque serveur avec le jeton de son accès (`POST /api/v1/vpn/tunnel`).
//   2. DIRECT D'ABORD : au changement de réseau (et au premier passage), chaque serveur est essayé à son adresse
//      (`/api/v1/capabilities`, 4 s) par le réseau sous le VPN, à côté du tunnel, qui reste monté le temps de l'essai ;
//      celui qui répond est « Direct ».
//   3. Ceux qui ne répondent pas passent au tunnel : la coquille monte exactement ceux-là. Puis chacun est essayé à travers
//      lui : « Par le VPN », sinon « Injoignable » — jusque-là, il reste « en cours d'essai ».
//
// PENDANT UN PASSAGE QUI PEUT CHANGER LES ROUTES (le premier, un changement de réseau), LA PAGE N'APPELLE PAS SES SERVEURS
// (holdClientServers, libs/client.js) : une connexion que Chromium commence avant le tunnel reste en attente, avec
// l'adresse du Wi-Fi, que le serveur ignore une fois le tunnel monté ; et Chromium la donne aux requêtes suivantes vers
// la même adresse. La bibliothèque attendait ainsi plus de vingt secondes après le montage (vu le 2026-12-08, V5b).
//
// L'interrupteur et les tunnels reçus se gardent dans ce navigateur (`gameflex-fe-vpn`) ; rien d'eux n'est secret.

import { credential } from "./api.js";
import { clientServers, clientServersReached, DEVICE_NAME, holdClientServers, listenShell, onClientServersChanged, SHELL, tellShell } from "./client.js";

const STORE_KEY = "gameflex-fe-vpn";
const PROBE_TIMEOUT_MS = 4000;
// UN ESSAI QUI ÉCHOUE VITE SE REFAIT, deux fois au plus : le réseau qui vient de changer, ou le tunnel tout juste monté,
// n'a pas toujours fini de s'installer. Un essai qui expire, ou qu'un serveur refuse, est une réponse.
const PROBE_ATTEMPTS = 3;
const PROBE_AGAIN_MS = 700;
// Le montage par la coquille : la bibliothèque WireGuard, puis les routes d'Android (3 s au plus chacune).
const MOUNT_TIMEOUT_MS = 15000;
// Les serveurs attendent un passage au plus ce temps-là : un passage qui traîne ne bloque pas la page.
const HOLD_MAX_MS = 20000;

// `{on, tunnels: {[serverId]: {serverKey, endpoint, address, allowedIPs, keepalive}}}`.
function readStore() {
    try {
        const stored = JSON.parse(localStorage.getItem(STORE_KEY) || "{}");

        return { on: stored?.on === true, tunnels: stored?.tunnels && typeof stored.tunnels === "object" ? stored.tunnels : {} };
    } catch {
        return { on: false, tunnels: {} };
    }
}

function writeStore(store) {
    try {
        localStorage.setItem(STORE_KEY, JSON.stringify(store));
    } catch {
        // Stockage refusé : l'interrupteur ne se garde pas.
    }
}

// Ce que la page sait : l'état de chaque serveur, ce que la coquille dit (son problème, la clé publique), ce qui est monté.
// `mounted` est inconnu (null) au chargement : le premier montage part toujours, et la coquille ne remonte pas ce qu'elle
// tient déjà (la page rechargée).
// Hors de la coquille (un navigateur), `browser` : pas encore fait, et la page dit quoi faire (V6).
const state = { states: {}, platform: SHELL ? "unsupported" : "browser", key: "", failure: "", mounted: null, boot: null, started: false };
const listeners = new Set();
const changed = () => listeners.forEach((listener) => listener(clientVPNView()));

// L'ÉTAT POUR LA PAGE (settings/VpnClient.jsx), à la forme de `GET /api/v1/device/vpn` du kernel (vpnView). Tant que la
// coquille ne peut rien monter, aucun serveur n'est « en cours d'essai ».
export function clientVPNView() {
    const store = readStore();
    const servers = clientServers().map((server) => ({
        id: server.id,
        name: server.hostname,
        state: state.states[server.id] || (store.on && state.platform === "" ? "checking" : ""),
        address: store.tunnels[server.id]?.address || "",
    }));

    servers.sort((a, b) => String(a.name).toLowerCase().localeCompare(String(b.name).toLowerCase()));

    return { on: store.on, serverOn: false, problem: state.platform || state.failure, servers };
}

// LE PONT : une demande à la coquille, et sa réponse (`{type: "vpn", step, …}`) — `id` pour un montage.
let nextId = 0;

function ask(message, step, id = null, timeout = 5000) {
    return new Promise((resolve) => {
        let stop = () => {};
        const timer = setTimeout(() => {
            stop();
            resolve(null);
        }, timeout);

        stop = listenShell("vpn", (answer) => {
            if (answer.step === step && (id === null || answer.id === id)) {
                clearTimeout(timer);
                stop();
                resolve(answer);
            }
        });
        tellShell(message);
    });
}

// Ce que dit la coquille : `vpnPermission` tant qu'Android n'a pas autorisé le VPN, et la clé publique de l'appareil.
async function readShell() {
    const answer = await ask("vpn.status", "status");

    state.platform = answer ? answer.problem || "" : "unsupported";
    state.key = answer?.key || "";
}

// Les tunnels de ces serveurs, tels que la coquille les monte : `{name, serverKey, endpoint, address, allowedIPs,
// keepalive}`, dans l'ordre de leur clé — le même montage s'écrit toujours de même.
const mountable = (servers, tunnels) => servers.map((server) => ({ name: server.hostname, ...tunnels[server.id] }))
    .sort((a, b) => (a.serverKey < b.serverKey ? -1 : a.serverKey > b.serverKey ? 1 : 0));

// MONTER EXACTEMENT CES TUNNELS (mountable), si ce n'est pas déjà ce qui est monté ; une liste vide retire le tunnel.
// Faux si la coquille a refusé.
async function mountOnly(sorted) {
    const encoded = sorted.length ? JSON.stringify(sorted) : "";

    if (encoded === state.mounted) {
        return true;
    }
    const id = ++nextId;
    const answer = await ask(JSON.stringify({ type: "vpn.mount", id, tunnels: sorted }), "mounted", id, MOUNT_TIMEOUT_MS);

    // Refusé : la bibliothèque a pu remettre le tunnel d'avant. Ce qui est monté n'est plus su, le suivant part toujours.
    if (!answer || answer.failure) {
        state.mounted = null;

        return false;
    }
    state.mounted = encoded;

    return true;
}

// LES TUNNELS DU DÉMARRAGE, confiés à la coquille (VpnTunnel.boot) : tous ceux de la page quand le VPN est allumé, aucun
// sinon. Elle les monte au prochain démarrage AVANT LA PAGE : Chromium regarde les réseaux à sa naissance, et un tunnel
// monté après lui, sans changement de réseau, ses parties ne passaient pas par lui (le WebRTC lié au Wi-Fi). La page,
// chargée, décide de nouveau : direct d'abord, et ce qui répond en direct sort du tunnel.
function rememberBoot(sorted) {
    const encoded = JSON.stringify(sorted);

    if (encoded !== state.boot) {
        state.boot = encoded;
        tellShell(JSON.stringify({ type: "vpn.boot", tunnels: sorted }));
    }
}

// CHAQUE SERVEUR RÉPOND-IL À SON ADRESSE ? 4 s au plus, tous à la fois. `direct` : par le réseau sous le VPN, à côté du
// tunnel ; sinon par les routes d'Android, à travers le tunnel qui prend l'adresse. L'essai se fait dans la coquille
// (VpnTunnel.reach), pas par fetch : Chromium garderait la connexion d'un essai abandonné, et la donnerait coincée aux
// requêtes suivantes de la page. Elle rend `ok`, `answered`, `failed` (refusé vite, réessayé) ou `timeout`.
async function reach(servers, direct) {
    const reached = {};
    let left = servers;

    for (let attempt = 1; left.length && attempt <= PROBE_ATTEMPTS; attempt++) {
        if (attempt > 1) {
            await new Promise((resolve) => setTimeout(resolve, PROBE_AGAIN_MS));
        }
        const id = ++nextId;
        const urls = left.map((server) => `${server.link}/api/v1/capabilities`);
        const answer = await ask(JSON.stringify({ type: "vpn.reach", id, urls, direct, timeout: PROBE_TIMEOUT_MS }), "reached", id, 3 * PROBE_TIMEOUT_MS);
        const results = answer?.results || [];

        left.forEach((server, index) => {
            reached[server.id] = results[index] === "ok";
        });
        left = left.filter((server, index) => results[index] === "failed");
    }

    return reached;
}

// LES SERVEURS RETENUS le temps d'un passage qui peut changer les routes, HOLD_MAX_MS au plus.
let release = null;

function hold() {
    if (release) {
        return;
    }
    const held = new Promise((resolve) => {
        release = resolve;
    });

    holdClientServers(held);
    setTimeout(unhold, HOLD_MAX_MS);
}

function unhold() {
    if (release) {
        release();
        release = null;
    }
}

// LE TUNNEL DE CET APPAREIL CHEZ UN SERVEUR, demandé avec le jeton de son accès (la réponse du service des comptes, en
// snake_case : api/vpn.go) — à son adresse, donc seulement quand il répond en direct ; 8 s au plus, pour qu'un serveur
// absent ne bloque pas le passage. Rend `{tunnel}` ou `{state}` : `noVPN`, `refused`, `unreachable`.
async function requestTunnel(server) {
    const answer = await credential("/vpn/tunnel", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vpnKey: state.key, from: DEVICE_NAME }), signal: AbortSignal.timeout(2 * PROBE_TIMEOUT_MS) },
    { origin: server.link, token: server.token });
    const block = answer.ok ? answer.item?.vpn : null;

    if (block?.server_key && block.endpoint && block.address && block.allowed_ips?.length) {
        return { tunnel: { serverKey: block.server_key, endpoint: block.endpoint, address: block.address, allowedIPs: block.allowed_ips, keepalive: block.keepalive || 0 } };
    }
    // Un serveur d'avant le chantier 101 ne connaît pas la route ; un serveur sans VPN intégré allumé ne livre rien.
    if (answer.ok || answer.status === 404) {
        return { state: "noVPN" };
    }

    return { state: answer.status === 401 || answer.status === 403 ? "refused" : "unreachable" };
}

const DECIDED = ["direct", "tunnel", "unreachable"];
const ROUTED = ["direct", "tunnel"];

// UN PASSAGE : demander, essayer en direct, monter, vérifier.
async function pass(network) {
    const servers = clientServers();
    const store = readStore();

    if (!store.on || state.platform !== "") {
        await mountOnly([]);
        rememberBoot([]);
        state.states = {};
        state.failure = "";
        changed();

        return;
    }
    if (!state.key) {
        state.failure = "mountFailed";
        changed();

        return;
    }
    const known = new Set(servers.map((server) => String(server.id)));
    const before = { ...state.states };

    if (network) {
        hold();
    }
    state.failure = "";
    Object.keys(state.states).filter((id) => !known.has(id)).forEach((id) => delete state.states[id]);

    // 1. Les tunnels manquants.
    for (const server of servers.filter((one) => !store.tunnels[one.id])) {
        const answer = await requestTunnel(server);

        if (answer.tunnel) {
            store.tunnels[server.id] = answer.tunnel;
            writeStore({ ...readStore(), tunnels: store.tunnels });
        } else {
            state.states[server.id] = answer.state;
        }
    }
    changed();

    // 2. Direct d'abord.
    const probe = servers.filter((server) => store.tunnels[server.id] && (network || !DECIDED.includes(state.states[server.id])));

    probe.forEach((server) => {
        state.states[server.id] = "checking";
    });
    changed();
    // Ceux qui ne répondent pas restent « en cours d'essai » jusqu'à l'essai par le tunnel.
    const direct = await reach(probe, true);

    Object.entries(direct).filter(([, reached]) => reached).forEach(([id]) => {
        state.states[id] = "direct";
    });
    changed();

    // 3. Le tunnel pour les autres.
    const through = servers.filter((server) => store.tunnels[server.id]
        && (direct[server.id] === false || state.states[server.id] === "tunnel" || state.states[server.id] === "unreachable"));

    if (!(await mountOnly(mountable(through, store.tunnels)))) {
        state.failure = "mountFailed";
    }
    rememberBoot(mountable(servers.filter((server) => store.tunnels[server.id]), store.tunnels));
    const answers = await reach(through, false);

    Object.entries(answers).forEach(([id, reached]) => {
        state.states[id] = reached ? "tunnel" : "unreachable";
    });
    changed();
    // Un serveur qui change de route se relit (ce qui l'attendait, ou l'a manqué pendant le changement de réseau).
    if (Object.entries(state.states).some(([id, now]) => ROUTED.includes(now) && now !== before[id])) {
        unhold();
        clientServersReached();
    }
}

// UN PASSAGE À LA FOIS : ce qui arrive pendant en demande un autre, après lui ; `network` : tout est réessayé en direct.
let running = false;
let pending = false;
let networkPending = false;

async function kick(network) {
    networkPending = networkPending || network;
    if (running) {
        pending = true;

        return;
    }
    running = true;
    do {
        const again = networkPending;

        pending = false;
        networkPending = false;
        try {
            await pass(again);
        } catch {
            // Un passage qui échoue n'arrête pas les suivants.
        }
    } while (pending);
    running = false;
    unhold();
}

// LE DÉMARRAGE, une fois, dans la coquille seulement : ce que dit la coquille, puis un premier passage (direct d'abord).
// Elle annonce ensuite les changements de réseau, et un tunnel qu'Android a retiré (un autre VPN a pris la place).
export function startClientVPN() {
    if (!SHELL || state.started) {
        return;
    }
    if (readStore().on) {
        hold();
    }
    state.started = true;
    listenShell("vpn", (message) => {
        if (message.step === "network") {
            kick(true);
        } else if (message.step === "revoked") {
            state.mounted = "";
            readShell().then(() => kick(true));
        }
    });
    // Un serveur retiré emporte son tunnel ; un serveur rejoint est essayé.
    onClientServersChanged(() => {
        const store = readStore();
        const known = new Set(clientServers().map((server) => String(server.id)));
        const tunnels = Object.fromEntries(Object.entries(store.tunnels).filter(([id]) => known.has(id)));

        writeStore({ ...store, tunnels });
        kick(false);
    });
    readShell().then(() => kick(true));
}

// L'INTERRUPTEUR, appliqué : allumé sans l'autorisation d'Android, sa fenêtre s'ouvre (comme handleSetDeviceVPN).
export async function setClientVPN(on) {
    writeStore({ ...readStore(), on: Boolean(on) });
    if (on && state.platform === "vpnPermission") {
        askClientVPNPermission();
    }
    kick(true);

    return { ok: true, status: 200, data: clientVPNView() };
}

// « Autoriser le VPN » : la fenêtre d'Android. Sa réponse revient en état (`status`) : autorisé, un passage, direct d'abord.
export async function askClientVPNPermission() {
    const answer = await ask("vpn.permission", "status", null, 10 * 60 * 1000);

    if (answer) {
        state.platform = answer.problem || "";
        state.key = answer.key || state.key;
        kick(true);
    }

    return { ok: Boolean(answer), status: answer ? 200 : 409, data: clientVPNView() };
}

export const readClientVPN = () => Promise.resolve({ ok: true, status: 200, data: clientVPNView() });

// L'état en direct, à chaque changement (le sujet `vpn-client` du kernel) ; rend de quoi ne plus suivre.
export function followClientVPN(onView) {
    listeners.add(onView);

    return () => listeners.delete(onView);
}
