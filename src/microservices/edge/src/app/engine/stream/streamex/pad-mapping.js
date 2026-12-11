import { GLYPHS, glyphsOf } from "../../../libs/glyphs.js";
import { CONSOLE_GAMEPAD_ORDER } from "./controllers/index.js";

// LE MAPPAGE DES BOUTONS D'UN JEU PC (chantier 97). Le porteur, 2026-12-05 : « il faut qu'on choisit la disposition qu'on
// souhaite (Xbox, Nintendo Switch (switch 2) ou PlayStation (dualsense)) et ensuite on fait le mapping. Si une manette
// physique est déjà connecté alors on fait le mapping seulement. » Puis : « les options du selectbox doivent être les
// lettres et touches d'un clavier. On mappe la manette avec les touches du clavier. Les sticks avec la souris et les
// touches aussi. » Il se règle dans le préréglage du jeu (GameSettings.jsx) et se retient dans CE navigateur, par jeu.
//
// Le jeu voit toujours une manette Xbox 360 (pc_controller.go du kernel), et aussi le clavier et la souris du serveur X
// de la partie. Chaque bouton de la manette de la partie (son identifiant dans le profil : `cross`, `a`…) envoie un code :
//
//     gp:A, gp:Up…   un bouton de la Xbox (le profil, sans mappage) ;
//     KeyW, Space…   une touche du clavier (un KeyboardEvent.code, que streamex tape : CodeToKeysym, input.go) ;
//     mouse:1, :3, :2  un clic gauche, droit, du milieu ;
//     wheel:up, :down  un cran de molette ;
//     gp:None        rien.
//
// Le mappage change ce code dans le profil que la page reçoit (use-streamex-input.js) ; la manette dessinée et la
// manette physique passent toutes deux par le profil : un seul mappage vaut pour les deux. Ce que streamex ne lit pas tel
// quel (un clic, la molette, un stick qui bouge la souris ou tient des touches) se traduit dans la page, juste avant le
// fil (createPadTranslator).
//
// Rangé par manette de la partie (`xbox360`, `switch2`, `ps5`), dont les identifiants diffèrent ; seul ce qui diffère du
// défaut est retenu :
//
//     gameflex-edge-pad-map:<console>:<référence du jeu> → { <manette>: { <identifiant>: <code>,
//                                                                       stick-<l|r>: mouse | keys,
//                                                                       stick-<l|r>-<direction>: <touche>,
//                                                                       mouse-speed: slow | fast } }

// Les dispositions du préréglage (le réglage `controller` de la fiche Wine) → la manette de la partie, comme
// pcControllerPads du kernel.
export const PC_LAYOUT_PADS = { xbox: "xbox360", switch: "switch2", playstation: "ps5" };

// La famille de chaque manette de partie, qui nomme ses boutons (GLYPHS).
const PAD_FAMILIES = { xbox360: "xbox", switch2: "nintendo", ps5: "playstation" };

// Les boutons qui se mappent, par PLACE (le vocabulaire de GLYPHS : `a` au sud, `b` à l'est, `x` à l'ouest, `y` au nord),
// avec leur rang dans l'ordre standard d'une manette du navigateur. La croix aussi : un jeu PC se joue souvent aux
// flèches.
//
// LES MÊMES SEIZE SUR LES TROIS MANETTES (#879 ; le porteur, 2026-12-07 : « Le bouton PS de la PS5 ne sert à rien, il
// fait office de home comme les autres manettes »). Le Guide, le Home ou le PS (le rang 16) ouvre le menu de la partie
// par défaut (#880, #105) et n'est pas une touche du jeu : ni ligne à mapper, ni cible. Exportées pour ce que recopie un bouton Home, M1 ou M2
// (#105, bricks/PadButtonsSection.jsx).
export const PLACES = [["a", 0], ["b", 1], ["x", 2], ["y", 3], ["l1", 4], ["r1", 5], ["l2", 6], ["r2", 7], ["select", 8], ["start", 9], ["l3", 10], ["r3", 11],
    ["up", 12], ["down", 13], ["left", 14], ["right", 15]];

// Les directions de la croix et des sticks, dessinées.
export const ARROWS = { up: "↑", down: "↓", left: "←", right: "→" };
export const DIRECTIONS = Object.keys(ARROWS);

