import { useSyncExternalStore } from "react";

import { gamepadDeviceId } from "./key-mapping.js";

// Device-level gamepad UX preferences (localStorage, NOT per-user): haptic
// feedback on virtual button presses and rumble/vibration output. Kept out
// of the server because both describe the physical device in your hands —
// a phone-buzz toggle means nothing on someone else's laptop.
// UNE SEULE SOURCE, CE MODULE (#758) : Réglages › Manettes et le menu d'une
// partie lisent et écrivent ici, jamais le stockage directement. La valeur
// vit en mémoire dès le chargement de l'app ; un écrivain qui passait par le
// seul stockage (libs/key-mapping.js, jusqu'au 2026-11-17) laissait la mémoire
// à l'ancienne valeur, que la partie suivante réécrivait par-dessus son choix.
const HAPTIC_KEY = "gameflex_haptic_feedback";
// LA CLÉ A CHANGÉ DE NOM, ET C'EST LE CORRECTIF.
//
// Un ancien défaut écrivait `false` ici tout seul : l'effet qui persiste
// l'interrupteur tournait avec `undefined` chaque fois qu'un joueur
// reprenait la manette (voir Streaming.jsx, où le garde a été posé). Le
// garde a arrêté l'hémorragie ; il n'a rien réparé. La valeur empoisonnée
// est restée dans le navigateur de tous ceux qui avaient joué avant, et la
// vibration y est morte en silence — sur toutes les consoles à la fois,
// puisque c'est un interrupteur global. Signalé le 2026-09-08 : « le rumble
// ne fonctionne ni sur PS1, PS2 ni remoteplay », les trois d'un coup.
//
// On ne peut pas distinguer « éteint par le défaut » de « éteint
// volontairement ». Changer de nom règle les deux d'un même geste : tout le
// monde repart du défaut une fois, et qui n'en veut pas le réétaint. Un
// aller-retour d'un clic contre une fonctionnalité morte sans le dire.
const RUMBLE_KEY = "gameflex_rumble_v2";
// UN SEUL ENDROIT POUR LE RUMBLE, DEPUIS LE 2026-09-09.
//
// Remote-play avait son propre magasin — `controller_rumble_enabled` et
// `controller_rumble_strength`, dans son service — avec ses propres
// écouteurs et ses propres accesseurs. Deux magasins pour un seul
// interrupteur : celui de la page Manette écrivait ici, remote-play lisait
// là-bas, et le bouton ne pilotait donc rien côté PS5. Ça ne se voyait pas,
// parce que le défaut de l'autre magasin était « allumé ».
//
// L'intensité vient de là aussi. Aucune interface ne l'écrit encore (elle
// vaut 1), mais elle a maintenant UN emplacement, prêt pour le curseur du
// jour où on l'ajoutera — plutôt qu'un second à ne pas oublier.
const RUMBLE_STRENGTH_KEY = "gameflex_rumble_strength";
// LES STICKS INVISIBLES (#758) : les sticks de la manette à l'écran sont toujours flottants (onscreen/Controllers.jsx) ;
// allumé, aucun stick n'est dessiné au repos, il n'apparaît que sous le pouce. Coupé par défaut : les sticks se
// dessinent à leur place. Réglé dans Réglages › Manettes et le menu d'une partie, qui l'écrivent ICI (voir plus haut).
// Il remplace l'interrupteur du stick flottant (le porteur, 2026-11-17 : « maintenant, on aura toujours les sticks
// flottant et ce qui passe en option ce serait le fait de les afficher ou pas »).
const INVISIBLE_STICKS_KEY = "gameflex_invisible_sticks";

