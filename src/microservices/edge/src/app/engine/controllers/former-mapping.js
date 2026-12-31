// LES TOUCHES ENREGISTRÉES AVANT LA 1.0.0 (chantier 112, `#1032`) — la seule trace des anciennes tables : elle les convertit.
//
// Jusqu'à la 0.24, le bouton « Auto » (et, un temps, chaque manette branchée) enregistrait sur le compte la table par défaut
// entière, pour les quatorze manettes virtuelles. Ces lignes ne disent rien que la manette ne fasse déjà ; gardées, elles
// l'empêcheraient de s'adapter à la console. Une touche égale à l'ancienne table s'oublie donc ; une touche réglée à la main
// reste, sous le nom que son bouton porte maintenant. Ce qui s'enregistre depuis porte sa version (`v`) et se lit tel quel.
const DIAMOND = { "0": "B", "1": "A", "2": "Y", "3": "X", "4": "L", "5": "R", "8": "SELECT", "9": "START" };
const PLAYSTATION = { "0": "CROSS", "1": "CIRCLE", "2": "SQUARE", "3": "TRIANGLE", "4": "L1", "5": "R1", "6": "L2", "7": "R2", "8": "SELECT", "9": "START", "10": "L3", "11": "R3", "16": "PS" };
const DPAD = { "12": "DPAD_UP", "13": "DPAD_DOWN", "14": "DPAD_LEFT", "15": "DPAD_RIGHT", "12+14": "DPAD_UP_LEFT", "12+15": "DPAD_UP_RIGHT", "13+14": "DPAD_DOWN_LEFT", "13+15": "DPAD_DOWN_RIGHT" };
const ABXY = { "0": "A", "1": "B", "2": "X", "3": "Y" };
const FORMER = {
    default: DIAMOND, nes: DIAMOND, snes: DIAMOND, gba: DIAMOND, genesis: DIAMOND,
    ps1: PLAYSTATION, dualshock: PLAYSTATION, dualshock3: PLAYSTATION,
    dualsense: { ...PLAYSTATION, "8": "SHARE", "9": "OPTIONS", "17": "TOUCHPAD" },
    psp: { ...PLAYSTATION, "4": "L", "5": "R" },
    n64: { "0": "B", "1": "A", "4": "L", "5": "R", "6": "L2", "9": "START" },
    joycon: { ...ABXY, "4": "L", "5": "R", "6": "ZL", "7": "ZR", "8": "SELECT", "9": "START", "10": "L3", "11": "R3" },
    gamecube: { ...ABXY, "4": "L", "5": "R", "7": "Z", "9": "START" },
    xbox: { ...ABXY, "4": "LB", "5": "RB", "6": "LT", "7": "RT", "8": "BACK", "9": "START", "10": "L3", "11": "R3" },
};

// CE QU'UN NOM D'AVANT FAISAIT, sous celui d'aujourd'hui : la Mega Drive nommait ses boutons par ceux de libretro (son A
// s'appelait Y), et le A de la N64 ne faisait rien, son B faisait A.
const RENAMED = {
    genesis: { Y: "A", A: "C", L: "X", X: "Y", R: "Z", SELECT: "MODE" },
    n64: { B: "A", A: null },
    joycon: { SELECT: "MINUS", START: "PLUS" },
    xbox: { BACK: "SELECT", L3: "LS", R3: "RS" },
};

// L'ÉCHANGE A/B ET X/Y (`#920`), qu'une manette portait dans ce navigateur : ses touches s'enregistraient échangées. Il ne
// vaut plus que pour les relire.
const SWAPPED = ["1", "0", "3", "2"];
const swappedHere = (deviceId) => {
    try {
        return JSON.parse(window.localStorage.getItem("gameflex_pads_swapped") || "[]").includes(deviceId);
    } catch {
        return false;
    }
};

export const MAPPING_VERSION = "2";

// La correspondance enregistrée (`stored`) d'un appareil, telle qu'elle vaut aujourd'hui.
export function currentMapping(stored, controllerName, deviceId) {
    const { v, ...entries } = stored || {};

    if (v === MAPPING_VERSION) {
        return entries;
    }
    const former = { ...(FORMER[controllerName] || DIAMOND), ...DPAD };
    const renamed = RENAMED[controllerName] || {};
    const swapped = swappedHere(deviceId);

    return Object.fromEntries(Object.entries(entries).filter(([input, name]) => name && former[input] !== name)
        .map(([input, name]) => [swapped ? input.split("+").map((code) => SWAPPED[code] ?? code).join("+") : input, name in renamed ? renamed[name] : name])
        .filter(([, name]) => name));
}

// LA DISPOSITION DE LA MEGA DRIVE ENREGISTRÉE AVANT (`L` et `R` y dessinaient X et Z) : chaque bouton garde la place où le
// joueur l'avait mis, sous son nouveau nom.
export function currentLayout(layout, controllerName) {
    const former = controllerName === "genesis" && Array.isArray(layout) && layout.some((button) => button?.name === "L");

    return former ? layout.map((button) => ({ ...button, name: RENAMED.genesis[button.name] || button.name })) : layout;
}