// Le bouton de la Xbox à chaque place : ce que le jeu reçoit.
const XBOX_CODES = { a: "gp:A", b: "gp:B", x: "gp:X", y: "gp:Y", l1: "gp:L1", r1: "gp:R1", l2: "gp:L2", r2: "gp:R2", select: "gp:Select", start: "gp:Start",
    l3: "gp:L3", r3: "gp:R3", up: "gp:Up", down: "gp:Down", left: "gp:Left", right: "gp:Right" };

// L'identifiant du profil à chaque place de la manette DESSINÉE. La DualSense et la Switch suivent la place de leurs
// boutons ; la Switch dessine A à l'est et B au sud (NintendoSwitch.jsx), quand CONSOLE_GAMEPAD_ORDER, qui suit la place
// d'un bouton physique, met `a` au sud. La Xbox dessinée (le gabarit `xbox` de presets.js, partagé par toutes les
// Xbox) pose ses lettres aux places de la Switch : chaque bouton y est nommé par son identifiant, sa lettre, qui reste
// juste.
const DPAD = { up: "dup", down: "ddown", left: "dleft", right: "dright" };
const DRAWN = {
    xbox360: { a: "a", b: "b", x: "x", y: "y", l1: "l", r1: "r", l2: "zl", r2: "zr", select: "minus", start: "plus", l3: "lstick", r3: "rstick", ...DPAD },
    switch2: { a: "b", b: "a", x: "y", y: "x", l1: "l", r1: "r", l2: "zl", r2: "zr", select: "minus", start: "plus", l3: "lstick", r3: "rstick", ...DPAD },
    ps5: { a: "cross", b: "circle", x: "square", y: "triangle", l1: "l1", r1: "r1", l2: "l2", r2: "r2", select: "select", start: "start", l3: "l3", r3: "r3", ...DPAD },
};

// Ce que chaque identifiant envoie sans mappage (les profils du kernel, profiles/*.json) : sur la Xbox et la DualSense,
// le bouton de la Xbox à la même place ; sur la Switch, celui de la même lettre (switch.json a les identifiants et les
// codes de xbox.json).
const PROFILE_CODES = Object.fromEntries(["xbox360", "ps5"].flatMap((pad) => Object.entries(DRAWN[pad]).map(([place, id]) => [id, XBOX_CODES[place]])));

// Les diagonales de la croix dessinée : chacune tient ses deux directions, mappées ou non.
const DIAGONALS = { upleft: ["dup", "dleft"], upright: ["dup", "dright"], downleft: ["ddown", "dleft"], downright: ["ddown", "dright"] };

// « Aucun » : un code qu'aucune manette de streamex ne connaît ; la page ne l'envoie pas.
export const NO_BUTTON = "gp:None";

// CE QU'UN BOUTON PEUT ENVOYER, par groupe.
//
// Un bouton de la Xbox, ou une direction de sa croix.
export const PAD_TARGETS = PLACES.map(([place]) => ({ code: XBOX_CODES[place], label: GLYPHS.xbox[place] || ARROWS[place] }));

// Une touche du clavier : celles que streamex sait taper (CodeToKeysym, internal/input/input.go), nommées comme sur un
// clavier américain — celui du serveur X de la partie, donc celui que le jeu nomme dans ses propres réglages. Les touches
// à nom (`named`) se traduisent (gear.keys) ; les autres s'écrivent telles quelles.
const NAMED_KEYS = ["Space", "Enter", "Escape", "Tab", "Backspace", "ShiftLeft", "ShiftRight", "ControlLeft", "ControlRight", "AltLeft", "AltRight",
    "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Insert", "Delete", "Home", "End", "PageUp", "PageDown"];
const SYMBOL_KEYS = { Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Backslash: "\\", Semicolon: ";", Quote: "'", Backquote: "`", Comma: ",", Period: ".", Slash: "/" };
export const KEY_TARGETS = [
    ...NAMED_KEYS.map((code) => ({ code, named: true })),
    ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map((letter) => ({ code: `Key${letter}`, label: letter })),
    ..."1234567890".split("").map((digit) => ({ code: `Digit${digit}`, label: digit })),
    ...Array.from({ length: 12 }, (_, index) => ({ code: `F${index + 1}`, label: `F${index + 1}` })),
    ...Object.entries(SYMBOL_KEYS).map(([code, label]) => ({ code, label })),
];

