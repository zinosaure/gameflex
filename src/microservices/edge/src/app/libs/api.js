// LES APPELS AU BACKEND — les mêmes routes que la webapp, rien de plus.
//
// Deux enveloppes, comme dans src/webapp : le kernel répond
// `{success, data, errorMessage}` (service/api-client.js), le service des
// comptes `{state, item, exception}` (profile/auth/AuthContext.jsx). Le jeton
// part en `Authorization: Bearer`.
//
// LE LAUNCHER EST UNE AUTRE ORIGINE (un autre port) : il ne voit pas le
// stockage de la webapp, et garde donc son propre jeton, sous sa propre clé.

import i18n from "../i18n.js";
import { ask } from "./ask.js";
import { capabilities } from "./capabilities.js";
import { labelled } from "./format.js";
import {
    addClientAccount, CLIENT, CLIENT_BASE, clientAddress, clientConsoleBackgrounds, clientConsoles, clientGames, clientRoutes, clientTokenFor,
    deviceCredential,
    readClientServers,
} from "./client.js";
import { askClientVPNPermission, readClientVPN, setClientVPN } from "./client-vpn.js";
import { streamAuthToken, streamHostOrigin } from "./server-base.js";
import { openSocket } from "./open-socket.js";

const TOKEN_KEY = "gameflex-edge-token";
const AUTH_LOST = "gameflex-edge:auth-lost";

// Le client de la fédération (libs/client.js) n'a pas de compte ici : le jeton qu'une page connectée a laissé sur la
// même origine n'est pas le sien.
export const readToken = () => {
    if (CLIENT) {
        return null;
    }

    try {
        return localStorage.getItem(TOKEN_KEY);
    } catch {
        return null;
    }
};

// LE NOM DU COMPTE, LU DANS LE JETON sans attendre `/auth/me` : la page de jeu le met dans son offre WebRTC dès le
// premier rendu. Il vivait dans libs/sharedHost.js (`getStoredUsername`).
export function tokenUsername(token = readToken()) {
    const segments = (token || "").split(".");

    if (segments.length !== 3) {
        return null;
    }

    try {
        return JSON.parse(atob(segments[1].replace(/-/g, "+").replace(/_/g, "/"))).username || null;
    } catch {
        return null;
    }
}

// LE COMPTE DE LA PAGE A CHANGÉ (une connexion, une déconnexion, un autre compte ; pas un jeton renouvelé du même) : ce
// qu'on tenait au nom de l'ancien s'oublie (libs/federation.js, `#876`).
const IDENTITY = "gameflex-edge:identity";
export const onIdentityChanged = (listener) => {
    window.addEventListener(IDENTITY, listener);

    return () => window.removeEventListener(IDENTITY, listener);
};

// LA SESSION DE LA CONSOLE (`#975`, issue #164 ; mobilekernel, console_session.go) : devant la télé, GameFlex OS s'ouvre sur le compte qui s'y est
// connecté en dernier. La page lui dit chaque session qu'elle prend (writeToken) et celle qu'on ferme (endConsoleSession), et lui demande la sienne
// avant de montrer la connexion (consoleToken). Ailleurs (`consoleSession` faux), la machine n'en retient aucune.
const deviceSession = (method, token = null) => (capabilities().consoleSession
    ? fetch("/api/v1/device/token", { method, cache: "no-store", headers: token ? { Authorization: `Bearer ${token}` } : {} }).catch(() => null)
    : Promise.resolve(null));

export async function consoleToken() {
    const answer = await deviceSession("GET");

    return answer?.ok ? (await answer.json()).token : null;
}

export const endConsoleSession = () => deviceSession("DELETE");

export const writeToken = (token) => {
    const before = tokenUsername();

    if (token) {
        deviceSession("PUT", token);
    }
    try {
        if (token) {
            localStorage.setItem(TOKEN_KEY, token);
        } else {
            localStorage.removeItem(TOKEN_KEY);
        }
    } catch {
        // Stockage refusé (navigation privée) : le jeton ne vit que le temps de la page.
    }
    if (tokenUsername() !== before) {
        window.dispatchEvent(new Event(IDENTITY));
    }
};

// Un 401 ferme la session ; un 403 est un geste refusé, il ne dit rien du jeton
// (la même règle que la webapp, relevée le 2026-10-09).
export const onAuthLost = (listener) => {
    window.addEventListener(AUTH_LOST, listener);

    return () => window.removeEventListener(AUTH_LOST, listener);
};

const headers = (extra = {}) => {
    const token = readToken();

    return { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...extra };
};

// UN JETON NEUF EN ROUTE (chantier 55) : « Mon mot de passe » et « Déconnecter les autres appareils » coupent les
// sessions du compte, celle-ci comprise, puis rendent un jeton neuf à CET appareil. Pendant ce temps, les refus de
// l'ancien jeton arrivent (le kernel ferme les canaux en 1008) : ils attendent le neuf avant de juger quoi que ce soit.
let renewal = null;

// renewSession — `call()` rend `{ok, item: {access_token}}` ; le jeton neuf est gardé avant que les refus de
// l'ancien ne soient jugés.
export async function renewSession(call) {
    let finish = () => {};
    renewal = new Promise((resolve) => {
        finish = resolve;
    });

    try {
        const answer = await call();

        if (answer.ok && answer.item?.access_token) {
            writeToken(answer.item.access_token);
        }

        return answer;
    } finally {
        finish();
        renewal = null;
    }
}

// LE JETON QUI A REMPLACÉ `used`, POUR LE MÊME COMPTE (renewSession, ici ou dans un autre onglet), ou null : un canal du
// kernel ouvert avec l'ancien continue avec lui (libs/kernel-channel.js). `renewalDone` attend celui qui est en route.
export const renewedToken = (used) => {
    const token = readToken();

    return token && token !== used && tokenUsername(token) === tokenUsername(used) ? token : null;
};
export const renewalDone = () => renewal;

// UN 401 NE FERME LA SESSION QUE S'IL RÉPOND AU JETON COURANT (chantier 55) : `used` est le jeton de la requête —
// celui d'avant un jeton neuf (renewSession) ne déconnecte pas l'appareil qui l'a reçu.
const lose = async (status, used = readToken()) => {
    if (status !== 401 || !used) {
        return;
    }
    await renewal;

    if (used === readToken()) {
        writeToken(null);
        window.dispatchEvent(new Event(AUTH_LOST));
    }
};

// Le jeton `used` refusé ailleurs (un canal du kernel, libs/kernel-channel.js) : la session ne se ferme que s'il est
// encore le jeton courant — un canal resté sur celui d'avant un jeton neuf ne déconnecte pas l'appareil.
export const loseAuth = (used = readToken()) => lose(401, used);

// UN CANAL FERMÉ EN 1008, OU REFUSÉ À SA POIGNÉE DE MAIN (chantier 55) : la session est-elle finie ? `/auth/me` avec le
// jeton courant le dit — un 401 la ferme (lose), sinon le canal se reconnecte. La règle du canal du kernel
// (kernel-channel.js, `diagnose`), pour le canal de présence (subscribeInvites). Un seul examen à la fois, quel que
// soit le nombre de canaux fermés ensemble.
let examining = null;

export function examineSession() {
    if (!examining) {
        examining = (async () => {
            await renewal;
            const used = readToken();

            if (!used) {
                return;
            }

            try {
                const response = await fetch("/api/v1/auth/me", { headers: { Authorization: `Bearer ${used}` }, cache: "no-store" });
                await lose(response.status, used);
            } catch {
                // Le serveur ne répond pas : rien ne dit que la session est finie, le canal se reconnecte.
            }
        })().finally(() => {
            examining = null;
        });
    }

    return examining;
}

// SESSION_ENDED — le code d'une trame de fermeture qui dit « session finie » (facade.SessionEnded, la présence).
const SESSION_ENDED = 1008;

// UN REFUS DU KERNEL, DIT DANS LA LANGUE DE LA PAGE (chantier 59, P5 — le porteur : « Un code oui ») : chaque refus
// porte un code (writeErrorCode), traduit ici une fois (`kernelErrors.<code>`, puis `common.errorCodes.<code>`), et
// chaque avis qui montre `errorMessage` dit la cause sans que chaque page la traduise. Son texte anglais ne s'affiche
// JAMAIS : sans traduction, `errorMessage` est vide et la page dit son propre échec traduit (`answer.errorMessage ||
// t("…")`) ; le texte brut va à la console, pour qui cherche.
export function explained(code, message) {
    for (const key of [`kernelErrors.${code}`, `common.errorCodes.${code}`]) {
        if (code && i18n.exists(key)) {
            return i18n.t(key);
        }
    }
    if (message) {
        console.warn(`[kernel] ${code || "sans code"} : ${message}`);
    }

    return "";
}

// UNE ROUTE QUE L'HÔTE NE SERT PAS (chantier 56, P8) — le téléphone, dont le kernel n'a pas encore tout ce que sert le
// serveur (le chantier 54 : la commande `download`, `/defaults`, la disponibilité, le correctif d'un jeu, ses
// métadonnées et ses images, les fonds d'une console, la SRAM). Elle répond le 404 JSON du servant de la page,
// `no such route: …` (shared/webpage) ; une commande du canal qu'il ne connaît pas, `unknown message type: …`
// (shared/facade). Reconnue ICI, une fois, pour `kernel` et `kernelCommand`, et dite comme telle : « pas encore sur
// cet appareil » (`kernelErrors.not_served`), au lieu d'un échec brut. Son statut devient 501 : dans une page, un 404
// veut dire « cette chose n'existe pas » (une partie finie, un jeu inconnu) — une route absente n'en dit rien.
const NOT_SERVED = "not_served";
// Une route qu'il sert pour une autre méthode seulement répond 405, sans corps JSON (le routeur de Go) : pas servie non
// plus (le téléphone, `POST /servers` à côté de son `GET`, qui faisait dire « le serveur ne répond pas »).
const notServed = (status, message) => (status === 404 && String(message ?? "").startsWith("no such route"))
    || status === 405
    || (status === 400 && String(message ?? "").startsWith("unknown message type:"));

// UNE LECTURE DU SERVEUR PRINCIPAL RESTÉE SANS RÉPONSE (`#1020`) : il est arrêté, ou le proxy devant lui le dit. Retenue avec
// la page qui la demandait : quand il répond de nouveau, cette page se relit (libs/data.jsx) — seulement elle, et
// seulement s'il lui manque quelque chose : un formulaire en cours de saisie n'est pas remplacé. Jamais une partie : sa
// page a ses propres reprises.
// Le proxy : 502, 503 ou 504, ou toute panne sans notre JSON (la page d'erreur d'un autre).
const NO_ANSWER = [0, 502, 503, 504];
// UNE QUESTION QUI N'ATTEND PAS SANS FIN (les options d'un `fetch`) : un serveur éteint ne refuse pas, il se tait, et le
// navigateur patiente des minutes. Un navigateur d'avant 2022 (un téléviseur) n'a pas `AbortSignal.timeout` : il patiente.
export const within = (ms) => (typeof AbortSignal !== "undefined" && AbortSignal.timeout ? { signal: AbortSignal.timeout(ms) } : {});
let missedOn = null;
const noteRead = (options, status, body = null) => {
    if ((NO_ANSWER.includes(status) || (status >= 500 && !body)) && (options.method || "GET") === "GET" && !window.location.pathname.includes("/play/")) {
        missedOn = window.location.pathname;
    }
};
// takeMissedRead — cette page a-t-elle une lecture restée sans réponse ? La question s'oublie en la posant.
export const takeMissedRead = () => {
    const missed = missedOn === window.location.pathname;
    missedOn = null;

    return missed;
};

