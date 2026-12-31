import { useSyncExternalStore } from "react";

// L'APPARENCE DE GAMEFLEX, AU CHOIX DE CHAQUE JOUEUR (`#1073`, issue #221 ; le porteur, 2026-12-29 : « l'esthétique de l'App
// on pourra le rajouter dans /account pour que chaque joueur modifie l'aspect comme il veut avec les réglages qu'on a
// déjà ») : Mon compte › Préférences › Apparence (account/Appearance.jsx). ICI, CE QUI SE CHOISIT ; ce que chaque choix
// change est une suite de variables dans styles/appearance.css, et rien d'autre dans l'interface ne les connaît.
//
// Chaque choix est une classe de <html> (`look-font-exo`), la pente un angle (`--slope`) et sa tangente (`--tan` : de
// combien une bande se décale quand on descend d'un point ; calculée ici, une WebView d'avant Chrome 111 n'a pas `tan()`).
//
// ELLE SE GARDE AVEC LE COMPTE : elle arrive avec lui (`/auth/me`, libs/data.jsx), et la page la retient pour s'ouvrir avec
// (`gameflex-edge-look`) avant d'avoir relu le compte. Sans compte, l'apparence d'un compte neuf : la page de connexion est
// la même pour tous. Au client de la fédération, qui n'a pas de compte à lui, elle est celle de l'appareil.
export const LOOKS = {
    menus: ["bands", "titles"],
    font: ["roboto", "exo", "barlow", "outfit"],
    colors: ["gameflex", "vivid", "mono", "game"],
    spacing: ["tight", "normal", "airy"],
    titles: ["slanted", "straight"],
    buttons: ["slanted", "straight"],
    closed: ["facts", "edge"],
};
export const SLOPE_MAX = 14;

// Celle d'un compte neuf, choisie par le porteur le 2026-12-29.
export const DEFAULT_LOOK = { menus: "bands", font: "exo", colors: "gameflex", spacing: "airy", titles: "straight", buttons: "straight", closed: "facts", slope: 0 };

const LOOK_KEY = "gameflex-edge-look";

// UN CHOIX QU'ON NE CONNAÎT PAS (une version plus récente l'a écrit, une valeur abîmée) prend celui d'un compte neuf.
export const lookOf = (saved) => {
    const slope = Number(saved?.slope);

    return {
        ...Object.fromEntries(Object.entries(LOOKS).map(([name, choices]) => [name, choices.includes(saved?.[name]) ? saved[name] : DEFAULT_LOOK[name]])),
        slope: Number.isInteger(slope) && slope >= 0 && slope <= SLOPE_MAX ? slope : DEFAULT_LOOK.slope,
    };
};

export const isDefaultLook = (look) => Object.keys(DEFAULT_LOOK).every((name) => look[name] === DEFAULT_LOOK[name]);

const stored = () => {
    try {
        return JSON.parse(localStorage.getItem(LOOK_KEY) || "null");
    } catch {
        return null;
    }
};

let current = lookOf(stored());
const listeners = new Set();

const paint = () => {
    const root = document.documentElement;

    for (const [name, choices] of Object.entries(LOOKS)) {
        choices.forEach((choice) => root.classList.toggle(`look-${name}-${choice}`, current[name] === choice));
    }
    root.style.setProperty("--slope", `${current.slope}deg`);
    root.style.setProperty("--tan", Math.tan(current.slope * Math.PI / 180).toFixed(4));
};

// La montrer aussitôt, et la retenir (`null` : celle d'un compte neuf, qui ne se retient pas).
export function applyLook(look) {
    current = lookOf(look);
    paint();

    try {
        if (isDefaultLook(current)) {
            localStorage.removeItem(LOOK_KEY);
        } else {
            localStorage.setItem(LOOK_KEY, JSON.stringify(current));
        }
    } catch {
        // Sans stockage, elle vaut le temps de la page.
    }
    listeners.forEach((listener) => listener());
}

const subscribe = (listener) => {
    listeners.add(listener);

    return () => listeners.delete(listener);
};

export const currentLook = () => current;
export const useLook = () => useSyncExternalStore(subscribe, currentLook);

// Au chargement, avant le premier rendu (index.js).
export const startLook = paint;
