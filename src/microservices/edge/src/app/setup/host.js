import { CLIENT, CLIENT_BASE } from "../libs/client.js";
import { back } from "../libs/input.js";
import { clientAnswer } from "./client.js";

// SON ADRESSE : `/setup`, et `/fe/setup` au client de la fédération. `/desktop`, celle d'avant (0.24), y mène : une application Android installée de longue date
// ouvre encore celle-là chez le GameFlex OS qu'elle configure.
export const SETUP_BASE = CLIENT ? `${CLIENT_BASE}/setup` : "/setup";
const under = (path, base) => path === base || path.startsWith(`${base}/`);
if (under(window.location.pathname, "/desktop")) {
    window.history.replaceState(null, "", window.location.pathname.replace("/desktop", SETUP_BASE) + window.location.search);
}
export const atSetup = () => under(window.location.pathname, SETUP_BASE);

// QUI RÉPOND À L'ACCUEIL (chantier 110 ; le porteur, 2026-12-24 : « OS, AppImage, APK ont tous un serveur setup qui restent cohérent aussi niveau UI ») : la
// page ne le demande jamais, elle fait un geste (`call`) et lit l'état. Les mêmes gestes, les mêmes réponses, d'où qu'elle vienne :
//   - LE LANCEUR du PC et de GameFlex OS (cmd/desktop/console.go), par HTTP, `/api/v1/desktop…` : à la machine, et aux téléphones qu'elle a appairés ;
//   - L'APPLICATION ANDROID, qui embarque cette page (SetupHost.java), par son pont `GameFlexSetup` : rien ne s'ouvre sur le téléphone, qu'une autre
//     application pourrait appeler, et le serveur peut être arrêté : c'est d'ici qu'on le démarre ;
//   - PERSONNE, chez GameFlex FE, qui n'a pas de serveur : la page se répond (client.js).
const bridge = window.GameFlexSetup || null;

// À LA MACHINE, OU DEPUIS UN TÉLÉPHONE ? La fenêtre du PC ouvre l'accueil sur 127.0.0.1 ; l'application Android appairée à un GameFlex OS l'ouvre à son
// adresse au réseau (chantier 105, cmd/desktop/pairing.go). Ce qui ne vaut que devant la machine (y ouvrir GameFlex, le QR de l'appairage) ne se montre
// que là.
export const AT_MACHINE = Boolean(bridge) || CLIENT || ["127.0.0.1", "localhost", "[::1]"].includes(window.location.hostname);

// LE PONT : une demande numérotée, sa réponse au même numéro ; entre les deux, les lignes d'une demande qui avance (`onLine`). Sans numéro, l'état a
// changé (le serveur a démarré, un disque est branché) : l'application le pousse, la page ne le relit jamais à l'horloge ; ou l'on a pressé le bouton
// Retour d'Android, qui fait ce que fait celui de la page, et quitte l'application quand il n'y a plus rien derrière elle.
const waiting = new Map();
const followers = new Set();
let asked = 0;

if (bridge) {
    bridge.onmessage = ({ data }) => {
        const message = JSON.parse(data);
        const request = waiting.get(message.id);

        if (message.state) {
            followers.forEach((follower) => follower(message.state));
        } else if (message.back) {
            if (!back()) {
                overBridge("/quit", "POST");
            }
        } else if (message.line) {
            request?.onLine?.(message.line);
        } else if (request) {
            waiting.delete(message.id);
            request.resolve({ ok: message.status < 300, status: message.status, ...message.body });
        }
    };
}

const overBridge = (path, method, body, onLine) => new Promise((resolve) => {
    asked += 1;
    waiting.set(asked, { resolve, onLine });
    bridge.postMessage(JSON.stringify({ id: asked, path, method, body }));
});

// Une réponse qui dure s'écrit au fil de l'eau, un objet JSON par ligne (la mise à jour, le système en direct).
async function linesOf(response, onLine) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffered = "";

    for (;;) {
        const { value, done } = await reader.read();

        if (done) {
            return;
        }
        buffered += decoder.decode(value, { stream: true });
        const lines = buffered.split("\n");
        buffered = lines.pop();
        lines.filter(Boolean).forEach((line) => onLine(JSON.parse(line)));
    }
}

async function overHttp(path, method, body, onLine, signal) {
    const response = await fetch(`/api/v1/desktop${path}`, {
        method, signal, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined,
    });

    if (onLine && response.ok) {
        await linesOf(response, onLine);

        return { ok: true, status: response.status };
    }

    return { ok: response.ok, status: response.status, ...(await response.json()) };
}

// UN GESTE : `{ok, status, …sa réponse}` ; `{ok: false, status: 0}`, personne ne répond.
export const call = (path, method = "GET", body = undefined, { onLine = null, signal = undefined } = {}) => (bridge ? overBridge(path, method, body, onLine)
    : CLIENT ? clientAnswer(path, method, onLine) : overHttp(path, method, body, onLine, signal).catch(() => ({ ok: false, status: 0 })));

// L'ÉTAT QUI CHANGE DE LUI-MÊME ; rend de quoi ne plus l'écouter. Au PC, il ne change que par un geste, dont la réponse est le nouvel état.
export const followState = (follower) => {
    followers.add(follower);

    return () => followers.delete(follower);
};

// OUVRIR GAMEFLEX, là où il est servi (`url`) ; l'application le montre elle-même.
export const openGameflex = (url) => {
    if (bridge) {
        call("/open", "POST");
    } else {
        window.location.href = url;
    }
};
