// LES ONGLETS DU FRONT (le front de la 0.24.2, que le porteur a repris le 2026-12-29) : Retrogaming, Streamex, Remote Play, dans
// cet ordre et avec ces mots, choisis par lui (2026-11-12). En direct n'en est pas un : c'est le nom, à gauche de la barre du
// haut (chantier 68). Chaque onglet a sa route, et retient la console choisie ; le dernier ouvert se retrouve au retour (dans
// CE navigateur seulement, rien n'est écrit sur le serveur). De même la dernière liste des réglages.
export const TABS = [
    { id: "retrogaming", label: "tab.retrogaming", path: "/retrogaming", family: "retro" },
    { id: "streamex", label: "tab.streamex", path: "/streamex", family: "recent" },
    { id: "remoteplay", label: "tab.remoteplay", path: "/remoteplay", family: "remote" },
];
export const SETTINGS_LISTS = ["account", "admin", "about"];

const TAB_KEY = "gameflex-edge-tab";
const FAMILY_KEY = "gameflex-edge-family";
const LIST_KEY = "gameflex-edge-settings-list";
const consoleKey = (tab) => `gameflex-edge-console-${tab}`;

const read = (key) => {
    try {
        return localStorage.getItem(key);
    } catch {
        return null;
    }
};

const write = (key, value) => {
    try {
        localStorage.setItem(key, value);
    } catch {
        // Sans stockage, l'onglet et la console ne sont retenus que le temps de la page.
    }
};

export const tabById = (id) => TABS.find((tab) => tab.id === id) || null;

// LA FICHE D'UN JEU DANS LA BIBLIOTHÈQUE : l'onglet de sa console (rétro ou streamex), sa console, le jeu.
export const gameScreenPath = (console, reference) => `/${console.method === "streamex" ? "streamex" : "retrogaming"}/${encodeURIComponent(console.id)}/games/${encodeURIComponent(reference)}`;

export const rememberTab = (id) => {
    write(TAB_KEY, id);
    tabById(id) && write(FAMILY_KEY, id);
};

// Le dernier écran ouvert, En direct compris ; la dernière famille de consoles. Celle qui s'ouvre quand on ne sait pas :
// Retrogaming.
export const lastTabPath = () => (read(TAB_KEY) === "live" ? "/live" : (tabById(read(TAB_KEY)) || TABS[0]).path);
export const lastFamilyPath = () => (tabById(read(FAMILY_KEY)) || TABS[0]).path;

export const rememberConsole = (tab, id) => write(consoleKey(tab), id);

export const recalledConsole = (tab) => read(consoleKey(tab));

// La liste des réglages que l'engrenage rouvre : la dernière, Mon compte d'abord.
export const rememberList = (id) => write(LIST_KEY, id);
export const lastList = () => (SETTINGS_LISTS.includes(read(LIST_KEY)) ? read(LIST_KEY) : "account");
