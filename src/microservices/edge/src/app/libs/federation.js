import { useEffect, useState } from "react";
import { isOutdated, kernel, onIdentityChanged } from "./api.js";
import { CLIENT, openClientSession, signInClientAccount, signOutClientAccount } from "./client.js";
import { allows } from "./data.jsx";

// NOTRE COMPTE CHEZ UN SERVEUR FÉDÉRÉ (chantier 20) : notre kernel garde le jeton qu'on a collé une fois et ouvre une
// session courte chez l'ami (`GET /servers/{id}/session` → `{token, expiresAt, username, displayName}`). La page la garde
// en mémoire, jamais dans le navigateur, et la redemande une heure avant son expiration — la même marge que notre kernel,
// qui la ré-échange alors : une partie lancée avec elle ne doit pas tomber au bout de quelques minutes.
//
// CE N'EST PAS L'IDENTITÉ DE LA PAGE (api.js) : celle-là est une, celle de la personne devant l'écran ; ici on tient des
// sessions chez D'AUTRES, une par serveur fédéré — rangées par SERVEUR et non par console : deux PS5 du même salon se
// jouent avec la même session. Le jeton collé, lui, ne revient jamais à la page.
//
// UNE SEULE MÉMOIRE (#748) : les Réglages, la bibliothèque, la page de jeu, « En direct » et le canal d'un kernel la
// lisent tous ici. Il y en avait deux (celle-ci et libs/federationSession.js, venue de la webapp) : un jeton collé ou
// oublié dans les Réglages n'était vu des parties qu'au prochain retour sur leur écran, et une session refusée par l'ami
// restait servie aux Réglages et aux lancements jusqu'à son expiration.

// LA DONNÉE RÉSIDUELLE DU FORMULAIRE SUPPRIMÉ (identifiant et mot de passe chez l'ami, avant le chantier 20) : les
// sessions qu'il rangeait dans ce navigateur ne servent plus à rien, et ne doivent pas y traîner.
try {
    localStorage.removeItem("gameflex.federationSessions");
} catch {
    // Stockage refusé (navigation privée) : il n'y a rien à effacer.
}

const MARGIN_MS = 60 * 60 * 1000;
const held = new Map();
const listeners = new Set();
// UNE SESSION REFUSÉE DÈS SA NAISSANCE NE SE REDEMANDE PAS AUSSITÔT : son hôte la refuse alors qu'il vient de la
// délivrer (deux portes qui ne s'accordent pas, chantier 100) — la redemander tournait sans fin, des dizaines de fois par
// seconde. Ce serveur répond alors « refusée » une minute, ou jusqu'au prochain geste sur ses comptes.
const QUARANTINE_MS = 60 * 1000;
const received = new Map();
const quarantined = new Map();
// Les serveurs qui n'ont pas répondu : dès que l'un répond, tous ceux qui l'attendent l'apprennent (announce).
const silent = new Set();
const release = (serverId) => quarantined.delete(String(serverId));

// Une session obtenue, collée, oubliée ou refusée : ceux qui en dépendent la redemandent. Un abonné qui échoue
// n'empêche pas les autres d'être prévenus.
const announce = () => listeners.forEach((listener) => {
    try {
        listener();
    } catch {
        // Rien : les autres abonnés passent quand même.
    }
});

// CES SESSIONS SONT CELLES DU COMPTE DE LA PAGE (le porteur, 2026-12-07, `#876` : « je suis connecté sur le lien du OS
// avec mon autre compte Gixi et pourtant ca m'affiche resume ») : la fenêtre de GameFlex OS ne se recharge jamais, et
// changer de compte gardait la session de l'ancien chez chaque serveur fédéré — Gixi y jouait sous le compte de gino.
// Un autre compte, ou plus aucun : tout s'oublie, et chacun redemande la sienne.
onIdentityChanged(() => {
    held.clear();
    received.clear();
    quarantined.clear();
    silent.clear();
    announce();
});

export function onFederationSessionChanged(listener) {
    listeners.add(listener);

    return () => listeners.delete(listener);
}