// La souris : ses clics et sa molette (gear.mouse).
export const MOUSE_TARGETS = [{ code: "mouse:1", name: "left" }, { code: "mouse:3", name: "right" }, { code: "mouse:2", name: "middle" },
    { code: "wheel:up", name: "wheelUp" }, { code: "wheel:down", name: "wheelDown" }];

// Les boutons à mapper d'une manette de partie, `[{id, label, fallback, dpad}]` : leur nom sur la manette qu'on tient —
// la physique quand une est branchée (`family`, son genre : libs/glyphs.js `padKind`), à la place où la page la lit ; sinon la
// manette dessinée —, l'identifiant du profil, et le code qu'il envoie sans mappage.
export function padButtonsOf(pad, family = null) {
    const order = CONSOLE_GAMEPAD_ORDER[pad] || [];

    return PLACES.map(([place, index]) => {
        const id = family ? order[index] : DRAWN[pad]?.[place];

        return id ? { id, label: glyphsOf(family || PAD_FAMILIES[pad])[place] || ARROWS[place], fallback: PROFILE_CODES[id], dpad: place in ARROWS } : null;
    }).filter(Boolean);
}

// LES STICKS : la manette (le défaut), la souris, ou quatre touches. Les touches par défaut : W A S D à gauche, les
// flèches à droite.
export const STICKS = ["l", "r"];
export const STICK_MODES = ["pad", "mouse", "keys"];
const STICK_KEYS = { l: { up: "KeyW", down: "KeyS", left: "KeyA", right: "KeyD" }, r: { up: "ArrowUp", down: "ArrowDown", left: "ArrowLeft", right: "ArrowRight" } };
export const stickModeOf = (mapping, stick) => mapping[`stick-${stick}`] || "pad";
export const stickKeyOf = (mapping, stick, direction) => mapping[`stick-${stick}-${direction}`] || STICK_KEYS[stick][direction];
export const stickKeyFallback = (stick, direction) => STICK_KEYS[stick][direction];

// LA VITESSE DE LA SOURIS menée par un stick, en points par seconde, stick poussé à fond.
export const MOUSE_SPEEDS = { slow: 500, normal: 1000, fast: 2000 };
export const mouseSpeedOf = (mapping) => (mapping["mouse-speed"] in MOUSE_SPEEDS ? mapping["mouse-speed"] : "normal");

const MAPPING_KEY = (consoleId, reference) => `gameflex-edge-pad-map:${consoleId}:${reference}`;

const mappingsOf = (consoleId, reference) => {
    try {
        return JSON.parse(localStorage.getItem(MAPPING_KEY(consoleId, reference)) || "{}") || {};
    } catch {
        return {};
    }
};

// Le mappage d'un jeu pour une manette de partie : `{ <identifiant>: <code>, stick-…, mouse-speed }`, vide quand rien
// n'a changé.
export const padMappingOf = (consoleId, reference, pad) => mappingsOf(consoleId, reference)[pad] || {};

export function savePadMapping(consoleId, reference, pad, mapping) {
    const all = { ...mappingsOf(consoleId, reference), [pad]: mapping };

    if (!Object.keys(mapping).length) {
        delete all[pad];
    }
    try {
        if (Object.keys(all).length) {
            localStorage.setItem(MAPPING_KEY(consoleId, reference), JSON.stringify(all));
        } else {
            localStorage.removeItem(MAPPING_KEY(consoleId, reference));
        }
    } catch {
        // Sans stockage, rien n'est retenu : le jeu garde ses boutons.
    }
}

// Un choix changé (un bouton, un stick, une direction, la vitesse) : retenu s'il diffère du défaut, oublié s'il y revient.
export function withChoice(mapping, key, value, fallback) {
    const next = { ...mapping };

    if (value === fallback) {
        delete next[key];
    } else {
        next[key] = value;
    }

    return next;
}

// LA MANETTE DESSINÉE D'UN JEU PC OU STEAM, sans ce qui n'est pas une touche du jeu (#879) : ni le PS de la DualSense,
// ni le Guide du profil de la Xbox 360 (`home`, que son gabarit ne dessine pas), retirés du profil que les manettes
// reçoivent ; ni le pavé tactile de la DualSense (le porteur : « Le touchpad on retire car aucun jeu ne l'utilise »), que
// la manette ne dessine pas (`touchpad`, PlayStation4.jsx). Les profils du kernel restent ceux des consoles : la PS5 et
// la Xbox émulées gardent leurs boutons.
const NOT_GAME_KEYS = new Set(["ps", "home"]);
export const gameKeysOf = (buttons) => buttons.filter((button) => !NOT_GAME_KEYS.has(button.id));