// La réponse du kernel, d'une route ou d'une commande du canal : `{ok, status, data, errorMessage, errorCode}`.
function kernelAnswer(status, body) {
    const absent = notServed(status, body?.errorMessage);
    const errorCode = absent ? NOT_SERVED : body?.errorCode || "";

    return {
        ok: status >= 200 && status < 300 && body?.success !== false,
        status: absent ? 501 : status,
        data: body && "data" in body ? body.data : body,
        errorMessage: explained(errorCode, body?.errorMessage),
        errorCode,
    };
}

// Le kernel : `{ok, status, data, errorMessage, errorCode}`. `host` — un serveur fédéré (`{origin, token}`,
// libs/federation.js) : la même route chez lui, sous notre compte de là-bas ; un 401 de sa part
// ne ferme pas la session d'ici.
// LE SERVEUR VISÉ PAR LES RÉGLAGES (chantier 73) : sous `/settings/remote/<serveur>/…`, chaque appel au kernel et au
// service des comptes part chez lui, avec la session de mon compte de là-bas (`{origin, token}`) — posé par la page
// distante (settings/RemoteAdmin.jsx), retiré en la quittant. Un seul endroit le décide, jamais page par page.
let remoteTarget = null;
export const setRemoteTarget = (target) => {
    remoteTarget = target;
};
// La cible du moment, pour qui ouvre son propre canal (`kernelTarget`) : null en local.
export const remoteTargetNow = () => remoteTarget;

// LE JETON D'UNE ADRESSE QU'UNE PAGE LIT ELLE-MÊME (une image, une fiche ; libs/images.js, libs/metadata.js) : celui du
// serveur administré d'ici quand elle le vise (chantier 73), celui de l'accès du serveur visé au client de la
// fédération (libs/client.js), sinon le nôtre.
export function tokenFor(path) {
    if (remoteTarget && String(path).startsWith(remoteTarget.origin)) {
        return remoteTarget.token;
    }

    return CLIENT ? clientTokenFor(path) : readToken();
}

// CHEZ QUI PART L'APPEL — une seule réponse pour toute la page (chantier 85). Deux portées :
//   - LA PAGE (les Réglages, la bibliothèque, ce qui vit plus longtemps qu'une page) : la cible donnée par l'appelant
//     (`{origin, token}`), sinon le serveur administré à distance (chantier 73), sinon le nôtre ;
//   - LA PARTIE (`game`) : la cible donnée, sinon LE SERVEUR OÙ L'ON JOUE — la page de jeu d'une partie chez un serveur
//     fédéré (setStreamBase, server-base.js), avec notre jeton de là-bas —, sinon le nôtre.
// Rend `{origin, token}` d'un autre serveur, ou null pour le nôtre (un chemin relatif, notre jeton). Les clients du
// moteur choisissaient chacun (`api()` de engine/api/*) : quatre copies d'une règle qui devait rester la même.
export function targetOf(given = null, { game = false } = {}) {
    if (given?.origin) {
        return given;
    }
    if (game) {
        const origin = streamHostOrigin();

        return origin ? { origin, token: streamAuthToken() || readToken() || "" } : null;
    }

    return remoteTarget;
}

// Le serveur où l'on joue (`{origin, token}`), ou null quand c'est le nôtre : pour un appel de la page de jeu à une
// fonction que les Réglages appellent aussi (les sauvegardes d'état).
export const playedHost = () => targetOf(null, { game: true });

export const kernel = (path, options = {}, given = null) => kernelAt(targetOf(given), path, options);

// LA MÊME, POUR LA PARTIE : le serveur où l'on joue d'abord.
export const gameKernel = (path, options = {}, given = null) => kernelAt(targetOf(given, { game: true }), path, options);

// LE CLIENT DE LA FÉDÉRATION N'A PAS DE KERNEL (chantier 100, B3) : un appel à « notre » kernel que libs/client.js ne
// remplace pas encore répond « pas encore sur cet appareil » (`not_served`), sans rien envoyer. Un seul filet, ici,
// pour toutes les pages : un écran qui n'a pas sa source de client le dit, au lieu d'interroger la page elle-même.
const NO_KERNEL = { success: false, errorMessage: "no such route: federation client" };

// LA VERSION DU PROTOCOLE DE LA FÉDÉRATION (chantier 107 ; le porteur, 2026-12-24 : pas de rétro compatibilité) : celle
// des kernels (`remote.Protocol`, shared/storage/remote/protocol.go). Un autre serveur l'annonce à chaque réponse, lue
// par kernelAt ; le client de la fédération l'annonce à l'échange d'un code (libs/client.js).
export const FEDERATION_PROTOCOL = 1;
export const FEDERATION_PROTOCOL_HEADER = "X-GameFlex-Federation";
// UN SERVEUR D'UNE AUTRE VERSION : les deux codes qui le disent (remote.Outdated), dans un refus comme dans l'état d'un
// serveur (`state`) — `peerOutdated`, lui à mettre à jour ; `selfOutdated`, ce GameFlex.
export const isOutdated = (code) => code === "peerOutdated" || code === "selfOutdated";

// CE QUI PART QUAND LA PAGE S'EN VA LUI SURVIT (`#1093` : un réglage changé juste avant de fermer l'onglet ou de passer à une autre application, bricks/save-countdown.jsx).
// Un navigateur borne ces envois-là à 64 Kio.
let leaving = false;
window.addEventListener("pagehide", () => {
    leaving = true;
}, { capture: true });
window.addEventListener("pageshow", () => {
    leaving = false;
});
const outliving = (options) => ((leaving || document.hidden) && options.method && (options.body?.length || 0) < 60000 ? { keepalive: true } : {});

async function kernelAt(host, path, options) {
    if (!host && CLIENT) {
        return kernelAnswer(404, NO_KERNEL);
    }
    // Le client de la fédération attend que son client VPN ait choisi la route de ses serveurs (libs/client.js).
    if (CLIENT) {
        await clientRoutes();
    }
    const used = readToken();
    let response;

    try {
        response = await ask(host ? `${host.origin}/api/v1${path}` : `/api/v1${path}`, {
            ...outliving(options),
            ...options,
            headers: host ? { ...(host.token ? { Authorization: `Bearer ${host.token}` } : {}), ...(options.headers || {}) } : headers(options.headers),
        });
    } catch {
        if (!host) {
            noteRead(options, 0);
        }

        return { ok: false, status: 0, data: null, errorCode: "serverUnreachable", errorMessage: explained("serverUnreachable") };
    }

    if (!host) {
        lose(response.status, used);
    }

    let body = null;

    try {
        body = await response.json();
    } catch {
        body = null;
    }
    if (!host) {
        noteRead(options, response.status, body);
    }

    // LA VERSION D'UN AUTRE SERVEUR SE LIT À CHAQUE RÉPONSE DE SA FÉDÉRATION (chantier 107, point 3c), comme au kernel
    // (remote.peerAnswered) : une autre que la nôtre, ou aucune (un GameFlex d'avant le chantier 107), arrête la lecture
    // et dit lequel des deux mettre à jour. Un 5xx sans annonce est le proxy devant son kernel arrêté : une panne.
    const protocol = host ? Number(response.headers.get(FEDERATION_PROTOCOL_HEADER)) || 0 : 0;

    if (host && path.startsWith("/federation/") && protocol !== FEDERATION_PROTOCOL && !(protocol === 0 && response.status >= 500)) {
        const code = protocol > FEDERATION_PROTOCOL ? "selfOutdated" : "peerOutdated";

        return { ok: false, status: 409, data: null, errorCode: code, errorMessage: explained(code) };
    }

    return kernelAnswer(response.status, body);
}

// Le service des comptes : `{ok, status, item, detail, codes}` — `codes` : un refus que la page traduit (le mot de
// passe d'une personne, libs/password.js).
//
// UN 401 FERME LA SESSION, comme au kernel (chantier 55 : un compte réinitialisé ou supprimé revient à la connexion à
// son premier appel) — sauf celui de la connexion elle-même, qui dit « mauvais mot de passe ». Le lien d'un compte
// répond 410, jamais 401 : ouvert par quelqu'un de connecté, il ne le déconnecte pas. `given` : le serveur que vise
// l'appelant (`{origin, token}`, targetOf), sinon le serveur administré à distance, sinon le nôtre.
export async function credential(path, options = {}, given = null) {
    const used = readToken();
    const target = targetOf(given);
    let response;

    // Ni service des comptes au client de la fédération : le même filet que kernelAt — sauf les manettes, gardées sur
    // l'appareil (deviceCredential, libs/client.js).
    if (!target && CLIENT) {
        return deviceCredential(path, options)
            || { ok: false, status: 501, item: null, items: null, pagination: null, detail: explained(NOT_SERVED), codes: [], refusal: NOT_SERVED, retryAfter: 0 };
    }

    try {
        response = await ask(target ? `${target.origin}/api/v1${path}` : `/api/v1${path}`, {
            ...outliving(options),
            ...options,
            headers: target ? { Authorization: `Bearer ${target.token}`, ...(options.headers || {}) } : headers(options.headers),
        });
    } catch {
        if (!target) {
            noteRead(options, 0);
        }

        return { ok: false, status: 0, item: null, detail: explained("serverUnreachable") };
    }

    // Un 401 du serveur visé ne ferme pas la session d'ici.
    // La connexion et son second temps (chantier 80) disent « mauvais mot de passe » ou « mauvais code ».
    if (!path.startsWith("/auth/login") && !target) {
        lose(response.status, used);
    }

    let body = null;

    try {
        body = await response.json();
    } catch {
        body = null;
    }
    if (!target) {
        noteRead(options, response.status, body);
    }

    return {
        ok: response.ok && body?.state !== "failed",
        status: response.status,
        item: body?.item ?? null,
        items: body?.items ?? null,
        pagination: body?.pagination ?? null,
        // Le refus du service des comptes, traduit par son code (chantier 59, P5) ; son anglais ne s'affiche jamais.
        detail: explained(body?.exception?.code || "", typeof body?.exception?.detail === "string" ? body.exception.detail : ""),
        codes: body?.exception?.codes || [],
        // Le code du refus lui-même (`mfa_expired`…), pour une page qui doit réagir à un refus précis.
        refusal: body?.exception?.code || "",
        retryAfter: Number(response.headers.get("Retry-After")) || 0,
    };
}

// LE NOM SOUS LEQUEL L'APPLICATION D'AUTHENTIFICATION RANGE LE CODE (chantier 81) : celui du serveur (sa capacité
// `serverName`, Réglages › Configuration du serveur), pour les appels qui peuvent commencer une double
// authentification.
const issued = (path) => `${path}?issuer=${encodeURIComponent(capabilities().serverName || "")}`;

// LE PREMIER LANCEMENT (chantier 94) : tant qu'aucun admin n'existe, une page locale entre sur root sans mot de passe,
// le temps de le créer (RootSetup.jsx). `firstLaunchState` dit si l'entrée est ouverte ; `firstLaunch` rend la session.
export const firstLaunchState = () => credential("/auth/first");
export const firstLaunch = () => credential("/auth/first", { method: "POST" });

export const login = (username, password) => credential(issued("/auth/login"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
});

// LE SECOND TEMPS DE LA CONNEXION (chantier 80) : le jeton d'étape que la connexion a rendu (`mfa: "code"` ou "enroll")
// et un code de l'application d'authentification, ou un code de secours. Rend la session comme la connexion.
export const loginMfa = (token, code) => credential("/auth/login/mfa", jsonBody("POST", { mfa_token: token, code }));
// SE CONNECTER AVEC LE NOM ET LE CODE, SANS LE MOT DE PASSE (`#914`) : un compte qui a la double authentification ;
// rend la session comme la connexion (ou la question de la réactivation). Un seul refus pour tout.
export const loginCode = (username, code) => credential("/auth/login/code", jsonBody("POST", { username, code }));
// LE DERNIER TEMPS DE LA CONNEXION D'UN COMPTE QUE SON MEMBRE A DÉSACTIVÉ (`#853`) : le jeton d'étape (`reactivate`) ;
// rend la session comme la connexion. Désactiver mon compte : mon mot de passe redemandé ; toutes mes sessions tombent.
export const loginReactivate = (token) => credential("/auth/login/reactivate", jsonBody("POST", { reactivate_token: token }));
export const deactivateMe = (password) => credential("/auth/me/deactivate", jsonBody("POST", { password }));