// La session chez ce serveur, au nom de NOTRE compte de chez lui : `{ok: true, session}`, ou `{ok: false, code}`, que
// la page traduit — `noFederatedAccount` (pas encore connecté : ses jeux se voient et se téléchargent), `accountRefused`
// (il refuse ce jeton : désactivé, échu, régénéré, compte supprimé), `serverUnreachable` (il ne répond pas).
export async function federationSession(serverId) {
    const kept = held.get(String(serverId));

    if (kept && Date.parse(kept.expiresAt) - Date.now() > MARGIN_MS) {
        return { ok: true, session: kept };
    }
    if ((quarantined.get(String(serverId)) || 0) > Date.now()) {
        return { ok: false, code: "accountRefused" };
    }
    // Le client de la fédération l'ouvre lui-même, chez le serveur, avec le compte choisi (libs/client.js).
    const answer = CLIENT ? await openClientSession(serverId) : await kernel(`/servers/${encodeURIComponent(serverId)}/session`);

    if (!answer.ok || !answer.data?.token) {
        silent.add(String(serverId));

        return { ok: false, code: answer.errorCode || "serverUnreachable" };
    }
    held.set(String(serverId), answer.data);
    received.set(String(serverId), Date.now());

    if (silent.delete(String(serverId))) {
        announce();
    }

    return { ok: true, session: answer.data };
}

// L'ADRESSE PAR OÙ LA PAGE PARLE À UN SERVEUR FÉDÉRÉ (chantier 92) : la sienne ; mais quand sa session porte un CHEMIN
// DE RELAIS (`via`, un serveur du réseau local que notre kernel relaie), notre propre adresse suivie de ce chemin — une
// page publique qui appelait 192.168.x.x déclenchait la permission « réseau local » du navigateur (le porteur,
// 2026-11-30). Un seul endroit sait la choisir : chaque partie, chaque canal et chaque fiche d'un serveur fédéré passent
// par ici.
export const peerOrigin = (server, session) => (session?.via ? `${window.location.origin}${session.via}` : server?.link || "");

// UN SERVEUR QUI NE S'EXPLORE PAS D'ICI : hors ligne, ou d'une autre version de la fédération (chantier 107) — marqué
// d'une croix partout où il se liste, et ce qui le dit quand on l'ouvre (une alerte de useAlert) : qu'il ne répond pas,
// ou lequel des deux mettre à jour. Défini ici une fois, pour toutes les pages.
export const unusableServer = (server) => server?.state === "offline" || isOutdated(server?.state);
// SA MARQUE APRÈS SON NOM (Marks, bricks/RowText.jsx) : le bouclier quand il répond, même s'il refuse notre compte ; la croix quand on ne peut pas
// l'explorer ; rien tant qu'on ne lui a rien demandé.
export const serverMarks = (server) => ({ shielded: ["online", "refused"].includes(server?.state), crossed: unusableServer(server) });
export function unusableNotice(t, server) {
    const name = server?.hostname || server?.link || "";

    return isOutdated(server?.state)
        ? { title: t("federation.outdatedTitle"), message: t(`federation.errors.${server.state}`, { server: name }), tone: "rose" }
        : { title: t("brand.offlineTitle"), message: t("brand.offline", { server: name }), tone: "rose" };
}

// IL FAUT D'ABORD S'AUTHENTIFIER CHEZ LUI : pas encore connecté, ou une connexion qu'il refuse. Le bouton Jouer d'un jeu ou d'une
// console de ce serveur dit alors « Connexion requise » et mène à la page du compte fédéré (le porteur, 2026-11-18 :
// « actuellement le message d'erreur est "ce serveur ne répond pas" alors qu'il faut juste s'authentifier avant »).
export const needsFederatedSignIn = (code) => code === "noFederatedAccount" || code === "accountRefused";

// POURQUOI JOUER NE PEUT PAS (chantier 66 ; le porteur, 2026-11-19, « 4 états pour le bouton avec la fédération ») :
// `consoleDisabled` (coupée pour tout son serveur), `signIn` (pas encore de compte chez lui, ou refusé),
// `accessRestricted` (le compte n'a pas cette console) — dans cet ordre : d'abord ce que rien ici ne lève. Null : on peut jouer. `console` : {id, method} ; `peer` : le serveur fédéré
// du jeu (sa copie dit `disabled`), ou null pour un jeu d'ici ; `peerSession` : useFederationSession. L'accès délivré
// au serveur ne dit plus ce qu'il laisse lancer (chantier 107) : ce sont les consoles du compte qui joue. Un serveur
// relayé n'est plus dans une liste FE (chantier 107 : le relais est à GameFlex EX), et n'a plus son état. `adminOnly` et
// `emulatorNotHere` : ce que l'appareil lui-même refuse (hostRefusal, libs/data.jsx) ; le bouton restait gris, sans un mot (`#1052`).
export const PLAY_BLOCK_LABELS = {
    consoleDisabled: "game.consoleDisabled",
    signIn: "game.signInRequired",
    accessRestricted: "game.accessRestricted",
    adminOnly: "game.accessRestricted",
    emulatorNotHere: "game.notOnThisDevice",
};