// LES MANETTES DE CET APPAREIL (chantier 84 ; le porteur, 2026-11-26 : « une nouvelle page qui liste les manettes
// connectées pour après faire l'activation ou désactivation, le mapping et aussi changer l'index ») : l'ordre des manettes
// (leurs clés, gamepad-presence.js), qui fixe leurs numéros — Pad 1, Pad 2… — et celles désactivées, qui ne prennent
// jamais de siège. De cet appareil, comme le reste de ce module.
const PAD_ORDER_KEY = "gameflex_pad_order";
const PADS_OFF_KEY = "gameflex_pads_off";
// OÙ EST LE A D'UNE MANETTE (chantier 112, `#1032`), quand on l'a dit : pour une manette (son identifiant), 0 en bas, 1 à
// droite. En jeu, A fait A et B fait B, sur chaque console et sur PC (engine/controllers/default-mapping.js) : il faut savoir
// où sont ses lettres. GameFlex le sait à son nom (`padFamily`) ; une manette qui se fait passer pour une autre le dit ici
// (Réglages › Manettes : A sur la ligne, puis le bouton A). Il remplace l'échange A/B et X/Y (`#920`), qui inversait la
// manette partout à la fois : juste sur une console, faux sur la suivante, et dans les pages.
const PAD_A_KEY = "gameflex_pad_a";
// HOME, M1 ET M2 (#105 ; le porteur, 2026-12-09 : « les boutons Home, M1 et M2 ne font pas que du mapping, c'est des
// boutons à action aussi ») : pour chaque manette (son identifiant), le bouton qui joue chacun de ces rôles et ce qu'il
// fait — une action de GameFlex dans une partie, ou la recopie d'un bouton de la manette (« Par défaut c'est du recopie
// de L3 et R3 »). Seules les manettes réglées y figurent ; les autres ont PAD_ROLE_DEFAULTS.
const PAD_ROLES_KEY = "gameflex_pad_roles";
// LE NOM BLUETOOTH DES MANETTES (`#949`, issue #133) : celles reconnues d'un geste (Réglages › Manettes › Manettes
// connectées), chacune par son rang dans le navigateur (`index`) et son identifiant, avec sa connexion telle que la
// machine la nomme (`connection`, neuve à chaque connexion) et le nom que la machine lui donne dans Bluetooth.
// gamepad-presence.js les montre, et les oublie quand la manette s'en va.
const PAD_NAMES_KEY = "gameflex_pad_names";

// LES BOUTONS STANDARD (0 à 15 : les quatre faces, les gâchettes, Select, Start, le clic des sticks, la croix) servent aux
// touches et aux pages ; un rôle ne prend qu'un bouton au-delà — Home (16), ou un bouton en plus (M1, M2, Capture…) :
// donné à A, il ôterait A aux pages, et la manette ne pourrait plus revenir le défaire.
export const STANDARD_BUTTONS = 16;
export const PAD_ROLES = ["home", "m1", "m2"];
// HOME OUVRE LE MENU D'UNE PARTIE, SUR TOUTES LES PLATEFORMES, par défaut (le porteur, 2026-12-07, `#880` : « on va garder
// le bouton Home pour ouverture de menu sur toutes les consoles y compris Remote Play ») — le bouton « guide » de la
// disposition standard de l'API Gamepad (16). Il n'atteint donc jamais le jeu : le bouton PS d'une console Remote Play
// passe par la fenêtre PS / Menu que le menu ouvre (PlayShell.jsx) ; celui d'une PS4 ou d'une PS5 de streamex, par la
// manette à l'écran. Un autre bouton peut prendre ce rôle (#105, la Pro Controller dont Android garde le Home), et Home
// une autre action : il devient alors un bouton ordinaire pour cette manette. M1 et M2 n'ont pas de bouton tant qu'on
// ne l'a pas écouté : leur numéro dépend de la manette.
export const PAD_ROLE_DEFAULTS = { home: { button: 16, action: "menu" }, m1: { button: null, action: "button:10" }, m2: { button: null, action: "button:11" } };
// LES ACTIONS DE GAMEFLEX qu'un rôle peut faire dans une partie (le porteur, 2026-12-09 : celles de la partie, « plus
// sauvegarder l'état et charger l'état », « sauvegarde rapide #auto, sauvegarde rapide #1, sauvegarde rapide #2,... On va
// réserver les 3 premiers seulement. Et pareil pour chargement rapide ») — PlayShell.jsx les fait. L'emplacement 0 est
// celui de la sauvegarde à la sortie (« #auto »). L'autre sorte de valeur, « button:<rang> », recopie un bouton standard.
// « goHome » revient à l'accueil en laissant la partie tourner (`#946`, issue #130), comme « Quitter et laisser la partie
// tourner » du menu.
export const PAD_ACTIONS = ["menu", "goHome", "rewind", "fastForward", "fullscreen", "pad", "compact", "mic", "mouse",
    "save:0", "save:1", "save:2", "save:3", "load:0", "load:1", "load:2", "load:3"];