// MA DOUBLE AUTHENTIFICATION (chantier 80) : son état (`enabled`, `required`, `required_by` : "server" ou "member",
// `recovery_left`), la commencer (le mot de passe, puis le secret et son adresse otpauth), l'activer (un premier code ;
// rend les codes de secours), la désactiver ou refaire les codes de secours (le mot de passe et un code).
export const fetchMfa = () => credential("/auth/mfa");
export const startMfa = (password) => credential(issued("/auth/mfa/setup"), jsonBody("POST", { password }));
export const enableMfa = (code) => credential("/auth/mfa/enable", jsonBody("POST", { code }));
export const disableMfa = (password, code) => credential("/auth/mfa/disable", jsonBody("POST", { password, code }));
export const renewRecoveryCodes = (password, code) => credential("/auth/mfa/recovery", jsonBody("POST", { password, code }));
// L'ADMINISTRATEUR : l'imposer à tout le serveur (un serveur seulement), effacer celle d'un membre.
export const fetchMfaPolicy = () => credential("/auth/mfa/policy");
export const setMfaPolicy = (requiredAll) => credential("/auth/mfa/policy", jsonBody("PUT", { required_all: requiredAll }));
export const resetMemberMfa = (id) => credential(`/users/${id}/mfa/reset`, { method: "POST" });

// `host` : mon compte chez un serveur exploré (`{origin, token}`) ; sa session y dit aussi si sa connexion exige mon code
// PIN de fédération à l'instant (`pin_required`, libs/federation-pin.js).
export const fetchMe = (host = null, options = {}) => credential("/auth/me", options, host);

// LES NOMS AFFICHÉS DE COMPTES, par leur identifiant (`POST /users/resolve`, comme le pool des parties de la webapp) :
// `item` est `{ identifiant: nom }`.
// `host` : un serveur fédéré (`{origin, token}`), dont les comptes ne sont pas les nôtres (libs/display-names.js).
export const resolveUsers = (usernames, host = null) => credential("/users/resolve", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ usernames }) }, host);

// Mon compte : changer mon nom (`display_name`) — la même route que Profile.jsx de la webapp.
export const updateMe = (patch) => credential("/auth/me", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
});

// MON MOT DE PASSE (chantier 55) : la même route ; le serveur coupe les sessions du compte et rend un jeton neuf à cet
// appareil (renewSession) — les autres reviennent à la connexion.
export const changePassword = (current, next) => renewSession(() => updateMe({ current_password: current, new_password: next }));

// SE DÉCONNECTER DES AUTRES APPAREILS (cet appareil reçoit un jeton neuf), OU DE TOUS (chantier 55, la génération des
// sessions) : deux routes, deux intentions.
export const logoutOtherDevices = () => renewSession(() => credential("/auth/logout/others", { method: "POST" }));
export const logoutAllDevices = () => credential("/auth/logout/all", { method: "POST" });

// LE LIEN D'UN COMPTE (chantier 55, la page /join/<code>) : à qui il est, puis le mot de passe choisi — le code dans le
// corps, jamais dans une adresse. Un lien mort répond 410, trop d'essais 429 (`retryAfter`).
export const checkJoin = (code) => credential("/auth/join/check", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) });
export const joinWithLink = (code, password) => credential(issued("/auth/join"), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, password }) });

// LES CONNEXIONS VERS MON COMPTE (chantier 90 : un jeton par connexion, né du code de « Fédérer mon compte ») — la
// liste `[{id, label, use_count, last_used_at, pin_required, pin_blocked_until}]`, sans les jetons ; une connexion et
// qui s'en sert (`connections`), sans son jeton ; la renommer, exiger ou non mon code PIN de fédération avant ses
// parties, la révoquer — sous ma session, jamais celle qu'elle a ouverte ailleurs. Elle n'a pas d'échéance (chantier
// 107) : elle dure jusqu'à sa révocation.
export const listMyConnections = () => credential("/auth/me/tokens");
export const fetchMyConnection = (id) => credential(`/auth/me/tokens/${encodeURIComponent(id)}`);
export const renameMyConnection = (id, label) => credential(`/auth/me/tokens/${encodeURIComponent(id)}`, jsonBody("PATCH", { label }));
export const setMyConnectionPinRequired = (id, required) => credential(`/auth/me/tokens/${encodeURIComponent(id)}`, jsonBody("PATCH", { pin_required: required }));
// « CE SERVEUR PEUT M'ADMINISTRER » (chantier 107 ; le porteur, 2026-12-25) : la connexion laisse-t-elle son serveur ou son
// appareil administrer ce serveur sous mon compte ? Pour un compte administrateur seulement : refusé à un joueur
// (`remoteAdminNotAdmin`), et jamais depuis la session d'une connexion.
export const setMyConnectionRemoteAdmin = (id, allowed) => credential(`/auth/me/tokens/${encodeURIComponent(id)}`, jsonBody("PATCH", { remote_admin: allowed }));
// LA SESSION D'ADMINISTRATION DE CETTE CONNEXION, demandée chez le serveur du compte avec la session qu'elle y ouvre
// (`host`, libs/remote-admin.js) : `item.access_token`, ou un refus — `remote_admin_off`, puis ceux du code PIN, comme au
// lancement (`pinRequired`, `pinRefused`, `pinBlocked` et son `retryAfter`).
export const openRemoteAdminSession = (host, pin = "") => credential("/auth/me/admin-session", jsonBody("POST", { pin }), host);
export const revokeMyConnection = (id) => credential(`/auth/me/tokens/${encodeURIComponent(id)}`, { method: "DELETE" });
// MON CODE PIN DE FÉDÉRATION (chantier 107 ; le porteur, 2026-12-23) : quatre chiffres tirés au hasard la première
// fois, relus (`{pin}`) et changés sous ma session, jamais sous celle d'une connexion — le kiosque ne retire pas ce qui
// le garde.
export const fetchMyPin = () => credential("/auth/me/pin");
export const setMyPin = (pin) => credential("/auth/me/pin", jsonBody("PUT", { pin }));
// MA LISTE FE (chantier 107), vue du service des comptes : `[{server_id, account, created_at, last_used_at}]` — mon
// compte chez chacun, jamais les jetons.
export const listMyFederatedAccounts = () => credential("/auth/me/federated-accounts");

// MES FAVORIS (le porteur, 2026-11-16 ; le service des comptes, favorites.go) : ceux du compte connecté, sur tous ses
// appareils — `items` : `[{id, console_id, reference, server_id, title, created_at}]`. Un jeu d'un serveur fédéré
// (`srv<id>:<référence>`) porte aussi son serveur (`server_id`), le même que sa référence ; reposer un favori rend le
// même ; retirer un favori absent n'est pas une erreur. `host` : le serveur exploré (`{origin, token}`), dont mon
// compte de là-bas garde les siens (chantier 107, libs/favorites.js).
export const listFavorites = (host = null) => credential("/auth/me/favorites", {}, host);
export const addFavorite = ({ consoleId, reference, serverId = null, title = "" }, host = null) => credential("/auth/me/favorites",
    jsonBody("POST", { console_id: consoleId, reference, ...(serverId != null ? { server_id: Number(serverId) } : {}), ...(title ? { title } : {}) }), host);
export const removeFavorite = (consoleId, reference, host = null) => credential(`/auth/me/favorites?${new URLSearchParams({ console_id: consoleId, reference })}`,
    { method: "DELETE" }, host);

// LES DISQUES INTERNES DONT CE COMPTE NE VOIT PAS LES JEUX (chantier 88 ; hidden_disks.go) : seulement les éteints —
// `items` : `[{name}]` ; un disque se montre par défaut. L'éteindre (`PUT`), le rallumer (`DELETE`) : chacun
// s'enregistre à son changement, et suit le compte d'un appareil à l'autre. (Les serveurs ne se cachent plus, chantier
// 107 : chaque compte a sa liste FE, et un serveur dont il ne veut pas s'en retire.)
export const listHiddenDisks = () => credential("/auth/me/hidden-disks");
export const setDiskHidden = (name, hidden) => credential(`/auth/me/hidden-disks/${encodeURIComponent(name)}`, { method: hidden ? "PUT" : "DELETE" });

// LES MEMBRES (admin/api/users.js) : la liste paginée côté serveur (`search` : des groupes de
// filtres en JSON ; `tokenEnabled` : ceux dont le jeton est activé, que le serveur joint à ses
// comptes), créer, modifier, supprimer ; le jeton d'un compte — l'activer pour une durée,
// le prolonger, le désactiver, le régénérer.
export function listUsers({ page = 1, itemsPerPage = 10, search = "", tokenEnabled = false } = {}) {
    const params = new URLSearchParams({ page, items_per_page: itemsPerPage });

    if (search) {
        params.set("search", search);
    }

    if (tokenEnabled) {
        params.set("token_enabled", "1");
    }

    return credential(`/users?${params}`);
}
const jsonBody = (method, body) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
export const createUser = (data) => credential("/users", jsonBody("POST", data));
export const updateUser = (id, patch) => credential(`/users/${id}`, jsonBody("PATCH", patch));
export const deleteUser = (id) => credential(`/users/${id}`, { method: "DELETE" });
// L'HISTORIQUE DES PARTIES ET LES DONNÉES D'UTILISATION (chantier 109, usage.go du service des comptes). La page qui
// joue ouvre sa ligne chez le serveur de la partie (`host`, libs/play-history.js), et la met à jour en passant en
// arrière-plan ou en partant (`keepalive` : la requête survit à la page qui se ferme). `period` : `{from, to}`, deux jours
// AAAA-MM-JJ, le dernier compris ; vides, sans borne.
// Les miennes, au serveur d'ici ou chez un serveur fédéré avec mon compte de là-bas ; celles du serveur et d'un membre,
// et les effacer, pour l'administration.
export const startPlayHistory = (entry, host = null) => credential("/history/start", jsonBody("POST", entry), host);
export const updatePlayHistory = (id, change, host = null) => credential(`/history/${id}`, { ...jsonBody("PATCH", change), keepalive: true }, host);
// UN JOUR EST CELUI DE QUI REGARDE (`#1050`) : le calendrier rend deux jours, et le service, qui compte en UTC, reçoit
// l'instant où le premier commence ici, et celui où finit le dernier.
const midnight = (day, after = 0) => {
    const [year, month, date] = day.split("-").map(Number);

    return new Date(year, month - 1, date + after).toISOString();
};
const periodQuery = ({ from = "", to = "" } = {}) => {
    const query = new URLSearchParams([["from", from && midnight(from)], ["to", to && midnight(to, 1)]].filter(([, bound]) => bound)).toString();

    return query ? `?${query}` : "";
};
export const myUsage = (period, host = null) => credential(`/history/usage${periodQuery(period)}`, {}, host);
export const recentGames = (host = null) => credential("/history/recent", {}, host);
// Mon temps de jeu à chacun de ces moments (`moments`, RFC 3339 : la date de chaque sauvegarde), dans leur ordre.
export const playedAt = (consoleId, reference, moments, host = null) => credential(
    `/history/played?${new URLSearchParams([["console_id", consoleId], ["reference", reference], ...moments.map((moment) => ["until", moment])])}`, {}, host);
