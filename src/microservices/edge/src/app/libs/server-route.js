import { useEffect, useState } from "react";
import { CLIENT, CLIENT_BASE } from "./client.js";

// LE SERVEUR EXPLORÉ EST DANS L'ADRESSE (chantier 107 ; le porteur, 2026-12-16 : « /mine/… et /{servers}/… ») :
// `/mine/…` pour le serveur principal, `/<code>/…` pour un serveur fédéré — son code, six caractères hexadécimaux que le registre
// lui donne (remote.Code, rendu par /api/v1/servers). Le routeur (index.js) prend ce préfixe pour base : les routes de la
// page restent les mêmes dessous. Rien ne se retient dans le navigateur : un lien, un rechargement, le Retour disent le
// serveur.
//
// SANS PRÉFIXE, une adresse (un favori, `/`, le lien d'une notification) mène au serveur principal — sauf celles des cinq
// racines qui ne sont le contenu d'aucun serveur (le porteur, 2026-12-21 : « /auth/login, /account/..., /about/...,
// /admin/..., /(serverid|mine)/... ») : la connexion et le lien d'un compte (`/auth`), Mon compte (`/account`), À propos
// (`/about`), l'administration du serveur principal (`/admin`), la recherche (`/search`, sur tous les serveurs). Atteinte sous un préfixe, une adresse de ces racines en sort
// (strayPath, index.js) ; seules restent sous le code d'un serveur exploré son administration (`/<code>/admin/…`), ses
// informations (`/<code>/about`) et mon compte chez lui (`/<code>/account`, ses sauvegardes et ses favoris ; le porteur,
// 2026-12-24 : « la section Réglages servira celui du serveur choisit »).
//
// GAMEFLEX FE (`/fe/`, libs/client.js) A LES MÊMES ADRESSES SOUS LA SIENNE (le porteur, 2026-12-16 : « un serveur à la
// fois ») : `/fe/<code>/…`, le code de chaque serveur rejoint calculé comme le registre le calcule (libs/server-code.js).
// Pas de serveur principal : il n'est pas un serveur. Sans code, le sélecteur mène au premier serveur qui répond (Shell.jsx).

export const MINE = "mine";
const CODE = /^[0-9a-f]{6}$/;
export const GLOBAL_ROOTS = ["auth", "account", "about", "admin", "search"];
// Ce que l'on garde en changeant de serveur : l'onglet. Une console, une fiche, une partie sont celles d'un serveur.
const KEPT_ROOTS = ["live", "retrogaming", "streamex", "remoteplay"];

const segments = (pathname) => pathname.split("/").filter(Boolean);
// La racine des adresses : `/fe` au client, rien ailleurs ; l'adresse sous elle.
const root = () => (CLIENT ? CLIENT_BASE : "");
const inside = (pathname) => pathname.slice(root().length);

// Le préfixe d'une adresse : « mine » (pas au client), un code, ou null.
export const prefixOf = (pathname = window.location.pathname) => {
    const first = segments(inside(pathname))[0] || "";

    return (first === MINE && !CLIENT) || CODE.test(first) ? first : null;
};

// La base du routeur : `/<préfixe>` (`/fe/<code>` au client), la racine seule sans préfixe.
export const routerBase = (prefix) => (prefix ? `${root()}/${prefix}` : root() || undefined);

// L'adresse sous le préfixe, celle que le routeur appelle la sienne.
export const pagePath = (pathname = window.location.pathname) => {
    const prefix = prefixOf(pathname);
    const rest = inside(pathname);

    return (prefix ? rest.slice(prefix.length + 1) : rest) || "/";
};

// Les adresses d'un serveur : son code, « » pour le serveur principal — au client, sa racine, en attendant un serveur.
const serverRoot = (code) => (code ? `${root()}/${code}` : CLIENT ? CLIENT_BASE : `/${MINE}`);

// Une adresse de l'une des quatre racines, sans préfixe : `/account/…` (`/fe/account/…` au client).
export const isGlobalPath = (pathname = window.location.pathname) => !prefixOf(pathname) && GLOBAL_ROOTS.includes(segments(inside(pathname))[0]);

// LE ROUTEUR SUIT LE CHANGEMENT : BrowserRouter n'écoute que `popstate`. L'annoncer après l'écriture de l'adresse lui fait
// la relire, dans le même rendu que sa nouvelle base (useServerPrefix l'écoute aussi : un seul événement, un seul rendu).
// `state` : celui d'une page, comme `navigate(path, { state })` le pose (react-router le lit dans `usr`, et compte les
// pas de l'historique par `idx`).
const go = (path, replace, state = null) => {
    const idx = (window.history.state?.idx ?? 0) + (replace ? 0 : 1);

    window.history[replace ? "replaceState" : "pushState"]({ usr: state, key: Math.random().toString(36).slice(2, 10), idx }, "", path);
    window.dispatchEvent(new PopStateEvent("popstate"));
};