// HOME N'A QUE DEUX ACTIONS (`#946`, issue #130 ; le porteur, 2026-12-10 : « les options pour le home doit être limité à
// ouvrir le menu ou retour accueil (quitte le jeu et laisse tourner la session) », partout, « par défaut reste
// l'ouverture du menu ») ; M1 et M2 gardent toute la liste (« garde la liste en incluant aussi l'ouverture du menu et
// aller sur l'accueil »). Un Home réglé sur autre chose revient au menu (`cleanRoles`).
export const HOME_ACTIONS = ["menu", "goHome"];
export const roleActions = (role) => (role === "home" ? HOME_ACTIONS : PAD_ACTIONS);
const copiedButton = (action) => (/^button:\d+$/.test(action || "") ? Number(action.slice(7)) : null);

let preferences = {
    hapticFeedback: readStoredBool(HAPTIC_KEY, true),
    rumble: readStoredBool(RUMBLE_KEY, true),
    rumbleStrength: readStoredRatio(RUMBLE_STRENGTH_KEY, 1),
    invisibleSticks: readStoredBool(INVISIBLE_STICKS_KEY, false),
    padOrder: readStoredList(PAD_ORDER_KEY),
    padsOff: readStoredList(PADS_OFF_KEY),
    padA: readStoredPlaces(),
    padRoles: readStoredRoles(),
    padNames: readStoredNames(),
};
const listeners = new Set();

// readStoredBool, store — exportés pour les autres réglages de l'APPAREIL (la voix, use-voice-chat.js) : une seule
// façon de lire et d'écrire un interrupteur du navigateur.
export function readStoredBool(key, fallback) {
    try {
        if (typeof window === "undefined") {
            return fallback;
        }
        const raw = window.localStorage.getItem(key);
        return raw === null ? fallback : raw !== "false";
    } catch {
        return fallback;
    }
}

// readStoredRatio — un nombre entre 0 et 1, borné à la lecture.
//
// Borné ICI et pas à l'usage : une valeur hors bornes vient forcément d'un
// stockage trafiqué ou d'une version antérieure, et la corriger au plus près
// de son entrée évite d'avoir à s'en méfier partout ailleurs.
function readStoredRatio(key, fallback) {
    try {
        if (typeof window === "undefined") {
            return fallback;
        }
        const raw = window.localStorage.getItem(key);
        if (raw === null) {
            return fallback;
        }
        const value = parseFloat(raw);
        if (!Number.isFinite(value)) {
            return fallback;
        }

        return Math.min(1, Math.max(0, value));
    } catch {
        return fallback;
    }
}

// readStoredList — une liste de chaînes, vide quand rien ne se lit.
function readStoredList(key) {
    try {
        const value = JSON.parse(window.localStorage.getItem(key) || "[]");

        return Array.isArray(value) ? value.filter((entry) => typeof entry === "string") : [];
    } catch {
        return [];
    }
}

// readStoredNames — les noms Bluetooth gardés ; un lien incomplet ne se lit pas.
function readStoredNames() {
    try {
        const value = JSON.parse(window.localStorage.getItem(PAD_NAMES_KEY) || "[]");

        return Array.isArray(value) ? value.filter((link) => Number.isInteger(link?.index) && typeof link.id === "string"
            && typeof link.connection === "string" && typeof link.name === "string") : [];
    } catch {
        return [];
    }
}

// readStoredPlaces — où est le A de chaque manette qui l'a dit.
function readStoredPlaces() {
    try {
        return Object.fromEntries(Object.entries(JSON.parse(window.localStorage.getItem(PAD_A_KEY) || "{}") || {}).filter(([, at]) => at === 0 || at === 1));
    } catch {
        return {};
    }
}

