import { useEffect, useSyncExternalStore } from "react";
import { addFavorite, listFavorites, removeFavorite } from "./api.js";
import { CLIENT } from "./client.js";
import { federatedId, useAuth, useData } from "./data.jsx";
import { federatedId as prefixedReference, parseFederatedId } from "./federated-host.js";
import { needsFederatedSignIn, onFederationSessionChanged, peerHost } from "./federation.js";
import { useRemoteAdmin } from "./remote-admin.js";

// MES FAVORIS (le porteur, 2026-11-16 : « dans les fiches game info, remplace le bouton download this rom par add to my
// favorite ») — ceux du COMPTE, gardés au service des comptes (`/api/v1/auth/me/favorites`, favorites.go) : ils
// suivent le joueur d'un appareil à l'autre, au serveur comme au téléphone. Lus une fois pour la page et pour le compte
// connecté, puis tenus ici à chaque geste : l'engrenage d'un jeu et le Catalogue des Réglages lisent le même état, et
// un geste sur l'un se voit sur l'autre sans rien relire. Un autre compte se connecte : ils se relisent.
//
// Un favori : `{consoleId, reference, serverId, title}` — la référence que la liste des jeux donne ; un jeu d'un serveur
// fédéré garde son serveur (`serverId`, `rom.peer`).
//
// CEUX DU SERVEUR EXPLORÉ (chantier 107 ; le porteur, 2026-12-24 : « j'ai pas des informations comme mes favoris […] qui
// sont sur le serveur fédéré ») : quand on explore un serveur fédéré, ce sont les favoris de MON COMPTE DE LÀ-BAS, lus et
// écrits chez lui avec ma session (peerHost). Ses jeux y sont rangés sous leur référence à lui ; ici, sous celle que la
// bibliothèque leur donne (`srv<id>:<référence>`, son serveur avec). Ceux qu'il garde d'un troisième serveur ne se
// jouent pas d'ici : ils ne se montrent pas. Sans session chez lui, aucun, et l'état le dit (`signIn`). Les Réglages
// avancés d'un serveur administré d'ici (useRemoteAdmin) lisent ceux de la session qui l'administre, comme ses pages
// (libs/api.js, setRemoteTarget). Au client de la fédération, rien ne change.

const EMPTY = { loaded: false, failed: false, signIn: false, items: [] };
// `key` : le compte et la portée que l'état décrit ; `server` : le serveur exploré dont il vient, null ici.
let state = { key: null, server: null, ...EMPTY };
let reading = null;
const listeners = new Set();

const notify = () => listeners.forEach((listener) => listener());
const subscribe = (listener) => {
    listeners.add(listener);

    return () => listeners.delete(listener);
};

const fromRow = (row) => ({ consoleId: row.console_id, reference: row.reference, serverId: row.server_id ?? null, title: row.title || "" });
// Ceux d'un serveur exploré, sous la référence d'ici ; ceux qu'il tient d'un autre serveur restent chez lui.
const fromRows = (rows, server) => (server
    ? rows.filter((row) => row.server_id == null).map((row) => ({ ...fromRow(row), reference: prefixedReference(server.id, row.reference), serverId: server.id }))
    : rows.map(fromRow));

// La clé d'un jeu parmi les favoris : sa console et sa référence, comme le service des comptes les tient.
export const favoriteKey = (consoleId, reference) => `${consoleId}|${reference}`;

// Le serveur à qui parler : ici (`host` null), ou le serveur exploré avec ma session de là-bas.
const hostOf = (server) => (server ? peerHost(server) : Promise.resolve({ ok: true, host: null }));

const read = (key, server) => {
    if (reading?.key === key) {
        return reading.promise;
    }
    const promise = hostOf(server).then(async (opened) => {
        const answer = opened.ok ? await listFavorites(opened.host) : null;

        if (state.key !== key) {
            return;
        }
        state = !opened.ok
            ? { key, server, ...EMPTY, loaded: true, signIn: needsFederatedSignIn(opened.code), failed: !needsFederatedSignIn(opened.code) }
            : { key, server, ...EMPTY, loaded: true, failed: !answer.ok, items: answer.ok ? fromRows(answer.items || [], server) : [] };
        notify();
    });
    reading = { key, promise };

    return promise;
};

// `{loaded, failed, signIn, items}` pour le compte connecté, chez le serveur exploré (vide tant qu'ils se lisent).
export function useFavorites() {
    const { user } = useAuth();
    const { chosenServer, servers } = useData();
    const remoteAdmin = useRemoteAdmin();
    const owner = user?.username || null;
    const federated = CLIENT || remoteAdmin ? "" : federatedId(chosenServer);
    const server = federated ? servers.find((entry) => String(entry.id) === federated) || null : null;
    // Un serveur exploré que la liste n'a pas encore lu ne désigne personne : rien ne se lit d'ici là.
    const key = owner && (!federated || server) ? `${remoteAdmin ? `admin:${remoteAdmin.serverId}` : federated ? `fed:${federated}` : ""}|${owner}` : null;
    const current = useSyncExternalStore(subscribe, () => state);

    useEffect(() => {
        if (!key) {
            return undefined;
        }

        if (state.key !== key) {
            state = { key, server, ...EMPTY };
            reading = null;
            notify();
        }
        read(key, server);

        // Je me connecte chez lui, ou m'en déconnecte : ses favoris se relisent.
        return server ? onFederationSessionChanged(() => {
            reading = null;
            read(key, server);
        }) : undefined;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);

    return current.key === key ? current : { key, ...EMPTY };
}

// Le jeu est-il un de mes favoris ?
export const isFavorite = (favorites, consoleId, reference) => favorites.items.some((item) => item.consoleId === consoleId && item.reference === reference);

// POSER (`on`) OU RETIRER UN FAVORI : le service des comptes d'abord — celui du serveur exploré pour ses jeux, sous leur
// référence de là-bas —, puis l'état de la page. Rend la réponse (`credential`, libs/api.js), que l'appelant dit à
// l'utilisateur.
export async function setFavorite({ consoleId, reference, serverId = null, title = "" }, on) {
    const { key, server } = state;
    const opened = await hostOf(server);

    if (!opened.ok) {
        return { ok: false, detail: "" };
    }
    const there = server ? parseFederatedId(reference)?.id ?? reference : reference;
    const answer = on
        ? await addFavorite({ consoleId, reference: there, serverId: server ? null : serverId, title }, opened.host)
        : await removeFavorite(consoleId, there, opened.host);

    if (answer.ok && state.key === key) {
        const others = state.items.filter((item) => item.consoleId !== consoleId || item.reference !== reference);
        const added = server ? { consoleId, reference, serverId: server.id, title } : answer.item ? fromRow(answer.item) : { consoleId, reference, serverId, title };
        state = { ...state, items: on ? [...others, added] : others };
        notify();
    }

    return answer;
}