export const serverUsage = (period) => credential(`/users/usage${periodQuery(period)}`);
export const memberUsage = (id, period) => credential(`/users/${id}/usage${periodQuery(period)}`);
export const resetServerUsage = () => credential("/users/usage", { method: "DELETE" });
// Ce que ce serveur retient de ses joueurs (`{played, joined, watched, received}`, `#930`), pour l'administration.
export const fetchUsageSettings = () => credential("/users/usage/settings");
export const saveUsageSettings = (change) => credential("/users/usage/settings", jsonBody("PUT", change));
export const resetMemberUsage = (id) => credential(`/users/${id}/usage`, { method: "DELETE" });
// Le lien d'un membre (chantier 55) : un nouveau pour celui qui attend ; la réinitialisation de celui qui a rejoint. La
// réponse est le membre, son lien et — cette fois seulement — son code (`invitation.code`).
export const newMemberLink = (id) => credential(`/users/${id}/invitation`, { method: "POST" });
export const resetMember = (id) => credential(`/users/${id}/reset`, { method: "POST" });

// LA FÉDÉRATION (Federation.jsx, Profil › Fédération) : les serveurs connus ici (`/server-registry`, le service des
// comptes, qui garde leurs jetons), ce que le kernel en sait (`/servers`, son listing) ; les accès délivrés ici
// (`/catalog-tokens`) ; les codes d'appairage (`/token-invitations/pairing`). Le client de la fédération n'a pas de
// jumelage (libs/client.js) : ses comptes fédérés passent par `listServers`.
export const listServerRegistry = () => credential("/server-registry");
// RENOMMER UN SERVEUR (chantier 106) : il prend le nom qu'il se donne, qui se change ensuite.
export const renameServerRegistry = (id, hostname) => credential(`/server-registry/${id}`, jsonBody("PATCH", { hostname }));
// JUMELER CE SERVEUR À UN AUTRE (chantier 107, GameFlex EX) : l'adresse tapée ou choisie, les six chiffres de son mode
// appairage, et notre adresse, celle qu'il joindra (`self`) — le kernel échange le code avec notre moitié du jumelage,
// et range la sienne. Le serveur rangé revient (`data`).
export const twinServer = (link, code, self) => kernel("/exchange/servers", jsonBody("POST", { link: link.trim(), code: code.trim(), self }));
// RETIRER UN JUMELAGE, des deux côtés : l'autre serveur oublie notre moitié, nous la sienne.
export const removeExchangeServer = (id) => kernel(`/exchange/servers/${encodeURIComponent(id)}`, { method: "DELETE" });
// MA LISTE FE EST TOUJOURS LA NÔTRE (chantier 107) : ses routes (`/servers`, `localOnly`) partent chez notre kernel
// même quand les Réglages administrent un autre serveur (setRemoteTarget) — la sienne ne se lit pas d'une session venue
// d'ailleurs.
export const fetchServer = (id) => kernelAt(null, `/servers/${encodeURIComponent(id)}`, {});
// RAJOUTER UN COMPTE FÉDÉRÉ À MA LISTE FE (chantier 107) : l'adresse de son serveur, le nom de ce compte et le code de
// son « Fédérer mon compte ». Une entrée par compte (le porteur, 2026-12-23) : un autre compte du même serveur en est
// une autre. L'entrée ajoutée revient, comme dans `listServers`. Le client de la fédération la garde dans ce navigateur
// (libs/client.js).
export const addServer = ({ link = "", username = "", code = "" }) => (CLIENT ? addClientAccount({ link, username, code }) : kernelAt(null, "/servers", jsonBody("POST", {
    link: link.trim(), username: username.trim(), code: code.trim() })));
// LES JUMELAGES (GameFlex EX, chantier 107) : à l'administrateur, ce que ses pages d'échange listent — le stockage d'un
// pair, ses correctifs, ses paramètres, ses fournisseurs de métadonnées ; et l'un d'eux, vérifié chez lui à l'instant.
// Le client de la fédération n'en a pas.
export const listExchangeServers = () => (CLIENT ? Promise.resolve({ ok: true, status: 200, data: [], errorCode: "", errorMessage: "" }) : kernel("/exchange/servers"));
export const fetchExchangeServer = (id) => kernel(`/exchange/servers/${encodeURIComponent(id)}`);
export const rescanServer = (id) => kernel(`/servers/${encodeURIComponent(id)}/rescan`, { method: "POST" });
// LES ACCÈS DÉLIVRÉS AUX APPAREILS (un téléphone, GameFlex FE), nés d'un code d'appairage ; un jumelage a les siens,
// sur sa page (`issued` de son serveur) — les mêmes réglages.
export const listCatalogTokens = () => credential("/catalog-tokens");
export const renameCatalogToken = (id, label) => credential(`/catalog-tokens/${id}`, jsonBody("PATCH", { label }));
export const updateCatalogTokenScopes = (id, scopes) => credential(`/catalog-tokens/${id}`, jsonBody("PATCH", { scopes }));
// LE RELAIS DE LA FÉDÉRATION (chantier 83) : le porteur de cet accès peut-il nous relayer à ses appareils, et les
// serveurs fédérés qu'on lui relaie.
export const updateCatalogTokenRelayAllowed = (id, allowed) => credential(`/catalog-tokens/${id}`, jsonBody("PATCH", { relay_allowed: allowed }));
export const updateCatalogTokenRelayed = (id, servers) => credential(`/catalog-tokens/${id}`, jsonBody("PATCH", { relayed_servers: servers }));
// Les consoles coupées pour tout le serveur (chantier 66) : couper ou rallumer une console.
export const setConsoleSwitch = (id, enabled) => credential(`/console-switches/${encodeURIComponent(id)}`, jsonBody("PUT", { enabled }));
export const revokeCatalogToken = (id) => credential(`/catalog-tokens/${id}`, { method: "DELETE" });
// LE CODE D'APPAIRAGE (chantier 60) : créer un code (rendu cette fois-là seulement), qui ouvre son mode découverte, ou
// l'annuler, qui le referme. Son état revient par le sujet `pairing` (screens/access/Pairing.jsx).
// LE CODE N'A PAS DE NOM (chantier 106) : l'accès ou la connexion prend celui du serveur qui l'échange.
// « FÉDÉRER MON COMPTE » (chantier 107) : sans durée ; si la connexion qui naîtra exige mon code PIN de fédération avant
// chaque partie, et si son serveur peut m'administrer (le porteur, 2026-12-25 ; un compte administrateur seulement).
export const createPairingCode = ({ kind, scopes = [], pinRequired = true, remoteAdmin = false, relayAllowed = false }) => credential("/token-invitations/pairing/codes",
    jsonBody("POST", kind === "account" ? { kind, pin_required: pinRequired, remote_admin: remoteAdmin } : { kind, scopes, relay_allowed: relayAllowed }));
export const cancelPairingCode = (id) => credential(`/token-invitations/pairing/codes/${id}`, { method: "DELETE" });

// LE QR DU LIEN D'UN COMPTE (`/join/<code>`, chantier 55) : son image, que le kernel dessine.
export async function invitationQR(text, size = 512) {
    try {
        const response = await fetch("/api/v1/qr", { method: "POST", headers: headers({ "Content-Type": "application/json" }), body: JSON.stringify({ text, size }) });

        return response.ok ? await response.blob() : null;
    } catch {
        return null;
    }
}

// Les types de notification de ce compte (`notification_type`, `enabled`) ; tous rendus, activés
// par défaut (Notifications.jsx de la webapp).
// LES PRÉFÉRENCES DU COMPTE, TOUJOURS CHEZ NOUS (chantier 85) : la correspondance des touches d'une manette physique et
// la disposition de la manette à l'écran se lisent là où les Réglages les écrivent — notre serveur, notre jeton — y
// compris dans une partie chez un serveur fédéré. La page de jeu y présentait le jeton de l'ami, sur notre propre
// adresse : un 401, et la manette retombait en silence sur ses réglages par défaut.
const keyMappingQuery = (deviceId, controllerName) => new URLSearchParams({ physical_device_id: deviceId, controller_name: controllerName });
export const fetchKeyMapping = (deviceId, controllerName) => credential(`/key-mapping?${keyMappingQuery(deviceId, controllerName)}`);
export const saveKeyMapping = (deviceId, deviceType, controllerName, mapping) => credential("/key-mapping",
    jsonBody("POST", { physical_device_id: deviceId, physical_device_type: deviceType, controller_name: controllerName, mapping }));
export const deleteKeyMapping = (deviceId, controllerName) => credential(`/key-mapping?${keyMappingQuery(deviceId, controllerName)}`, { method: "DELETE" });
// Les emplacements de disposition d'une manette virtuelle (cinq au plus) ; `is_default` : celui de la partie.
export const listButtonPositioning = (controllerName) => credential(`/key-positioning?${new URLSearchParams({ controller_name: controllerName })}`);
export const saveButtonPositioning = (controllerName, slotIndex, layout, isDefault, opacity) => credential("/key-positioning",
    jsonBody("POST", { controller_name: controllerName, slot_index: slotIndex, layout, is_default: isDefault, opacity }));

// Les membres à inviter dans une partie (le plus récemment connecté d'abord), et l'invitation : par le canal si le
// membre est là, par une notification sinon (le service des comptes choisit).
export const listMembers = () => credential("/users/members");
export const sendInvite = ({ username, platform, consoleId, reference, title, sessionId }) => credential("/invites",
    jsonBody("POST", { to_username: username, platform, console_id: consoleId, reference, title, session_id: sessionId }));

export const listNotificationPreferences = () => credential("/notification-preferences");

// ─── L'administration (Réglages), les mêmes routes que la webapp ─────────────
// storage-admin.js et profile/api.js de la webapp.

// Le listing de cette machine (sa date), et TOUT RESCANNER : jeux, BIOS, cœurs, correctifs, paramètres.
export const fetchListing = () => kernel("/retrogaming/listing");
// CE QU'IL DIT DE LUI SANS COMPTE (À propos › Ce serveur, chantier 107) : son nom, sa version, ses consoles et leurs
// jeux, sa machine — rien de privé (listing.Header.Public, au kernel).
export const fetchPublicListing = () => kernel("/retrogaming/listing/public");
export const rescanListing = () => kernel("/retrogaming/listing/rescan", { method: "POST" });

// Le cache du dossier (#448) : ce que le premier lancement d'un jeu installe, par console.
export const fetchCache = () => kernel("/retrogaming/storage/cache");
export const deleteCacheEntry = (consoleId, name) => kernel(`/retrogaming/storage/cache?consoleId=${encodeURIComponent(consoleId)}&name=${encodeURIComponent(name)}`, { method: "DELETE" });
// Les installations des jeux PC (chantier 99), hors du cache ; un jeu Steam se désinstalle dans Steam même.
export const fetchInstalls = (consoleId) => kernel(`/retrogaming/storage/installs/${encodeURIComponent(consoleId)}`);
// `disk` : l'emplacement d'une installation PC, vide pour ce serveur.
export const deleteInstall = (consoleId, name, disk = "") => kernel(`/retrogaming/storage/installs/${encodeURIComponent(consoleId)}?${new URLSearchParams({ name, ...(disk ? { disk } : {}) })}`,
    { method: "DELETE" });
// Les jeux PC (chantier 99) : leurs sources, installées ou non ; les emplacements où installer, et leur place ; un jeu
// sans installateur, marqué installé à un emplacement ; une installation inachevée dite bonne (le raccourci de son
// installateur dit ce qui lance le jeu).
export const fetchPendingInstalls = () => kernel("/retrogaming/storage/installs/pc/pending");
export const fetchInstallsPlaces = () => kernel("/retrogaming/storage/installs/pc/places");
// Ce que la source d'un jeu peut lancer, les étapes et l'émulateur de son installation (`#1103`) : `{programs, steps, several, core}`. `source` : son disque, vide pour ce serveur.
export const fetchInstallPrograms = (reference, source) => kernel(`/retrogaming/storage/installs/pc/programs?${new URLSearchParams({ reference, ...(source ? { source } : {}) })}`);
export const markPCPortable = (reference, source, disk) => kernel("/retrogaming/storage/installs/pc/portable", jsonBody("POST", { reference, source, disk }));
// Un jeu installé part pour un autre disque : une tâche suivie (`downloadId`).
export const movePCInstall = (name, disk, to) => kernel("/retrogaming/storage/installs/pc/move", jsonBody("POST", { name, disk, to }));
export const confirmPCInstall = (name, disk) => kernel("/retrogaming/storage/installs/pc/confirm", jsonBody("POST", { name, disk }));