// readStoredRoles — les rôles réglés, par manette ; ce qui ne se lit pas (un rôle inconnu, un bouton standard, une
// action disparue) reprend le défaut.
function readStoredRoles() {
    try {
        const stored = JSON.parse(window.localStorage.getItem(PAD_ROLES_KEY) || "{}");

        return Object.fromEntries(Object.entries(stored && typeof stored === "object" ? stored : {}).map(([deviceId, roles]) => [deviceId, cleanRoles(roles)]));
    } catch {
        return {};
    }
}

function cleanRoles(roles) {
    return Object.fromEntries(PAD_ROLES.map((role) => {
        const { button, action } = roles?.[role] || {};
        const copy = role === "home" ? null : copiedButton(action);

        return [role, {
            button: Number.isInteger(button) && button >= STANDARD_BUTTONS ? button : PAD_ROLE_DEFAULTS[role].button,
            action: roleActions(role).includes(action) || (copy !== null && copy < STANDARD_BUTTONS) ? action : PAD_ROLE_DEFAULTS[role].action,
        }];
    }));
}

function storeList(key, list) {
    try {
        window.localStorage.setItem(key, JSON.stringify(list));
    } catch {
        /* storage unavailable — the in-memory value still works */
    }
}

export function store(key, value) {
    try {
        window.localStorage.setItem(key, value ? "true" : "false");
    } catch {
        /* storage unavailable — the in-memory value still works */
    }
}

function update(next) {
    preferences = next;
    listeners.forEach((listener) => listener());
}

export function getHapticFeedback() {
    return preferences.hapticFeedback;
}

export function setHapticFeedback(enabled) {
    store(HAPTIC_KEY, enabled);
    update({ ...preferences, hapticFeedback: !!enabled });
}

export function getRumbleEnabled() {
    return preferences.rumble;
}

export function setRumbleEnabled(enabled) {
    store(RUMBLE_KEY, enabled);
    update({ ...preferences, rumble: !!enabled });
}

export function getRumbleStrength() {
    return preferences.rumbleStrength;
}

export function setInvisibleSticks(enabled) {
    store(INVISIBLE_STICKS_KEY, enabled);
    update({ ...preferences, invisibleSticks: !!enabled });
}

// UNE MANETTE ACTIVÉE OU NON (chantier 84) : désactivée, elle ne prend jamais de siège et n'envoie rien.
export function setPadEnabled(key, enabled) {
    const padsOff = enabled ? preferences.padsOff.filter((one) => one !== key) : [...new Set([...preferences.padsOff, key])];
    storeList(PADS_OFF_KEY, padsOff);
    update({ ...preferences, padsOff });
}

// L'ORDRE DES MANETTES (chantier 84) : `keys`, les manettes connues dans l'ordre voulu ; leurs numéros en découlent.
export function setPadOrder(keys) {
    storeList(PAD_ORDER_KEY, keys);
    update({ ...preferences, padOrder: [...keys] });
}

// LES NOMS BLUETOOTH DES MANETTES (`#949`) : la liste entière.
export function setPadNames(links) {
    storeList(PAD_NAMES_KEY, links);
    update({ ...preferences, padNames: [...links] });
}

// LA FAMILLE D'UNE MANETTE, reconnue à son nom (`Gamepad.id`) : ses étiquettes (libs/glyphs.js), et où sont ses lettres. Tout ce
// qu'on ne reconnaît pas se lit comme une Xbox.
export const padFamily = (pad) => {
    const id = pad?.id || "";

    if (/054c|sony|dualshock|dualsense|playstation/i.test(id)) {
        return "playstation";
    }

    return /057e|nintendo|switch|joy-?con|pro controller/i.test(id) ? "nintendo" : "xbox";
};

// OÙ EST SON A : ce qu'on en a dit, sinon ce que dit sa famille ; `null` pour une PlayStation, qui n'a pas de lettres.
export const padPlaceOfA = (pad) => {
    const family = padFamily(pad);

    return family === "playstation" ? null : preferences.padA[gamepadDeviceId(pad)] ?? (family === "nintendo" ? 1 : 0);
};