// LES CONSOLES DONT LE JEU LIT AUSSI UN CLAVIER ET UNE SOURIS : un jeu PC, et un jeu Steam. Défini ici une fois, pour
// les deux choses qui en découlent :
//   - le mode souris du menu de la partie (le porteur, 2026-12-06 : « Pour les jeux Steam il faut aussi le mode souris
//     et texte » ; « Écrire un texte » est déjà là pour toute console streamex), lu par `extraProps.mouseMode`
//     (use-streamex-input.js) ;
//   - le mappage des boutons du préréglage (GameSettings.jsx ; « Dans préréglage de jeux steam tu as oublié le mappage
//     des touches pour manette comme pour pc windows »). Un jeu Steam n'a pas de disposition à choisir : sa partie
//     dessine toujours la Xbox 360 (SessionPad, pc_controller.go du kernel).
export const KEYBOARD_MOUSE_CONSOLES = new Set(["pc", "steam"]);

// LE MODE SOURIS du menu de la partie (le porteur, 2026-12-05 : « le stick droit bouge la souris ») : par-dessus le
// mappage du jeu, le temps qu'il est allumé. Les clics sur les clics des sticks (le porteur, 2026-12-07, #878 : « R3 =
// clique gauche, L3 = clique droite » ; « à retirer R2 et L2 qui font déjà les cliques de la souris ») : les gâchettes
// gardent ce que le jeu en fait, L3 et R3 perdent leur clic de stick tant que le mode est allumé. Les clics des sticks
// ont le même identifiant sur la manette dessinée et sur la physique (CONSOLE_GAMEPAD_ORDER).
export function withMouseMode(mapping, pad) {
    const drawn = DRAWN[pad] || DRAWN.xbox360;

    return { ...mapping, [drawn.r3]: "mouse:1", [drawn.l3]: "mouse:3", "stick-r": "mouse" };
}

// Le profil que la page reçoit, chaque bouton mappé à son code ; une diagonale de la croix tient ses deux directions
// (`code+code`) dès que l'une est mappée.
export function mappedProfile(buttons, mapping) {
    const codeOf = (id) => mapping[id] || buttons.find((button) => button.id === id)?.key || NO_BUTTON;

    return buttons.map((button) => {
        if (mapping[button.id]) {
            return { ...button, key: mapping[button.id] };
        }
        const parts = DIAGONALS[button.id];

        return parts && parts.some((id) => mapping[id]) ? { ...button, key: parts.map(codeOf).join("+") } : button;
    });
}