export function playBlock({ console, user, peer = null, peerSession = null }) {
    if (!console) {
        return null;
    }
    if (peer) {
        const facts = peer.listing || {};

        if ((facts.disabled || []).includes(console.id)) {
            return "consoleDisabled";
        }
        if (needsFederatedSignIn(peerSession?.code)) {
            return "signIn";
        }
        if (Array.isArray(peerSession?.session?.consoles) && !allows(peerSession.session.consoles, console)) {
            return "accessRestricted";
        }
    } else if (console.disabled) {
        return "consoleDisabled";
    }

    return allows(user?.consoles, console) ? null : "accessRestricted";
}

// Taper le code de « Fédérer mon compte » de notre compte de là-bas, avec son nom d'utilisateur (chantier 107 : le code ne
// vaut que pour le compte qui l'a créé, et l'entrée de ma liste ne joue qu'avec le sien) : notre kernel l'échange chez lui.
export const typeFederationCode = (serverId, code, username) => sendFederationAccount(serverId, { code: code.trim(), username: username.trim() });

// Le client de la fédération le fait lui-même, chez le serveur, et garde le nouveau jeton dans l'entrée (libs/client.js).
async function sendFederationAccount(serverId, body) {
    const answer = CLIENT ? await signInClientAccount(serverId, body) : await kernel(`/servers/${encodeURIComponent(serverId)}/account`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
    });

    if (!answer.ok || !answer.data?.token) {
        return { ok: false, code: answer.errorCode || "serverUnreachable" };
    }
    release(serverId);
    held.set(String(serverId), answer.data);
    received.set(String(serverId), Date.now());
    announce();

    return { ok: true, session: answer.data };
}

// Se déconnecter d'un serveur fédéré : notre kernel révoque la connexion chez lui (chantier 100), puis oublie le jeton.
// `revoked` faux : il n'a pas répondu, la connexion vaut encore là-bas — la page le dit. L'entrée quitte la liste, au
// client de la fédération comme au serveur (libs/client.js).
export async function forgetFederationAccount(serverId) {
    const answer = CLIENT ? await signOutClientAccount(serverId) : await kernel(`/servers/${encodeURIComponent(serverId)}/account`, { method: "DELETE" });
    release(serverId);
    held.delete(String(serverId));
    announce();

    return { ok: answer.ok || answer.status === 404, revoked: answer.data?.revoked !== false };
}

// Oublier cette session, chez quelque serveur qu'elle ait été prise : son hôte vient de la refuser (kernelChannel le
// lui a demandé). Ceux qui jouaient chez lui la redemandent ; notre kernel la ré-échange s'il le peut.
export function forgetFederationToken(token) {
    let forgotten = false;

    for (const [serverId, session] of held) {
        if (session.token === token) {
            held.delete(serverId);
            forgotten = true;

            if (Date.now() - (received.get(serverId) || 0) < QUARANTINE_MS) {
                quarantined.set(serverId, Date.now() + QUARANTINE_MS);
            }
        }
    }

    if (forgotten) {
        announce();
    }
}

// Un serveur fédéré comme destination ou comme source : son adresse et la session de notre compte.
export async function peerHost(server) {
    const opened = await federationSession(server.id);

    return opened.ok ? { ok: true, host: { origin: peerOrigin(server, opened.session), token: opened.session.token } } : { ok: false, code: opened.code };
}

// La session d'un serveur, suivie : `{session, code, loading}` (null : aucun serveur choisi).
export function useFederationSession(serverId) {
    const [state, setState] = useState({ session: null, code: null, loading: Boolean(serverId) });

    useEffect(() => {
        if (!serverId) {
            setState({ session: null, code: null, loading: false });

            return undefined;
        }
        let cancelled = false;
        const ask = () => {
            setState((current) => ({ ...current, loading: true }));
            federationSession(serverId).then((result) => {
                if (!cancelled) {
                    setState({ session: result.ok ? result.session : null, code: result.ok ? null : result.code, loading: false });
                }
            });
        };
        ask();
        const stopListening = onFederationSessionChanged(ask);

        return () => {
            cancelled = true;
            stopListening();
        };
    }, [serverId]);

    return state;
}
