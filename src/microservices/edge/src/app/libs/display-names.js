import { useEffect, useSyncExternalStore } from "react";
import { resolveUsers } from "./api.js";

// LES NOMS AFFICHÉS DES COMPTES, pour toute l'application : une table, remplie au besoin par le service des comptes
// (`POST /users/resolve`). En direct, la page de jeu, son menu et ses notifications la lisent — chacun demande les noms
// qu'il montre (`useNames`), seuls ceux qu'on n'a pas encore demandés partent. UNE DEMANDE EN ÉCHEC LES REND À DEMANDER
// (le porteur, 2026-11-19 : « Sous la vidéo du direct c'est le display name qu'il faut afficher. Pas le username » — la
// table vivait dans SessionPoolProvider, monté sur la page de jeu seulement : En direct ne la voyait pas).
// UN SERVEUR FÉDÉRÉ A SES PROPRES COMPTES (`host`, `{origin, token}` : notre session chez lui) : les noms d'une partie qui
// vit chez lui se demandent à lui, sous notre compte de là-bas (sa route `/users/resolve` est ouverte aux pages qui
// jouent chez lui), et se rangent à part — `gino` d'ici n'est pas `gino` de là-bas (#876 : En direct montrait tel quel
// l'identifiant du propriétaire d'une partie fédérée). Une table par serveur, la nôtre sous "".
let tables = {};
const asked = new Map();
const listeners = new Set();
const EMPTY = {};

const subscribe = (listener) => {
    listeners.add(listener);

    return () => listeners.delete(listener);
};
const snapshot = () => tables;

export function requestNames(list, host = null) {
    const origin = host?.origin || "";
    const seen = asked.get(origin) || new Set();
    const missing = [...new Set(list)].filter((username) => username && username !== "anonymous" && !seen.has(username));

    if (!missing.length || (origin && !host.token)) {
        return;
    }
    asked.set(origin, seen);
    missing.forEach((username) => seen.add(username));
    resolveUsers(missing, origin ? host : null).then((answer) => {
        if (answer.ok && answer.item) {
            tables = { ...tables, [origin]: { ...(tables[origin] || EMPTY), ...answer.item } };
            listeners.forEach((listener) => listener());
        } else {
            missing.forEach((username) => seen.delete(username));
        }
    });
}

// La table d'un serveur (la nôtre sans `host`) ; `usernames` : ceux que l'appelant va montrer, demandés s'il le faut.
export function useNames(usernames = [], host = null) {
    const all = useSyncExternalStore(subscribe, snapshot);
    const key = [...new Set(usernames.filter(Boolean))].sort().join(",");
    const origin = host?.origin || "";
    const token = host?.token || "";

    useEffect(() => {
        if (key) {
            requestNames(key.split(","), origin ? { origin, token } : null);
        }
    }, [key, origin, token]);

    return all[origin] || EMPTY;
}
