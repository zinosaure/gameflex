// CE QUE FAIT CHAQUE BOUTON D'UN APPAREIL (une manette physique, le clavier) SUR UNE MANETTE VIRTUELLE — celle d'une console, ou
// de plusieurs (RETRO_CONTROLLER_PRESET_MAP, Controllers.jsx) : réglé une fois, il vaut pour toutes les consoles qui l'ont.
//
// SANS RIEN RÉGLER, la table par défaut (engine/controllers/default-mapping.js), qui suit la manette et la console. Ce que le
// joueur règle est gardé sur son compte, et passe avant ; le reste garde la table (`effectiveMapping`).
//
// Une correspondance : `{ "<entrée>": "<bouton virtuel>" }` — l'entrée, le rang d'un bouton de l'API Gamepad ou le `code` d'une
// touche, seule ou en accord (« 12+15 ») ; le bouton, son nom dans CONTROLLER_PRESETS (`CROSS`, `DPAD_UP`, `L1`).
import "./standard-pad.js";
import { MENU_BUTTON } from "../controllers/default-mapping.js";
import { currentMapping } from "../controllers/former-mapping.js";
import { fetchKeyMapping } from "../../libs/api.js";

// LA CORRESPONDANCE SE LIT CHEZ NOUS, avec notre jeton (libs/api.js, chantier 85) : là où les Réglages l'écrivent, même
// dans une partie chez un serveur fédéré. Elle y partait avec le jeton de l'hôte, sur notre adresse : un 401, et une
// manette sans sa correspondance.

// Stable device id for a pad — some browsers report an EMPTY gamepad.id,
// which would silently skip auto-mapping and never match the saved rows.
export function gamepadDeviceId(pad) {
    return pad?.id || `pad-${pad?.index ?? 0}`;
}

// Les manettes branchées : `navigator.getGamepads()` rend des trous (null), dont celles des parties que cette machine héberge
// (standard-pad.js).
export function connectedGamepads() {
    return typeof navigator !== "undefined" && navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [];
}

const KEYBOARD_DEVICE_STORAGE_KEY = "gameflex_keyboard_device_id";

// Browsers expose no stable hardware id for a keyboard at all (unlike
// gamepad.id, a real — if not perfectly unique — Gamepad API string) — this
// generates one once and persists it, representing "this keyboard on this
// browser", not a true hardware identity. Stable across reloads/sessions on
// the same browser profile; a different browser or a cleared localStorage
// is, from KeyMapping's point of view, a different device.
export function getKeyboardDeviceId() {
    try {
        let id = localStorage.getItem(KEYBOARD_DEVICE_STORAGE_KEY);
        if (!id) {
            id = `keyboard-${typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
            localStorage.setItem(KEYBOARD_DEVICE_STORAGE_KEY, id);
        }
        return id;
    } catch {
        // localStorage unavailable (private mode, quota) — a per-tab id
        // still lets the current session work, just doesn't persist.
        return "keyboard-transient";
    }
}

// Les correspondances lues, et qui les suit, par appareil et manette virtuelle : une touche réglée dans le menu vaut aussitôt
// dans la partie.
const NOTHING = Object.freeze({});
const cache = new Map();
const listeners = new Map();

function cacheKey(physicalDeviceId, controllerName) {
    return `${physicalDeviceId}::${controllerName}`;
}

export function getCachedKeyMapping(physicalDeviceId, controllerName) {
    return cache.get(cacheKey(physicalDeviceId, controllerName)) || NOTHING;
}

function setCachedKeyMapping(physicalDeviceId, controllerName, mapping) {
    const key = cacheKey(physicalDeviceId, controllerName);
    cache.set(key, mapping);
    for (const fn of listeners.get(key) || []) {
        fn(mapping);
    }
}

export function subscribeKeyMapping(physicalDeviceId, controllerName, callback) {
    const key = cacheKey(physicalDeviceId, controllerName);
    if (!listeners.has(key)) {
        listeners.set(key, new Set());
    }
    listeners.get(key).add(callback);
    return () => listeners.get(key)?.delete(callback);
}

// Ce que le compte a réglé pour cet appareil et cette manette virtuelle, lu et retenu ; rien : la table par défaut vaut seule.
// Une correspondance d'avant la 1.0.0 se convertit en la lisant (former-mapping.js).
export async function loadKeyMapping(physicalDeviceId, controllerName) {
    const result = await fetchKeyMapping(physicalDeviceId, controllerName);
    const mapping = currentMapping(result.ok ? result.items?.[0]?.mapping : null, controllerName, physicalDeviceId);
    setCachedKeyMapping(physicalDeviceId, controllerName, mapping);
    return mapping;
}

// HOME, DANS LA LISTE DES TOUCHES (`#946`, issue #130 ; le porteur, 2026-12-10 : « dans la liste des touches pour mapping,
// il faudra rajouter HOME qui peut aussi être mapper par une touche de la manette […] Il peut aussi choisir que le bouton
// L2 ou R2 ouvre le menu. Sur les jeux rétro ces touche son inutile ») : une touche ou un accord réglé sur HOME ouvre le
// menu de la partie, comme le bouton Home par défaut — même quand Home revient à l'accueil (PlayShell.jsx :
// usePadActions pour une manette, le gestionnaire d'Échap pour le clavier, qui l'arrête avant le jeu). Ce n'est pas un
// bouton de la manette virtuelle : il n'atteint jamais le jeu, et chaque famille le retient où elle lit une correspondance
// (heldBits au rétro, heldProfileIds en streamex, padButtonNames au Remote Play).
//
// Une entrée réglée sur HOME est-elle tenue ? `held` : les entrées enfoncées, en chaînes (le rang d'un bouton, le `code`
// d'une touche) ; `pressed`, s'il est donné : l'entrée qu'on vient d'enfoncer, qui doit en faire partie.
export const menuInputHeld = (mapping, held, pressed = null) => Object.entries(mapping || {}).some(([input, name]) => {
    const codes = input.split("+");

    return name === MENU_BUTTON && (pressed === null || codes.includes(pressed)) && codes.every((code) => held.has(code));
});