// Une adresse sans préfixe va au serveur principal, sauf celles des quatre racines. Avant le premier rendu (index.js), et
// quand le routeur sans préfixe reçoit l'adresse d'un écran ; hors du client, qui n'a pas de serveur principal.
export const normalizeServerPath = () => {
    const { pathname, search, hash } = window.location;

    if (prefixOf(pathname) || GLOBAL_ROOTS.includes(segments(pathname)[0])) {
        return;
    }
    window.history.replaceState(window.history.state, "", `/${MINE}${pathname === "/" ? "" : pathname}${search}${hash}`);
    window.dispatchEvent(new PopStateEvent("popstate"));
};

// UNE ADRESSE DES QUATRE RACINES ATTEINTE SOUS UN PRÉFIXE (un lien posé depuis un écran de jeu, `/mine/account/…`) :
// celle où elle doit être, sans préfixe — null si elle est à sa place. L'administration, les informations et mon compte
// d'un serveur exploré restent sous son code ; de ce compte, ses seules pages (account/Account.jsx, RemoteAccount) : sa
// liste, ses sauvegardes (celles de ce serveur, `server-<id>` ; le porteur, 2026-12-25) et ses favoris. Le reste de Mon
// compte est celui du serveur principal (la page où je me connecte chez lui, les autres sources de Mes sauvegardes). GameFlex
// FE n'en a pas : son Mon compte est celui de l'appareil.
const SERVED_ACCOUNT_PAGES = ["/account/mysaves", "/account/myfavorites"];
const servedAccount = (page) => !CLIENT && (page === "/account" || SERVED_ACCOUNT_PAGES.includes(page) || page.startsWith("/account/myfavorites/")
    || page.startsWith("/account/mysaves/server-"));

export const strayPath = (pathname = window.location.pathname) => {
    const prefix = prefixOf(pathname);
    const page = pagePath(pathname).replace(/\/$/, "") || "/";
    const first = segments(page)[0];

    if (!prefix || !GLOBAL_ROOTS.includes(first) || (prefix !== MINE && (first === "admin" || page === "/about" || servedAccount(page)))) {
        return null;
    }

    return `${root()}${page}`;
};

// Y aller en gardant l'état de la page (le Retour, l'écran d'où l'on vient) : l'adresse se remplace, l'historique reste.
export const leaveServerPrefix = (path) => {
    window.history.replaceState(window.history.state, "", `${path}${window.location.search}${window.location.hash}`);
    window.dispatchEvent(new PopStateEvent("popstate"));
};

// UNE PAGE DES QUATRE RACINES, d'où que l'on soit — même d'un serveur exploré, dont le routeur a son code pour base :
// `/admin` y serait son administration à lui. `state` : celui de la page (le menu, l'écran d'où l'on vient).
export const goToGlobal = (path, { state = null, replace = false } = {}) => go(`${root()}${path}`, replace, state);

// Une adresse entière, telle qu'on l'a retenue (l'écran d'où l'on vient, celui d'avant la connexion).
export const goToAddress = (path, { state = null, replace = false } = {}) => go(path, replace, state);

// Changer de serveur : son code, « » pour le serveur principal. `replace` : un code inconnu ne reste pas dans l'historique.
export const goToServer = (code, { replace = false } = {}) => {
    const tab = segments(pagePath())[0];

    go(`${serverRoot(code)}/${KEPT_ROOTS.includes(tab) ? tab : "live"}`, replace);
};

// Une page d'un serveur, d'un autre ou du même : la fiche d'un jeu trouvé par la recherche (screens/search/Search.jsx).
export const goToPath = (code, path, { state = null, replace = false } = {}) => go(`${serverRoot(code)}${path}`, replace, state);

// L'adresse entière de la page où l'on est (son préfixe compris) : l'écran d'où l'on vient, que les Réglages rouvrent.
export const currentPath = () => `${window.location.pathname}${window.location.search}`;

// Le préfixe de l'adresse, rendu de nouveau à chaque changement.
export function useServerPrefix() {
    const [prefix, setPrefix] = useState(() => prefixOf());

    // RELUE EN S'INSTALLANT : les effets des enfants passent avant celui-ci, et une page peut changer d'adresse dès son
    // premier rendu (strayPath, index.js) — avant qu'on l'écoute.
    useEffect(() => {
        const follow = () => setPrefix(prefixOf());
        window.addEventListener("popstate", follow);
        follow();

        return () => window.removeEventListener("popstate", follow);
    }, []);

    return prefix;
}