// LA TRADUCTION, juste avant le fil (use-streamex-input.js `sendInput`) : ce que streamex ne lit pas tel quel.
//
//   - un appui (`kd`/`ku`) : chaque code d'un `a+b` à part ; un clic en `md`/`mu` ; un cran de molette en `ms` ; « Aucun »
//     n'envoie rien ; un bouton de la Xbox ou une touche passent tels quels (streamex range une touche au clavier de la
//     partie, la manette tenue ou pas) ;
//   - un stick (`st`) en mode souris : tant qu'il est poussé, un déplacement (`mr`) à chaque pas, à la vitesse choisie,
//     plus vite plus il est poussé ;
//   - un stick en mode touches : ses directions tenues comme des touches, appuyées au-delà de 35 %, lâchées en deçà de
//     15 % — l'hystérésis de streamex (Injector.Stick), qui évite qu'une touche batte sur un stick qui tremble.
//
// Le numéro d'une manette (`#n|`, withPad) suit son appui.
const PRESS = /^(#\d+\|)?(kd|ku),(.+)$/;
const STICK = /^(#\d+\|)?st,([lr]),(-?\d+),(-?\d+)$/;
const KEY_PRESS = 350;
const KEY_RELEASE = 150;
const MOUSE_DEADZONE = 0.15;
const MOUSE_STEP_MS = 16;

export function createPadTranslator(send, now = () => performance.now()) {
    let mapping = {};
    // Ce qui est tenu, pour tout lâcher quand le mappage change : `#n|code` des appuis ; par stick, direction → code.
    const pressed = new Set();
    const stickKeys = new Map();
    // Les sticks en mode souris, poussés : `#n|l` → [x, y].
    const deflections = new Map();
    const pads = new Set([""]);
    let timer = null;
    let last = 0;
    let rest = [0, 0];

    const press = (pad, code, down, options) => {
        for (const part of code.split("+")) {
            if (part === NO_BUTTON) {
                continue;
            }
            if (down) {
                pressed.add(pad + part);
            } else {
                pressed.delete(pad + part);
            }
            if (part.startsWith("mouse:")) {
                send(`${down ? "md" : "mu"},${part.slice(6)}`, options);
            } else if (part.startsWith("wheel:")) {
                if (down) {
                    send(`ms,${part === "wheel:up" ? 1 : -1}`, options);
                }
            } else {
                send(`${pad}${down ? "kd" : "ku"},${part}`, options);
            }
        }
    };

    const step = () => {
        const at = now();
        const seconds = Math.min(0.1, (at - last) / 1000);
        last = at;
        const speed = MOUSE_SPEEDS[mouseSpeedOf(mapping)];
        let [x, y] = rest;
        for (const [dx, dy] of deflections.values()) {
            const length = Math.hypot(dx, dy) / 1000;
            const push = Math.min(1, (length - MOUSE_DEADZONE) / (1 - MOUSE_DEADZONE)) ** 2 * speed * seconds / (length * 1000);
            x += dx * push;
            y += dy * push;
        }
        const move = [Math.trunc(x), Math.trunc(y)];
        rest = [x - move[0], y - move[1]];
        if (move[0] || move[1]) {
            send(`mr,${move[0]},${move[1]}`);
        }
    };

    const moveMouse = (pad, stick, x, y) => {
        if (Math.hypot(x, y) / 1000 > MOUSE_DEADZONE) {
            deflections.set(pad + stick, [x, y]);
        } else {
            deflections.delete(pad + stick);
        }
        if (deflections.size && !timer) {
            last = now();
            timer = setInterval(step, MOUSE_STEP_MS);
        } else if (!deflections.size && timer) {
            clearInterval(timer);
            timer = null;
            rest = [0, 0];
        }
    };

    const holdKeys = (pad, stick, x, y) => {
        const held = stickKeys.get(pad + stick) || new Map();
        const next = new Map();
        for (const [direction, push] of [["left", -x], ["right", x], ["up", -y], ["down", y]]) {
            if (push > KEY_PRESS || (held.has(direction) && push > KEY_RELEASE)) {
                next.set(direction, held.get(direction) || stickKeyOf(mapping, stick, direction));
            }
        }
        for (const [direction, code] of held) {
            if (!next.has(direction)) {
                press(pad, code, false, { ordered: true });
            }
        }
        for (const [direction, code] of next) {
            if (!held.has(direction)) {
                press(pad, code, true, { ordered: true });
            }
        }
        stickKeys.set(pad + stick, next);
    };

    // Tout lâcher : les appuis tenus, les touches des sticks, la souris qui glisse.
    const reset = () => {
        for (const entry of [...pressed]) {
            const [, pad = "", code] = /^(#\d+\|)?(.+)$/.exec(entry);
            press(pad, code, false, { ordered: true });
        }
        for (const [id, held] of stickKeys) {
            for (const code of held.values()) {
                press(id.slice(0, -1), code, false, { ordered: true });
            }
        }
        stickKeys.clear();
        deflections.clear();
        clearInterval(timer);
        timer = null;
        rest = [0, 0];
    };

    return {
        // Un nouveau mappage : ce qui était tenu se lâche, et un stick qui quitte la manette y revient au centre.
        configure(next) {
            reset();
            mapping = next || {};
            for (const pad of pads) {
                for (const stick of STICKS) {
                    if (stickModeOf(mapping, stick) !== "pad") {
                        send(`${pad}st,${stick},0,0`);
                    }
                }
            }
        },
        send(payload, options) {
            const stick = STICK.exec(payload);
            if (stick) {
                const [, pad = "", which, x, y] = stick;
                pads.add(pad);
                const mode = stickModeOf(mapping, which);
                if (mode === "mouse") {
                    return moveMouse(pad, which, Number(x), Number(y));
                }
                if (mode === "keys") {
                    return holdKeys(pad, which, Number(x), Number(y));
                }

                return send(payload, options);
            }
            const button = PRESS.exec(payload);
            if (button) {
                const [, pad = "", verb, code] = button;

                return press(pad, code, verb === "kd", options);
            }

            return send(payload, options);
        },
        reset,
    };
}