// Les sauvegardes, par compte : la place qu'elles prennent, les emporter, les reprendre.
// Les journaux de cette machine (storage/Logs.jsx) : la liste, les 100 dernières lignes d'un
// journal, son fichier (par une adresse, le jeton en paramètre), et sa suppression.
export const fetchLogs = () => kernel("/retrogaming/storage/logs");
export const fetchLogTail = (path) => kernel(`/retrogaming/storage/logs/tail?path=${encodeURIComponent(path)}`);
export const deleteLog = (path) => kernel(`/retrogaming/storage/logs?path=${encodeURIComponent(path)}`, { method: "DELETE" });
export const logFileUrl = (path) => `/api/v1/retrogaming/storage/logs/file?path=${encodeURIComponent(path)}&token=${encodeURIComponent(readToken() || "")}`;
// CE QUI S'ÉCRIT DANS LES JOURNAUX (le porteur, 2026-11-14) : `{kernel, levels, http, sessions}`, lu et changé par un
// administrateur ; le kernel le suit dès sa ligne suivante. Changer n'envoie que ce qui change.
export const fetchLogSettings = () => kernel("/retrogaming/storage/logs/settings");
export const saveLogSettings = (patch) => kernel("/retrogaming/storage/logs/settings", jsonBody("PUT", patch));
// LA CONFIGURATION DU SERVEUR (chantier 81, server_config.go) : ses réglages et, à côté (`fixed`), ce que fixe le
// compose.
export const fetchServerConfig = () => kernel("/retrogaming/storage/server-config");
export const saveServerConfig = (values) => kernel("/retrogaming/storage/server-config", jsonBody("PUT", values));
// La version de ce serveur, et la dernière publiée : `{version, latest, newer}` (libs/server-update.js).
export const fetchServerUpdate = () => kernel("/retrogaming/storage/server-update");
// OÙ POSER UN JEU, UN BIOS : leurs dossiers tels que la machine de ce serveur les voit, `{roms, bios}` ; vides s'ils ne se
// savent pas.
export const fetchLibraryFolders = () => kernel("/retrogaming/storage/folders");

export const fetchUserSaves = (username) => kernel(`/retrogaming/storage/saves?user=${encodeURIComponent(username)}`);
export const deleteUserSaves = (username) => kernel(`/retrogaming/storage/saves?user=${encodeURIComponent(username)}`, { method: "DELETE" });
export const userSavesArchiveUrl = (username) => `/api/v1/retrogaming/storage/saves/archive?user=${encodeURIComponent(username)}&token=${encodeURIComponent(readToken() || "")}`;

// Les comptes des services de métadonnées (chantier 49) : la liste ne rend que les champs remplis,
// jamais leurs valeurs ; un champ vide envoyé garde la valeur enregistrée.
export const listMetadataServices = () => credential("/metadata-services");
export const saveMetadataService = (service, fields) => credential(`/metadata-services/${encodeURIComponent(service)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fields }),
});
export const removeMetadataService = (service) => credential(`/metadata-services/${encodeURIComponent(service)}`, { method: "DELETE" });
// ÉCRIRE LES MÉTADONNÉES SUR LE DISQUE DU JEU (le porteur, 2026-11-14) : `{write_on_game_disk}`, lu par tout compte,
// changé par un administrateur ; le kernel en tire où vivent les métadonnées d'un jeu d'un disque interne.
export const fetchMetadataSettings = () => credential("/metadata-services/settings");
export const saveMetadataSettings = (settings) => credential("/metadata-services/settings", jsonBody("PUT", settings));
// GOOGLE CAST (cast.go du service des comptes) : l'identifiant du récepteur — lu par tout compte, réglé par un
// administrateur. LE COMPTE STEAM DU SERVEUR (chantier 98) : `{account}`, son nom public, vide sans compte connecté
// (steam_api.go).
export const fetchSteamAccount = () => kernel("/steam");
// L'emplacement de Steam (chantier 99) : choisi à sa première configuration, changé ensuite sans rien déplacer.
export const fetchSteamPlace = () => kernel("/steam/place");
export const saveSteamPlace = (disk) => kernel("/steam/place", jsonBody("PUT", { disk }));
// SE DÉCONNECTER DE STEAM (`#831`) : le jeton, la connexion automatique et les comptes connus effacés ; rend le compte
// (vide). Refusé pendant une partie Steam (`steam_running`).
export const signOutOfSteam = () => kernel("/steam/sign-out", jsonBody("POST", {}));
export const fetchCastSettings = () => credential("/cast");
export const saveCastSettings = (applicationId) => credential("/cast", jsonBody("PUT", { application_id: applicationId }));
// LE VPN INTÉGRÉ (chantier 101, vpn.go du service des comptes), à un administrateur : l'état, l'interrupteur et
// l'adresse publique (`{enabled?, endpoint?}`), les appareils — un appareil créé rend son fichier `.conf` une seule
// fois.
export const fetchVPN = () => credential("/vpn");
export const saveVPN = (change) => credential("/vpn", jsonBody("PUT", change));
export const createVPNDevice = (label) => credential("/vpn/devices", jsonBody("POST", { label }));
export const deleteVPNDevice = (id) => credential(`/vpn/devices/${encodeURIComponent(id)}`, { method: "DELETE" });
// LE CLIENT VPN DE CET APPAREIL (chantier 101, V4) : son kernel, GameFlex OS et l'AppImage (account/VpnClient.jsx). Au
// client de la fédération, sa page le tient, avec la coquille de l'application GameFlex FE (libs/client-vpn.js, V5b).
export const fetchDeviceVPN = () => (CLIENT ? readClientVPN() : kernel("/device/vpn"));
export const saveDeviceVPN = (on) => (CLIENT ? setClientVPN(on) : kernel("/device/vpn", jsonBody("PUT", { on })));
// Android : rouvrir sa fenêtre qui autorise le VPN (chantier 101, V5a) ; `noScreen` quand l'application n'est pas à
// l'écran.
export const askDeviceVPNPermission = () => (CLIENT ? askClientVPNPermission() : kernel("/device/vpn/permission", jsonBody("POST", {})));

// Revenir à l'accueil de l'application Android (Settings.jsx de la webapp, returnToAppHome) ; celui de GameFlex FE est une page de plus (setup/client.js).
export async function returnToAppHome(capabilities) {
    if (CLIENT) {
        window.location.href = `${CLIENT_BASE}/setup`;

        return true;
    }
    if (capabilities?.appHomeLink) {
        window.location.href = "gameflex://home";

        return true;
    }

    try {
        const response = await fetch("/api/v1/device/home", { method: "POST" });

        return response.ok;
    } catch {
        return false;
    }
}

// Le registre des consoles : sans jeton, comme dans ConsolesContext.jsx. Celui de chaque serveur rejoint, réunis, au
// client de la fédération.
export async function fetchConsoles() {
    if (CLIENT) {
        return clientConsoles();
    }

    try {
        const response = await ask("/api/v1/consoles");
        const body = await response.json();
        const items = Array.isArray(body) ? body : body?.data;

        return Array.isArray(items) ? items : [];
    } catch {
        return [];
    }
}

// Les jeux d'une console, d'UNE source (Games.jsx) : la bibliothèque, un
// disque interne (`disk`), un serveur fédéré de ma liste (`server`), un serveur
// jumelé (`exchange`, GameFlex EX : ses jeux à copier, à un administrateur), ou
// une ressource externe (`resource`).
// Au client de la fédération : les jeux d'un serveur se lisent chez lui (S3), et il n'y a aucun jeu « ici ».
const NOTHING_HERE = { ok: true, status: 200, data: [], errorMessage: "", errorCode: "" };

export function listRoms(consoleId, { query = "", disk = null, server = null, exchange = null, resource = null } = {}) {
    if (CLIENT) {
        return server != null ? clientGames(consoleId, server, query) : Promise.resolve(NOTHING_HERE);
    }
    const params = new URLSearchParams();

    if (query) {
        params.set("q", query);
    }

    if (disk) {
        params.set("disk", disk);
    }

    if (server != null) {
        params.set("server", String(server));
    }

    if (exchange != null) {
        params.set("exchange", String(exchange));
    }

    // Une ressource externe (`#808`) : ses jeux, à importer (Réglages › Consoles › Jeux ; administrateur).
    if (resource != null) {
        params.set("resource", String(resource));
    }
    const search = params.toString();

    return kernel(`/retrogaming/${encodeURIComponent(consoleId)}/roms${search ? `?${search}` : ""}`);
}

// UN JEU SUR MES SERVEURS (chantier 107, kernel : game_search.go) : le serveur principal et la copie du listing de chacun — sur
// un seul (`server` : 0 pour le serveur principal, l'identifiant d'une entrée de ma liste FE), dans certaines consoles
// (`consoles`, toutes sans elles). Les consoles qui ont des jeux, serveur par serveur : `[{serverId, consoles}]`. Les
// disques internes du serveur principal en sont (`#990`), sauf ceux que le compte a cachés (`hide`, comme
// listConsoleCounts). TOUJOURS CHEZ NOTRE KERNEL, comme ma liste FE : la recherche est celle de mes serveurs, même
// quand les Réglages administrent un autre serveur (setRemoteTarget).
const hiding = (hide) => hide.map((name) => ["hide", name]);
export const searchGames = (query, { server = null, consoles = null, hide = [] } = {}) => (CLIENT ? Promise.resolve(NOTHING_HERE)
    : kernelAt(null, `/retrogaming/search?${new URLSearchParams([["q", query], ...(server === null ? [] : [["server", String(server)]]),
        ...(consoles ? [["consoles", consoles.join(",")]] : []), ...hiding(hide)])}`, {}));
export const listSearchConsoles = (hide = []) => (CLIENT ? Promise.resolve(NOTHING_HERE)
    : kernelAt(null, `/retrogaming/search/consoles${hide.length ? `?${new URLSearchParams(hiding(hide))}` : ""}`, {}));

export const listDisks = () => (CLIENT ? Promise.resolve(NOTHING_HERE) : kernel("/retrogaming/disks"));
export const rescanDisk = (name) => kernel(`/retrogaming/disks/${encodeURIComponent(name)}/rescan`, { method: "POST" });

// LES RESSOURCES EXTERNES (`#808`, kernel : resources_api.go) — Samba, WebDAV, kDrive, FTP, SFTP ; administrateur. Leur
// liste vit aussi sur le sujet `resources` du centre de messages (admin/Extension.jsx), qui la repousse à chaque
// parcours.
const asJSON = (method, body) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
export const listResources = () => kernel("/retrogaming/resources");
// Ce que tout compte voit des ressources (le Catalogue) : leur nom, leur genre, leurs jeux par console.
export const listLentResources = () => kernel("/retrogaming/resources/catalog");
export const addResource = (body) => kernel("/retrogaming/resources", asJSON("POST", body));
export const updateResource = (id, body) => kernel(`/retrogaming/resources/${encodeURIComponent(id)}`, asJSON("PATCH", body));
export const removeResource = (id) => kernel(`/retrogaming/resources/${encodeURIComponent(id)}`, { method: "DELETE" });
export const rescanResource = (id) => kernel(`/retrogaming/resources/${encodeURIComponent(id)}/rescan`, { method: "POST" });

// LE NOMBRE DE JEUX D'ICI PAR CONSOLE (`handleRetroConsoles`) : la bibliothèque et les
// disques internes réunis, une même référence comptée une fois — ce que la bibliothèque
// d'une console montre. Lu dans le listing de ce serveur et le catalogue gardé des disques,
// sans parcours du disque. Une console sans jeu n'y figure pas : 0. `hide` : les disques que le compte a cachés, qui
// ne comptent pas — un jeu qu'ils partagent avec un disque montré compte une fois (le kernel seul le sait).
export const listConsoleCounts = (hide = []) => (CLIENT ? Promise.resolve(NOTHING_HERE)
    : kernel(`/retrogaming/consoles${hide.length ? `?${new URLSearchParams(hide.map((name) => ["hide", name]))}` : ""}`));

// CE QUE LA FICHE D'UN JEU DE LA WEBAPP LIT (GameDetailPanel.jsx) : les cœurs
// de la console (installés ou non), les BIOS présents, et le ticket qui ouvre
// le téléchargement d'un jeu (consommé sans en-tête, par une adresse).
export const listCores = (consoleId) => kernel(`/retrogaming/${encodeURIComponent(consoleId)}/cores`);
// Le défaut d'une console (chantier 53) : l'émulateur en service et le BIOS par défaut — `stored`, ce qui est
// enregistré ; `inUse`, ce qu'une partie lancée sans choix prendrait. L'enregistrer (un administrateur) :
// `{core?, emulatorFile?, bios?}`, un champ absent garde sa valeur, "" l'efface ; la réponse est la même vue.
export const consoleDefaults = (consoleId) => kernel(`/retrogaming/${encodeURIComponent(consoleId)}/defaults`);
export const setConsoleDefaults = (consoleId, patch) => kernel(`/retrogaming/${encodeURIComponent(consoleId)}/defaults`, {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch),
});
export const listBios = (consoleId) => kernel(`/retrogaming/${encodeURIComponent(consoleId)}/bios`);
export const downloadTicket = (consoleId, reference) => kernel(`/retrogaming/${encodeURIComponent(consoleId)}/roms/${encodeURIComponent(reference)}/ticket`, { method: "POST" });
export const ticketDownloadUrl = (ticket) => `/api/v1/retrogaming/downloads/${encodeURIComponent(ticket)}`;
// L'ARCHIVE DES MÉTADONNÉES D'UN JEU (le Catalogue ; metadata_archive.go) : son dossier `metadata/<console>/<gameid>/`
// en .zip, par le même mécanisme — le ticket (404 `no_metadata` pour un jeu qui n'en a pas encore ; celle d'un jeu
// fédéré se lit chez son serveur), puis l'adresse que le navigateur suit.
export const metadataArchiveTicket = (consoleId, reference) => kernel(`/retrogaming/${encodeURIComponent(consoleId)}/roms/${encodeURIComponent(reference)}/metadata/ticket`, { method: "POST" });
export const metadataArchiveUrl = (ticket) => `/api/v1/retrogaming/downloads/metadata/${encodeURIComponent(ticket)}`;

