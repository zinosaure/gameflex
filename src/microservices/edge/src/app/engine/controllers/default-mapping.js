// CE QUE FAIT CHAQUE BOUTON D'UNE MANETTE PHYSIQUE, SANS RIEN RÉGLER (chantier 112, `#1032`) — des données et des fonctions
// pures, sans aucun import. Une seule table pour tout le monde : une partie (engine/libs/key-mapping.js), Réglages › Manettes
// et le menu d'une partie, qui la montrent, et le clavier. Elle remplace trois tables qui ne
// disaient pas la même chose (celle du rétro par console, celle de streamex par manette, celle du bouton « Auto »).
//
// LA MANETTE S'ADAPTE À LA CONSOLE ET AU PC (le porteur, 2026-12-28 : « il faut qu'au lieu de swap A/B X/Y on fasse en sorte
// que ça s'adapte à la console/PC. Manette Nintendo Switch et Xbox ») : A FAIT A, B fait B, X fait X, Y fait Y. Le
// navigateur ne donne que la place d'un bouton (0 en bas, 1 à droite, 2 à gauche, 3 en haut) ; une manette Xbox a son A en
// bas, une Nintendo son A à droite. Ses lettres (`letters`, engine/libs/gamepad-preferences.js `padLetters`) disent laquelle
// est où, et sur une console qui a ces lettres (LETTERS), chacune mène à la sienne. Partout ailleurs, et pour une manette
// PlayStation, qui n'a pas de lettres, c'est la place du bouton qui compte (PLACES).
//
// Les noms sont ceux des boutons de la manette virtuelle (engine/controllers/presets.js) — les lettres de la console —, plus
// ceux de libretro que rien ne dessine (les tirs automatiques X et Y de la NES, `L2`…).

// Une touche réglée sur ce nom ouvre le menu de la partie (`#946`, engine/libs/key-mapping.js) : pas un bouton du jeu.
export const MENU_BUTTON = "HOME";

// La croix, et ses diagonales : deux directions tenues (un accord, « 12+15 »).
const DPAD = {
    "12": "DPAD_UP", "13": "DPAD_DOWN", "14": "DPAD_LEFT", "15": "DPAD_RIGHT",
    "12+14": "DPAD_UP_LEFT", "12+15": "DPAD_UP_RIGHT", "13+14": "DPAD_DOWN_LEFT", "13+15": "DPAD_DOWN_RIGHT",
};
const PLAYSTATION = {
    "0": "CROSS", "1": "CIRCLE", "2": "SQUARE", "3": "TRIANGLE", "4": "L1", "5": "R1", "6": "L2", "7": "R2",
    "8": "SELECT", "9": "START", "10": "L3", "11": "R3",
};

// PAR PLACE, une table par manette virtuelle. Le bouton Home (16) n'y est pas : il ouvre le menu de la partie (#880, #105).
const PLACES = {
    default: { "0": "B", "1": "A", "2": "Y", "3": "X", "4": "L", "5": "R", "6": "L2", "7": "R2", "8": "SELECT", "9": "START" },
    // X et Y : les tirs automatiques de A et de B ; L, R et R2 : la face d'une disquette, la pièce d'une borne (fceumm).
    nes: { "0": "B", "1": "A", "2": "Y", "3": "X", "4": "L", "5": "R", "7": "R2", "8": "SELECT", "9": "START" },
    snes: { "0": "B", "1": "A", "2": "Y", "3": "X", "4": "L", "5": "R", "8": "SELECT", "9": "START" },
    gba: { "0": "B", "1": "A", "2": "Y", "3": "X", "4": "L", "5": "R", "6": "L2", "7": "R2", "8": "SELECT", "9": "START" },
    // Le Z est dessiné sous le nom L2 (presets.js).
    n64: { "0": "A", "2": "B", "4": "L", "5": "R", "6": "L2", "9": "START" },
    // Autour du gros A de la GameCube : B à sa gauche, X à sa droite, Y au-dessus.
    gamecube: { "0": "A", "1": "X", "2": "B", "3": "Y", "5": "Z", "6": "L", "7": "R", "9": "START" },
    wii: { "0": "B", "1": "A", "2": "2", "3": "1", "7": "SHAKE", "8": "MINUS", "9": "PLUS" },
    joycon: { "0": "A", "1": "B", "2": "X", "3": "Y", "4": "L", "5": "R", "6": "ZL", "7": "ZR", "8": "MINUS", "9": "PLUS", "10": "L3", "11": "R3" },
    xbox: { "0": "A", "1": "B", "2": "X", "3": "Y", "4": "LB", "5": "RB", "6": "LT", "7": "RT", "8": "SELECT", "9": "START", "10": "LS", "11": "RS" },
    dreamcast: { "0": "A", "1": "B", "2": "X", "3": "Y", "6": "L", "7": "R", "9": "START" },
    saturn: { "0": "A", "1": "B", "2": "X", "3": "Y", "4": "Z", "5": "C", "6": "L", "7": "R", "9": "START" },
    genesis: { "0": "B", "1": "C", "2": "A", "3": "Y", "4": "X", "5": "Z", "8": "MODE", "9": "START" },
    sms: { "0": "1", "1": "2", "9": "START" },
    ngp: { "0": "A", "1": "B", "9": "OPTION" },
    neogeo: { "0": "A", "1": "B", "2": "C", "3": "D", "8": "SELECT", "9": "START" },
    pce: { "0": "II", "1": "I", "2": "III", "3": "IV", "4": "V", "5": "VI", "8": "SELECT", "9": "RUN" },
    ps1: PLAYSTATION,
    dualshock: PLAYSTATION,
    dualshock3: PLAYSTATION,
    // 17 : le clic du pavé tactile.
    dualsense: { ...PLAYSTATION, "8": "SHARE", "9": "OPTIONS", "17": "TOUCHPAD" },
    psp: { "0": "CROSS", "1": "CIRCLE", "2": "SQUARE", "3": "TRIANGLE", "4": "L", "5": "R", "8": "SELECT", "9": "START" },
};