// SES LETTRES, du bouton 0 au bouton 3 (en bas, à droite, à gauche, en haut), ou `null`.
const LETTERS = [["A", "B", "X", "Y"], ["B", "A", "Y", "X"]];
export const padLetters = (pad) => LETTERS[padPlaceOfA(pad)] || null;

export function setPadPlaceOfA(deviceId, at) {
    const padA = { ...preferences.padA, [deviceId]: at };
    try {
        window.localStorage.setItem(PAD_A_KEY, JSON.stringify(padA));
    } catch {
        /* storage unavailable — the in-memory value still works */
    }
    update({ ...preferences, padA });
}

// HOME, M1 ET M2 D'UNE MANETTE (#105), par son identifiant : chaque rôle, `{ button, action }`.
export const padRolesOf = (deviceId) => preferences.padRoles[deviceId] || PAD_ROLE_DEFAULTS;

export function setPadRoles(deviceId, roles) {
    const padRoles = { ...preferences.padRoles, [deviceId]: cleanRoles(roles) };
    try {
        window.localStorage.setItem(PAD_ROLES_KEY, JSON.stringify(padRoles));
    } catch {
        /* storage unavailable — the in-memory value still works */
    }
    update({ ...preferences, padRoles });
}

// LES BOUTONS D'UNE MANETTE TELS QUE LA PAGE LES LIT — tout lecteur passe par ici, jamais par `pad.buttons` : les rôles y sont
// appliqués (#105). Le bouton d'un rôle se lit lâché — son action est celle de GameFlex (`padActionsPressed`), jamais celle du
// jeu ni d'une page — et, s'il recopie un bouton standard, ce bouton se lit enfoncé avec lui. Ainsi Home n'atteint pas le
// jeu sur les trois plateformes, et M1 est un second L3 partout, dans l'écoute d'une touche comprise.
//
// PAR PLACE, DANS LES PAGES COMME EN JEU (`#1032` ; le porteur, 2026-12-28 : « Dans l'application ça doit rester comme par
// défaut ») : le bouton du bas valide, celui de droite revient. En jeu, ses lettres mènent à celles de la console
// (engine/controllers/default-mapping.js).
const RELEASED = Object.freeze({ pressed: false, touched: false, value: 0 });
export function padButtons(pad) {
    const buttons = Array.from(pad?.buttons || []);
    const roles = Object.values(padRolesOf(gamepadDeviceId(pad))).filter(({ button }) => button !== null && button < buttons.length);

    if (!pad || !roles.length) {
        return buttons;
    }
    const read = [...buttons];
    roles.forEach(({ button }) => {
        read[button] = RELEASED;
    });
    roles.forEach(({ button, action }) => {
        const copy = copiedButton(action);
        const held = buttons[button];

        if (copy !== null && read[copy] && (held?.pressed || held?.value > 0)) {
            read[copy] = { pressed: read[copy].pressed || held.pressed, touched: read[copy].touched || held.touched, value: Math.max(read[copy].value || 0, held.value || 0) };
        }
    });

    return read;
}

// LES ACTIONS DE GAMEFLEX QUE CETTE MANETTE TIENT (#105) : celles des rôles dont le bouton est enfoncé — PlayShell.jsx les
// fait, à l'appui (libs/play.js, usePadActions).
export function padActionsPressed(pad) {
    const raw = pad?.buttons || [];

    return Object.values(padRolesOf(gamepadDeviceId(pad)))
        .filter(({ button, action }) => button !== null && copiedButton(action) === null && raw[button]?.pressed)
        .map(({ action }) => action);
}

export const getPadPreferences = () => ({ padOrder: preferences.padOrder, padsOff: preferences.padsOff, padNames: preferences.padNames });
export const onPadPreferences = (listener) => subscribe(listener);

// LES PRÉFÉRENCES, SUIVIES : le menu d'une partie, Réglages › Manettes et la manette à l'écran se redessinent
// quand l'un des deux endroits en change une — les sticks invisibles s'appliquent à la partie en cours, sans rechargement.
function subscribe(listener) {
    listeners.add(listener);

    return () => listeners.delete(listener);
}

export function useGamepadPreferences() {
    return useSyncExternalStore(subscribe, () => preferences);
}