// LES SAUVEGARDES DE CE COMPTE (en lecture) : les états du rétro (tous les jeux,
// comme « Mes sauvegardes »), la SRAM d'un jeu (game_saves.go), et les jeux des
// consoles récentes qui ont une sauvegarde (par identifiant de jeu).
// UNE CONSOLE : les fonds de sa bande, en huit emplacements (chantier 53, P9 ; le porteur, 2026-11-14, remarque e) —
// `{slots: [{slot, name}], extra: [noms]}` : `name` vide, un emplacement libre ; `extra`, les images du dossier en
// trop, que la bande ne montre pas et que rien n'efface.
const backgroundsPath = (consoleId) => `/retrogaming/consoles/${encodeURIComponent(consoleId)}/backgrounds`;
export const listConsoleBackgrounds = (consoleId) => (CLIENT ? clientConsoleBackgrounds(consoleId) : kernel(backgroundsPath(consoleId)));
// Un administrateur : les images que les fournisseurs proposent pour un titre (`{query, kind, items, sources}`) ;
// l'une d'elles, choisie (`{source, url}`), dans un emplacement de 1 à 8 — le serveur la récupère chez l'hôte d'images
// de sa source, et seulement là ; les images par défaut redemandées (à la visite suivante, dans les emplacements
// libres). Un emplacement ne se vide pas : une image se remplace (le porteur, 2026-11-14).
export const searchConsoleBackgrounds = (consoleId, query) => kernel(`${backgroundsPath(consoleId)}/search?${new URLSearchParams({ q: query })}`);
export const setConsoleBackground = (consoleId, slot, { source, url }) => kernel(`${backgroundsPath(consoleId)}/slots/${slot}`, jsonBody("PUT", { source, url }));
export const resetConsoleBackgrounds = (consoleId) => kernel(`${backgroundsPath(consoleId)}/reset`, { method: "POST" });
// UN emplacement qui reprend son image par défaut (l'image de fond d'une console Remote Play, chantier 53, P12).
export const resetConsoleBackgroundSlot = (consoleId, slot) => kernel(`${backgroundsPath(consoleId)}/slots/${slot}/reset`, { method: "POST" });
export const listUserStates = (source = "", host = null) => kernel(`/retrogaming/savestate/user${source ? `?source=${encodeURIComponent(source)}` : ""}`, {}, host);
export const listStreamexSaves = (source = "", host = null) => kernel(`/saves/streamex${source ? `?source=${encodeURIComponent(source)}` : ""}`, {}, host);
export const stateThumbnailPath = (consoleId, reference, slot,
    source = "") => `/api/v1/retrogaming/savestate/screenshot?${new URLSearchParams({ consoleId, reference, slot, ...(source ? { source } : {}) })}`;

// MES SAUVEGARDES PAR SOURCE (chantier 38, SavedStates.jsx de la webapp) : le principal, que les
// parties jouent ; des copies (`local` : les backups ; une par serveur fédéré) ; et celles d'un
// serveur fédéré, sous notre compte de là-bas (`host`). Rien de ce qui voyage n'écrase une
// sauvegarde : un envoi arrive dans une copie d'en face, un téléchargement dans une copie d'ici.
const withSource = (params, source) => new URLSearchParams({ ...params, ...(source ? { source } : {}) });
const postJson = (body) => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

export const listSaveSources = () => kernel("/saves/sources");
export const listSaveSlots = (consoleId, reference, source = "", host = null) => kernel(`/retrogaming/savestate/slots?${withSource({ consoleId, reference }, source)}`, {}, host);
export const deleteSaveSlot = (consoleId, reference, slot, source = "",
    host = null) => kernel(`/retrogaming/savestate?${withSource({ consoleId, reference, slot }, source)}`, { method: "DELETE" }, host);
export const deleteGameSaves = (consoleId, reference, source = "") => kernel(`/retrogaming/savestate/game?${withSource({ consoleId, reference }, source)}`, { method: "DELETE" });
// Un backup emporte sa note (`note`, facultative : pourquoi on le fait), posée à côté de chaque sauvegarde copiée.
export const backupStates = (items, note = "") => kernel("/saves/states/backup", postJson({ items, note }));
export const restoreStates = (source, items) => kernel("/saves/states/restore", postJson({ source, items }));
export const backupStreamexSaves = (console, ids, note = "") => kernel("/saves/streamex/backup", postJson({ console, ids, note }));
export const restoreStreamexSaves = (source, console, ids) => kernel("/saves/streamex/restore", postJson({ source, console, ids }));
export const deleteStreamexSave = (console, id, source) => kernel(`/saves/streamex/game?${withSource({ console, id }, source)}`, { method: "DELETE" });
// LES NOTES DES BACKUPS (saves/notes.go) : toutes celles du compte (`{notes: [{kind, console, reference, slot | id,
// note, date, account}]}`) ; une, écrite, corrigée ou vidée (`note` vide) — `item` : `{kind: "states", console,
// reference, slot}` ou `{kind: "streamex", console, id}` ; la réponse rend `{item}`, nul quand il n'y en a plus.
export const listSaveNotes = () => kernel("/saves/notes");
export const writeSaveNote = (item, note) => kernel("/saves/notes", jsonBody("PUT", { ...item, note }));