// PAR LETTRE : celles que porte la façade de chaque console. La Mega Drive a un C parmi elles, la PC Engine des chiffres :
// elles gardent la place des boutons.
const LETTERS = { nes: "AB", gba: "AB", ngp: "AB", neogeo: "AB", n64: "AB", wii: "AB", snes: "ABXY", gamecube: "ABXY", joycon: "ABXY", xbox: "ABXY", dreamcast: "ABXY", saturn: "ABXY" };

// UN JEU PC OU STEAM ENTEND TOUJOURS UNE MANETTE XBOX, quel que soit le dessin choisi : sur celui de la DualSense, ✕ envoie A,
// ○ envoie B, □ envoie X, △ envoie Y (stream/streamex/controllers/profile-buttons.js, drawnButtons).
const PC_LETTERS = { dualsense: { A: "CROSS", B: "CIRCLE", X: "SQUARE", Y: "TRIANGLE" } };

const byLetter = (controllerName, pc) => (pc && PC_LETTERS[controllerName])
    || Object.fromEntries([...(LETTERS[controllerName] || "")].map((letter) => [letter, letter]));

const tables = new Map();

// La table d'une manette physique vers une manette virtuelle, `{ <bouton>: <nom> }`. `letters` : ses lettres, du bouton 0 au
// bouton 3, ou null ; `pc` : un jeu PC ou Steam. La même demande rend le même objet.
export function defaultMapping(controllerName, letters = null, { pc = false } = {}) {
    const key = `${controllerName}:${(letters || []).join("")}:${pc}`;

    if (!tables.has(key)) {
        const table = { ...(PLACES[controllerName] || PLACES.default), ...DPAD };
        const named = byLetter(controllerName, pc);
        (letters || []).forEach((letter, index) => {
            if (named[letter]) {
                table[index] = named[letter];
            }
        });
        tables.set(key, table);
    }

    return tables.get(key);
}

// LE CLAVIER EST UNE MANETTE : chaque touche tient la place d'un bouton, et ses lettres sont celles d'une Nintendo (X en
// bas, B ; Z à droite, A ; S à gauche, Y ; A en haut, X).
const KEYS = {
    KeyX: 0, KeyZ: 1, KeyS: 2, KeyA: 3, KeyQ: 4, KeyW: 5, KeyE: 6, KeyR: 7, ShiftRight: 8, Enter: 9,
    ArrowUp: 12, ArrowDown: 13, ArrowLeft: 14, ArrowRight: 15,
};
const KEYBOARD_LETTERS = ["B", "A", "Y", "X"];
const keyboards = new Map();

export function defaultKeyboardMapping(controllerName) {
    if (!keyboards.has(controllerName)) {
        const table = defaultMapping(controllerName, KEYBOARD_LETTERS);
        keyboards.set(controllerName, Object.fromEntries(Object.entries(KEYS).map(([code, index]) => [code, table[index]]).filter(([, name]) => name)));
    }

    return keyboards.get(controllerName);
}

// CE QU'UNE MANETTE FAIT VRAIMENT : ce qui a été réglé à la main (`saved`), et la table pour le reste. Un bouton réglé quitte
// son ancien rôle, un rôle réglé quitte son ancien bouton. Retenu : une partie le demande à chaque image.
const effective = new WeakMap();

export function effectiveMapping(saved, table) {
    if (!saved || Object.keys(saved).length === 0) {
        return table;
    }
    const known = effective.get(saved) || new Map();

    if (!known.has(table)) {
        const given = new Set(Object.values(saved));
        known.set(table, { ...Object.fromEntries(Object.entries(table).filter(([input, name]) => !(input in saved) && !given.has(name))), ...saved });
        effective.set(saved, known);
    }

    return known.get(table);
}