// Les octets d'une sauvegarde (un état, sa vignette, l'archive d'un jeu récent), ici ou chez `host`.
// `onProgress(reçus, total)` : la lecture par morceaux, pour une ligne de téléchargement (DownloadRow) ; `signal` : son
// annulation (AbortController) — `aborted` le dit.
export async function fetchBytes(path, host = null, { onProgress = null, signal = undefined } = {}) {
    const token = host ? host.token : readToken();

    try {
        const response = await fetch(host ? `${host.origin}/api/v1${path}` : `/api/v1${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, signal });

        if (!response.ok) {
            return { ok: false, status: response.status };
        }
        if (!onProgress || !response.body) {
            return { ok: true, blob: await response.blob() };
        }
        const total = Number(response.headers.get("Content-Length")) || 0;
        const reader = response.body.getReader();
        const chunks = [];
        let received = 0;

        for (;;) {
            const { done, value } = await reader.read();
            if (done) {
                break;
            }
            chunks.push(value);
            received += value.length;
            onProgress(received, total);
        }

        return { ok: true, blob: new Blob(chunks, { type: response.headers.get("Content-Type") || "" }) };
    } catch {
        return { ok: false, status: 0, aborted: Boolean(signal?.aborted) };
    }
}

// Un état, ou sa vignette (`screenshot`), ici ou chez `host` ; puis la sauvegarde d'un jeu d'une console récente.
export const fetchStateFile = (consoleId, reference, slot, source, host, screenshot = false,
    options = {}) => fetchBytes(`/retrogaming/savestate/${screenshot ? "screenshot" : "file"}?${withSource({ consoleId, reference, slot }, source)}`, host, options);
export const fetchStreamexSave = (console, id, source, host, options = {}) => fetchBytes(`/saves/streamex/game?${withSource({ console, id }, source)}`, host, options);

// ÉCRIRE dans une COPIE (`source` : le nom que la fédération donne à celui qui envoie). Le corps
// est les octets ; `timestamp` garde la date de l'original, `title` le titre du jeu, `copy` la copie jouée d'une archive (`#1057`).
export function uploadStateFile(consoleId, reference, slot, blob, { host = null, source, timestamp = null, title = "", copy = "", screenshot = false }) {
    const params = new URLSearchParams({ consoleId, reference, slot, source });
    const millis = timestamp == null ? NaN : new Date(timestamp).getTime();

    if (millis > 0) {
        params.set("timestamp", String(millis));
    }

    if (title) {
        params.set("title", title);
    }

    if (copy) {
        params.set("copy", copy);
    }

    if (screenshot) {
        params.set("screenshot", "1");
    }

    return kernel(`/retrogaming/savestate/file?${params}`, { method: "POST", body: blob }, host);
}

// `game` : ce que la liste d'où vient la sauvegarde dit de son jeu (`title`, `reference`, `path`, `copy`) — la copie le garde,
// et la sauvegarde garde son nom chez un serveur qui n'a pas le jeu (chantier 76, titles.json).
export function uploadStreamexSave(console, id, blob, source, host = null, game = {}) {
    const params = withSource({ console, id }, source);

    for (const [key, value] of [["title", game.title], ["gameId", game.reference], ["path", game.path], ["copy", game.copy]]) {
        if (value) {
            params.set(key, value);
        }
    }

    return kernel(`/saves/streamex/game?${params}`, { method: "POST", body: blob }, host);
}
export const listEmulatorParams = () => kernel("/retrogaming/storage/params");

// LE STOCKAGE (storage-admin.js) : les émulateurs (cœurs), les BIOS, les paramètres, ici ou chez une
// source — un disque interne (`disk:<nom>`), un serveur fédéré (`peer:<id>`) —, et retirer d'ici. Un émulateur, un
// BIOS, un correctif ou un jeu se TÉLÉCHARGE par la commande `download` du canal du kernel, qui dit sa progression
// (`runDownload`, libs/downloads.js). Les paramètres d'une source ne s'importent plus (chantier 53) : ce qu'elle prête
// est un préréglage du formulaire d'ici (`fetchRequired("params", source, { console, emulator })`, chaque prêt avec
// ses valeurs), qui n'écrit qu'à « Enregistrer ».
const STORAGE = "/retrogaming/storage";
const parseSource = (descriptor) => {
    const [kind, id] = String(descriptor || "local").split(":");

    return { kind, id: id || null };
};
const sourceBase = (descriptor) => {
    const { kind, id } = parseSource(descriptor);

    return kind === "peer" ? `/servers/${encodeURIComponent(id)}/storage` : kind === "disk" ? `/retrogaming/disks/${encodeURIComponent(id)}/storage` : STORAGE;
};
export const fetchRequired = (section, descriptor = "local", query = null) => kernel(`${sourceBase(descriptor)}/${section}${query ? `?${new URLSearchParams(query)}` : ""}`);
export const deleteInstalled = (section, consoleId, name) => kernel(`${STORAGE}/${section}?${new URLSearchParams({ consoleId, [section === "cores" ? "core" : "name"]: name })}`, { method: "DELETE" });
// EFFACER CE QUI EST DESCENDU d'un jeu dont la copie s'est arrêtée en route (issue #185) ; `source` : le jumeau ou la ressource (`{kind, id}`),
// `reference` : celle de la commande qui le copie.
export const discardCopy = (source, consoleId, reference) => kernel(
    `${source.kind === "resource" ? "/retrogaming/resources" : "/servers"}/${encodeURIComponent(source.id)}/storage/roms?${new URLSearchParams({ consoleId, reference })}`,
    { method: "DELETE" });
// LES ÉMULATEURS RÉTRO D'ICI, FACE À LEUR SOURCE OFFICIELLE (`#1069`) : `{cores: [{consoleId, core, latest, previous}], sourceReached}`, ceux d'une
// console ou tous. `latest`, la date d'une version plus récente ; `previous`, celle de la version d'avant, gardée à côté ; vides, il n'y en a pas.
// restoreCore y revient. Les mettre à jour est un téléchargement (updateEmulators, libs/downloads.js).
export const listCoreUpdates = (consoleId = "") => kernel(`${STORAGE}/cores/updates?${new URLSearchParams({ consoleId })}`);
export const restoreCore = (consoleId, core) => kernel(`${STORAGE}/cores/previous`, jsonBody("POST", { consoleId, core }));
// QUI L'A, DEMANDÉ À CHAQUE SOURCE (chantier 53, P5) : la source officielle (un cœur chez le buildbot, un émulateur
// de console récente chez son éditeur), puis chaque serveur fédéré — `{sources: [{source, serverId, name,
// available, reason}]}`, avec la raison de celle qui ne l'a pas.
export const fetchAvailability = (consoleId, section, name) => kernel(`${STORAGE}/availability?${new URLSearchParams({ console: consoleId, section, name })}`);
// LA SOURCE D'UN JEU, SUR CHAQUE APPEL QUI LE VISE (ses images, sa fiche, ses corrections) : un jeu d'un
// disque interne porte `disk=<nom>` — ses métadonnées vivent sur ce disque (cedfcf79), et sans lui le
// kernel prend la copie de la bibliothèque quand le jeu est aux deux endroits ; un jeu d'un serveur
// fédéré porte `server=<id>` — comme la liste des jeux et « Jouer » —, et celui d'un serveur jumelé,
// `exchange=<id>` (les Réglages avancés : ses jeux à copier). `romSource(rom)` la tire d'un jeu
// listé, `gameQuery(source)` l'écrit dans une adresse ; aucun appel ne s'en passe.
export const romSource = (rom) => (rom?.peer != null ? { server: String(rom.peer) } : rom?.disk ? { disk: rom.disk } : {});
export const gameQuery = (source = {}) => {
    const params = new URLSearchParams();

    if (source.server != null && source.server !== "") {
        params.set("server", String(source.server));
    } else if (source.exchange != null && source.exchange !== "") {
        params.set("exchange", String(source.exchange));
    } else if (source.disk) {
        params.set("disk", source.disk);
    }

    return params;
};
// Une adresse et sa source : `?…` ou `&…` selon qu'elle en a déjà.
const withGameSource = (path, source) => {
    const query = gameQuery(source).toString();

    return query ? `${path}${path.includes("?") ? "&" : "?"}${query}` : path;
};

// LA FICHE D'UN JEU, CORRIGÉE (un administrateur) : le texte à la main (un champ absent ne change pas ;
// null, "" ou [] l'efface), une image à la main par sorte, les candidats d'un service, un jeu désigné
// (ou la recherche refaite), une source oubliée. Un serveur fédéré est un service de plus (`server:<id>`, chantier
// 57) : ses candidats, et le jeu désigné chez lui, dont la fiche se copie ici.
const gameMeta = (consoleId, reference) => `/retrogaming/${encodeURIComponent(consoleId)}/roms/${encodeURIComponent(reference)}/metadata`;
// `game` — la source du jeu (romSource) ; `service` — le service des métadonnées (igdb, steamgriddb…).
// Au client de la fédération, celle d'un jeu fédéré se lit chez son serveur (`/federation/metadata/{console}/{ref}`).
export const gameMetadataPath = (consoleId, reference, game, suffix = "") => (CLIENT && game?.server != null
    ? clientAddress(game.server, `/metadata/${encodeURIComponent(consoleId)}/${encodeURIComponent(reference)}${suffix}`)
    : withGameSource(`/api/v1${gameMeta(consoleId, reference)}${suffix}`, game));
const gameMetaCall = (consoleId, reference, game, suffix = "") => withGameSource(`${gameMeta(consoleId, reference)}${suffix}`, game);
export const saveManualMetadata = (consoleId, reference, game,
    patch) => kernel(gameMetaCall(consoleId, reference, game, "/manual"), { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
// UNE IMAGE SE CHOISIT (chantier 53, P9 ; le porteur, 2026-11-14, remarque d) : les images d'une sorte que proposent
// les fournisseurs, puis mes serveurs fédérés (chantier 57 ; `query` vide : le titre du jeu ; `{query, kind, items,
// sources}`), puis l'une d'elles — `{source, url}`, que le serveur récupère chez l'hôte d'images de sa source ; celle
// d'un serveur fédéré, `{source: "server", server, reference}`, qu'il récupère chez lui, jamais par une adresse. Une
// image seule ne se supprime pas, elle se remplace ; « Réinitialiser la fiche » (`dropMetadataSource(…, "manual")`)
// remet tout, textes et images.
export const searchGameImages = (consoleId, reference, game, kind,
    query = "") => kernel(gameMetaCall(consoleId, reference, game, `/images/search?${new URLSearchParams({ kind, ...(query ? { q: query } : {}) })}`));
export const putManualImage = (consoleId, reference, game, kind,
    { source, url, server, reference: lent }) => kernel(gameMetaCall(consoleId, reference, game, `/manual/images/${encodeURIComponent(kind)}`),
    jsonBody("PUT", source === "server" ? { source, server, reference: lent } : { source, url }));
export const metadataCandidates = (consoleId, reference, game, service,
    query = "") => kernel(gameMetaCall(consoleId, reference, game, `/candidates?${new URLSearchParams({ source: service, ...(query ? { q: query } : {}) })}`));
export const fetchMetadataSource = (consoleId, reference, game, service, externalId = "") => kernel(gameMetaCall(consoleId, reference, game, "/fetch"),
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(externalId ? { source: service, externalId } : { source: service }) });
export const dropMetadataSource = (consoleId, reference, game, service) => kernel(gameMetaCall(consoleId, reference, game, `?source=${encodeURIComponent(service)}`), { method: "DELETE" });
// LA FICHE D'UN JEU FÉDÉRÉ, COPIÉE DANS MES MÉTADONNÉES SANS LE JEU (le porteur, 2026-11-16, 2.4.1 ;
// federation_metadata.go, handleFederatedSheetCopy) : `{gameId, source}` ; 409 `already_here` pour un jeu déjà ici.
export const copyFederatedSheet = (consoleId, reference, game) => kernel(gameMetaCall(consoleId, reference, game, "/copy"), { method: "POST" });
// LES MÉTADONNÉES SANS JEU d'une console (chantier 53, metadata_orphans.go) : `{orphans: [{gameId, disk, title,
// cover}]}` — les dossiers qu'aucun jeu accessible ne porte —, la jaquette que l'un garde, et le retirer (`disk` : le
// disque qui le porte, vide pour le dossier du serveur ; le kernel revérifie qu'il est toujours orphelin).
const orphanCall = (consoleId, gameId = null, disk = "",
    suffix = "") => `/retrogaming/${encodeURIComponent(consoleId)}/metadata/orphans${gameId ? `/${encodeURIComponent(gameId)}${suffix}` : ""}${disk ? `?disk=${encodeURIComponent(disk)}` : ""}`;
export const listMetadataOrphans = (consoleId) => kernel(orphanCall(consoleId));
export const deleteMetadataOrphan = (consoleId, gameId, disk) => kernel(orphanCall(consoleId, gameId, disk), { method: "DELETE" });
export const metadataOrphanCoverPath = (consoleId, gameId, disk) => `/api/v1${orphanCall(consoleId, gameId, disk, "/cover")}`;
// L'adresse d'une image d'un jeu (libs/images.js), avec sa source.
// Au client de la fédération, celle d'un jeu fédéré se lit chez son serveur, comme sa fiche.
export const gameImagePath = (consoleId, reference, kind, width, game) => (CLIENT && game?.server != null
    ? clientAddress(game.server, `/metadata/${encodeURIComponent(consoleId)}/${encodeURIComponent(reference)}/images/${kind}?w=${width}`)
    : withGameSource(`/api/v1/retrogaming/${encodeURIComponent(consoleId)}/roms/${encodeURIComponent(reference)}/images/${kind}?w=${width}`, game));

// LE STATUT D'UN JEU D'ICI (chantier 30 ; un administrateur ; les routes de la webapp, api/retrogaming.js) : `{view,
// console, reports, emulators}` — sa vue (le statut de chaque émulateur de la console, celle de la liste des jeux), ses
// signalements, et les émulateurs de la console, installés ou non, avec leur version. Un signalement : `{status,
// emulators, note}`, `emulators` vide pour tous ; il répond la même chose. Le statut vit dans le dossier du serveur,
// sous l'identifiant du jeu : aucune source à passer.
const statusPath = (consoleId, reference) => `/retrogaming/${encodeURIComponent(consoleId)}/roms/${encodeURIComponent(reference)}/status`;
export const fetchGameStatus = (consoleId, reference) => kernel(statusPath(consoleId, reference));
export const reportGameStatus = (consoleId, reference, { status, emulators = [], note = "" }) => kernel(statusPath(consoleId, reference), postJson({ status, emulators, note }));
// Retirer un signalement de l'historique, par son instant (chantier 68) : la réponse est le statut recalculé.
export const removeGameStatus = (consoleId, reference, at) => kernel(`${statusPath(consoleId, reference)}?at=${encodeURIComponent(at)}`, { method: "DELETE" });
// LE STATUT DE TOUTE UNE CONSOLE (chantier 30 ; chantier 56, A2) : `{status, by, at, default}` — celui que prend chaque
// jeu sans statut à lui, y compris un jeu ajouté plus tard ; `status` vide quand l'administrateur n'en a pas posé (le
// défaut de la console, `default`, vaut alors).
export const fetchConsoleStatus = (consoleId) => kernel(`/retrogaming/${encodeURIComponent(consoleId)}/status`);
export const setConsoleStatus = (consoleId, status) => kernel(`/retrogaming/${encodeURIComponent(consoleId)}/status`, postJson({ status }));

// Un jeu de la bibliothèque (ou d'un disque interne) retiré.
export const deleteRom = (consoleId, reference,
    disk = null) => kernel(`/retrogaming/${encodeURIComponent(consoleId)}/roms/${encodeURIComponent(reference)}${disk ? `?disk=${encodeURIComponent(disk)}` : ""}`, { method: "DELETE" });
// LE CORRECTIF D'UN JEU (chantier 53, P6 ; un administrateur) : `{gameId, folder, installed, sources}` — son
// identifiant, son dossier `patches/<console>/<id>/`, celui installé ici (ou null), et chaque source qui l'a (un disque
// interne, un serveur fédéré), avec la raison de celle qui ne répond pas. `game` : la source du jeu (romSource).
export const gamePatch = (consoleId, reference, game) => kernel(withGameSource(`/retrogaming/${encodeURIComponent(consoleId)}/roms/${encodeURIComponent(reference)}/patch`, game));
// LE PRÉRÉGLAGE D'UN JEU (chantier 95), que sa fiche montre avant « Jouer » : `{emulator, game, patched, name,
// description, params, mods}` — les champs que ce jeu peut changer pour un lancement de ce cœur (la résolution de la
// console…), à la valeur qu'il lancerait, et les modifications du correctif de code de sa fiche. Un jeu d'ici ; 404
// `no_preset` quand GameFlex ne règle pas son émulateur. `game` : la source du jeu (romSource).
export const gamePreset = (consoleId, reference, core, game) => kernel(withGameSource(
    `/retrogaming/${encodeURIComponent(consoleId)}/roms/${encodeURIComponent(reference)}/preset${core ? `?core=${encodeURIComponent(core)}` : ""}`, game));
// LES CODES DE TRICHE D'UN JEU (chantier 102) : `{supported, downloaded, libretro, count, files}` — son émulateur
// applique des codes, `libretro.txt` est là, ses codes et ceux de tous les fichiers de son dossier. Les télécharger, ou
// les retélécharger, depuis libretro-database rend l'état d'après ; 404 `no_cheats` quand la base n'a pas de codes pour
// cette version. `game` : la source du jeu (romSource) ; `host` : le serveur de la partie (playedHost). `serverId` :
// télécharger depuis un de mes serveurs fédérés, toute sa liste du jeu, rangée dans `server-<id>.txt` (le porteur,
// 2026-12-09) ; 404 `peer_no_cheats` quand il n'en a pas pour ce jeu.
const cheatsPath = (consoleId, reference, core, game) => withGameSource(
    `/retrogaming/${encodeURIComponent(consoleId)}/roms/${encodeURIComponent(reference)}/cheats${core ? `?core=${encodeURIComponent(core)}` : ""}`, game || {});
export const gameCheats = (consoleId, reference, core = "", game = null, host = null) => kernel(cheatsPath(consoleId, reference, core, game), {}, host);
export const downloadGameCheats = (consoleId, reference, core = "", game = null, host = null, serverId = null) => {
    const path = cheatsPath(consoleId, reference, core, game);
    const [route, query] = path.split("?");
    // La langue choisit la copie d'une archive qui en tient plusieurs, comme au lancement (`#1057`).
    const params = [query, `language=${i18n.language}`, serverId !== null ? `source=${encodeURIComponent(`server:${serverId}`)}` : ""].filter(Boolean).join("&");

    return kernel(`${route}/download?${params}`, { method: "POST" }, host);
};
// SES CODES EUX-MÊMES, HORS D'UNE PARTIE (`#902`, la page d'un jeu des Réglages) : la liste pour ce compte (`[{code,
// description, origin, mine, enabled}]`), un code ajouté à son fichier, éteint (409 `cheat_exists`, 400 `bad_cheat`),
// un code retiré par son seul auteur (404 `not_your_cheat`). L'ajout et le retrait rendent la liste relue. L'activation
// se fait dans la partie. `game` : la source du jeu (gameSourceOf).
const cheatCodesPath = (consoleId, reference, game, query = {}) => {
    const path = cheatsPath(consoleId, reference, "", game);
    const [route, given] = path.split("?");
    const params = new URLSearchParams(given || "");
    Object.entries(query).forEach(([key, value]) => value && params.set(key, value));
    const search = params.toString();

    return `${route}/codes${search ? `?${search}` : ""}`;
};
export const gameCheatCodes = (consoleId, reference, game = null) => kernel(cheatCodesPath(consoleId, reference, game));
export const addGameCheat = (consoleId, reference, game, { code, description }) => kernel(cheatCodesPath(consoleId, reference, game), {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, description }),
});
export const removeGameCheat = (consoleId, reference, game, code) => kernel(cheatCodesPath(consoleId, reference, game, { code }), { method: "DELETE" });
const emulatorPath = (consoleId, emulator) => `${STORAGE}/params/${encodeURIComponent(consoleId)}/${encodeURIComponent(emulator)}`;
export const writeEmulatorParams = (consoleId, emulator, { enabled, values, preset = "", engines }) => kernel(emulatorPath(consoleId, emulator), {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled, values, preset, ...(engines ? { engines } : {}) }),
});
export const deleteEmulatorPreset = (consoleId, emulator, presetId) => kernel(`${emulatorPath(consoleId, emulator)}/presets/${encodeURIComponent(presetId)}`, { method: "DELETE" });
// MA LISTE FE : ses entrées, une par compte fédéré (chantier 107 ; le porteur, 2026-12-23) — lues chacune chez son
// serveur au client de la fédération (libs/client.js). LE NOM D'UNE ENTRÉE DIT SON COMPTE, ÉCRIT ICI UNE FOIS
// (« gameflex-dev : Gino », labelled ; plus de tiret long depuis le 2026-12-24) : deux comptes du même serveur sont deux lignes partout où la liste se montre — le choix du
// serveur, la recherche, le menu, les fiches. SON NOM AFFICHÉ, JAMAIS SON IDENTIFIANT (le porteur, 2026-12-23 : « c'est
// le display name qu'il faut afficher, pas le username ») : `accountName`, celui que sa dernière connexion a dit ;
// l'identifiant seulement pour un compte qui n'en a pas. Le nom que le serveur se donne reste dans `serverHostname`.
export const entryNamed = (entry) => (entry?.account ? { ...entry, serverHostname: entry.hostname || "",
    hostname: labelled(entry.hostname || entry.link, entry.accountName || entry.account) } : entry);
export const listServers = () => (CLIENT ? readClientServers() : kernelAt(null, "/servers", {}))
    .then((answer) => (answer.ok && Array.isArray(answer.data) ? { ...answer, data: answer.data.map(entryNamed) } : answer));

// LE SIGNALEMENT D'UN LANCEMENT MANQUÉ (#191) : une ligne dans `logs/reports.log` du serveur où il a manqué. Le nom de
// l'utilisateur ne part pas : le serveur le prend du jeton.
export const reportLaunchFailure = ({ context, steps, detail = null }) => gameKernel("/retrogaming/storage/logs/report", postJson({ context, steps, detail }));

// UNE PARTIE, SANS COMPTE (la page publique d'une partie, `#747`), ici ou chez `host` (`{origin, token: ""}`).
export const getPublicSession = (sessionId, host = null) => gameKernel(`/sessions/${encodeURIComponent(sessionId)}`, {}, host);

// UN TÉLÉCHARGEMENT CONFIÉ AU NAVIGATEUR DU TÉLÉPHONE (chantier 14 ; « c'est l'utilisateur qui décide dans son
// navigateur ») : la WebView ne télécharge pas, le kernel du téléphone demande donc à l'application de l'ouvrir dans
// Chrome. L'adresse part ABSOLUE : le kernel du téléphone n'ouvre que ses
// propres liens (handleBrowse). Faux quand l'hôte ne le sait pas ou le refuse : la page télécharge alors elle-même.
export async function handToBrowser(url) {
    if (!capabilities().nativeBrowse) {
        return false;
    }
    const answer = await kernelAt(null, "/device/browse", jsonBody("POST", { url: new URL(url, window.location.href).href }));

    return answer.ok;
}
export const listDevices = () => kernel("/playstation/my-devices");
// Les consoles de mes serveurs fédérés : les nôtres, comme ma liste FE.
export const listFederatedDevices = () => kernelAt(null, "/servers/remoteplay/devices", {});
// L'ÉTAT DES CONSOLES D'UN SERVEUR FÉDÉRÉ, POUSSÉ (`#750`) : le sujet `servers/<id>/devices` de notre kernel, qui
// relaie celles que le serveur pousse, sous SES identifiants ; une liste vide quand il est perdu. Un refus (un serveur
// absent du registre) ferme l'abonnement. Allumer une console Remote Play (un paquet de réveil) : ici, ou chez un
// serveur fédéré (`host`), sous l'identifiant que CET hôte lui connaît. Chercher les consoles PlayStation du réseau
// local (le serveur les découvre) ; enregistrer l'une d'elles (son code d'appairage) ; la retirer.
export const discoverDevices = (timeoutMs) => kernel(`/playstation/discover${timeoutMs ? `?timeoutMs=${timeoutMs}` : ""}`);
export const registerDevice = ({ name, ip, identifier, pin, hostType = "PS5" }) => kernel("/playstation/bind",
    jsonBody("POST", { deviceName: name, hostIp: ip, accountId: identifier, pin, hostType }));
export const deleteDevice = (deviceId) => kernel(`/playstation/devices/${encodeURIComponent(deviceId)}`, { method: "DELETE" });
export const wakeDevice = (deviceId, host = null) => kernel(`/playstation/wake/${encodeURIComponent(deviceId)}`, { method: "POST" }, host);

// LE CANAL DE PRÉSENCE (`/api/v1/presence/ws`, PresenceContext.jsx de la
// webapp) : on y lit les invitations (« X t'invite à regarder ») ; comme dans la
// webapp, y être connecté annonce le compte en ligne, et la page de jeu y dit à
// quoi l'on joue (`reportPresence`).
let presenceSocket = null;

// « Je joue à… » / « je ne joue plus » (reportPlaying, reportIdle de la webapp) : envoyé seulement
// quand le canal est ouvert, comme chez elle — il se redit à la prochaine partie.
export function reportPresence(message) {
    if (presenceSocket?.readyState === WebSocket.OPEN) {
        presenceSocket.send(JSON.stringify(message));
    }
}

// LES AUTRES MESSAGES DU CANAL DE PRÉSENCE, par type : `{"type": "vpn"}` réveille la page du VPN (chantier 101). Rend
// de quoi se désabonner.
const presenceListeners = new Map();

export function onPresenceMessage(type, listener) {
    if (!presenceListeners.has(type)) {
        presenceListeners.set(type, new Set());
    }
    presenceListeners.get(type).add(listener);

    return () => presenceListeners.get(type).delete(listener);
}

export function subscribeInvites(onInvite) {
    let socket = null;
    let closed = false;
    let timer = null;

    const connect = () => {
        if (closed) {
            return;
        }
        const token = readToken();

        if (!token) {
            return;
        }
        const base = `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}`;
        let opened = false;
        socket = openSocket(`${base}/api/v1/presence/ws?token=${encodeURIComponent(token)}`);
        socket.onopen = () => {
            opened = true;
        };
        presenceSocket = socket;
        socket.onmessage = (event) => {
            try {
                const message = JSON.parse(event.data);

                if (message.type === "invite") {
                    onInvite({ ...message, id: `${Date.now()}-${Math.random()}` });
                }
                presenceListeners.get(message.type)?.forEach((listener) => listener(message));
            } catch {
                // Une trame illisible ne casse rien.
            }
        };
        // La présence ferme en 1008 un jeton refusé, et les connexions d'un compte qui a coupé ses sessions (chantier
        // 55) : la session s'examine, comme pour le centre de messages.
        socket.onclose = (event) => {
            if (closed) {
                return;
            }
            const wait = event.code === SESSION_ENDED || !opened ? examineSession() : Promise.resolve();
            wait.then(() => {
                if (!closed) {
                    timer = setTimeout(connect, 3000);
                }
            });
        };
    };
    connect();

    return () => {
        closed = true;
        clearTimeout(timer);
        socket?.close(1000);
    };
}
