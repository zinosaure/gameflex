import { useEffect, useState } from "react";

import { padFamily, padLetters } from "../engine/libs/gamepad-preferences.js";

// LES TOUCHES DE CHAQUE ENTRÉE (le porteur, 2026-11-12) : chaque geste nommé par la touche
// de la DERNIÈRE entrée utilisée : la famille de la manette (par son `Gamepad.id`), ou le
// clavier — le clavier à l'écran (Keyboard.jsx). Le panneau des
// raccourcis qui les listait est supprimé (`#894`).
//
// LA TABLE, définie une fois. Les gestes sont ceux de libs/input.js : `a` (sud),
// `b` (est), `x` (ouest), `y` (nord), `l2`, `r2`, `select`, `start`. Des formes ou du
// texte simples, jamais un logo de marque. Ses formes ne s'affichent jamais telles quelles : bricks/Glyphs.jsx en fait des icônes.
//
//   famille       reconnue par l'id                          a   b   x   y   l2  r2  select  start    home
//   ───────────   ────────────────────────────────────────   ──  ──  ──  ──  ──  ──  ──────  ───────  ─────
//   playstation   054c, Sony, DualShock, DualSense,          ✕   ○   □   △   L2  R2  Create  Options  PS
//                 PlayStation
//   nintendo      057e, Nintendo, Switch, Joy-Con, Pro       B   A   Y   X   ZL  ZR  −       +        Home
//                 Controller — les étiquettes Nintendo, PAR
//                 POSITION : au sud, B ; à l'est, A
//   xbox          tout le reste (XInput, Xbox, inconnue)     A   B   X   Y   LT  RT  View    Menu     Guide
//   keyboard      une touche du clavier                      Entrée, Échap, X, Y, Q, E, M, S (pas de home)
//
// `home` ne sert qu'au menu d'une partie : Home l'ouvre par défaut (#880, #105 : engine/libs/gamepad-preferences.js).
//
// UNE MANETTE DONT LE A N'EST PAS OÙ SA FAMILLE LE MET (chantier 112 : `padPlaceOfA`, engine/libs/gamepad-preferences.js) garde
// les étiquettes de sa famille, ses lettres à leurs vraies places : son genre (`padKind`) les porte après « : ». `glyphsOf` est la
// seule façon de les lire : `GLYPHS[genre]` les ignorerait.

// `l1`, `r1`, `l3`, `r3` (les gâchettes hautes et le clic des sticks) : pour les touches et les rôles d'une manette
// (bricks/KeyMapping.jsx, PadButtonsSection.jsx), qui nomment tous ses boutons (PLACES).
export const GLYPHS = {
    playstation: { a: "✕", b: "○", x: "□", y: "△", l1: "L1", r1: "R1", l2: "L2", r2: "R2", select: "Create", start: "Options", l3: "L3", r3: "R3", home: "PS" },
    nintendo: { a: "B", b: "A", x: "Y", y: "X", l1: "L", r1: "R", l2: "ZL", r2: "ZR", select: "−", start: "+", l3: "LS", r3: "RS", home: "Home" },
    xbox: { a: "A", b: "B", x: "X", y: "Y", l1: "LB", r1: "RB", l2: "LT", r2: "RT", select: "View", start: "Menu", l3: "LS", r3: "RS", home: "Guide" },
    keyboard: { a: "Entrée", b: "Échap", x: "X", y: "Y", l2: "Q", r2: "E", select: "M", start: "S" },
};

// LES BOUTONS D'UNE MANETTE BRANCHÉE, par PLACE (le vocabulaire de GLYPHS : `a` au sud, `b` à l'est, `x` à l'ouest, `y` au nord),
// avec leur rang dans l'ordre standard d'une manette du navigateur. Le Guide, le Home ou le PS (le rang 16) n'y est pas : il
// ouvre le menu de la partie (#880, #105).
export const PLACES = [["a", 0], ["b", 1], ["x", 2], ["y", 3], ["l1", 4], ["r1", 5], ["l2", 6], ["r2", 7], ["select", 8], ["start", 9], ["l3", 10], ["r3", 11],
    ["up", 12], ["down", 13], ["left", 14], ["right", 15]];

// Les directions de la croix.
export const ARROWS = { up: "↑", down: "↓", left: "←", right: "→" };

// CES FORMES, EN ICÔNES (`#1083`) : le caractère, chaque appareil le dessine à sa façon, petit et maigre. Celles de la manette dessinée, qui les
// prend ici (libs/pad-look.jsx) ; `name` : ce qu'un lecteur d'écran en dit (`gamepads.symbols`).
export const SYMBOLS = {
    "✕": { icon: "bi-x-lg", name: "cross" }, "○": { icon: "bi-circle", name: "circle" },
    "□": { icon: "bi-square", name: "square" }, "△": { icon: "bi-triangle", name: "triangle" },
    "↑": { icon: "bi-caret-up-fill", name: "up" }, "↓": { icon: "bi-caret-down-fill", name: "down" },
    "←": { icon: "bi-caret-left-fill", name: "left" }, "→": { icon: "bi-caret-right-fill", name: "right" },
};

// Le genre d'une manette tenue : sa famille, et ses lettres du bas, de droite, de gauche et du haut (« nintendo:BAYX »).
export const padKind = (pad) => [padFamily(pad), ...(padLetters(pad) ? [padLetters(pad).join("")] : [])].join(":");

// Les étiquettes d'un genre.
export function glyphsOf(kind) {
    const [family, letters] = String(kind).split(":");
    const glyphs = GLYPHS[family] || GLYPHS.xbox;

    return letters ? { ...glyphs, a: letters[0], b: letters[1], x: letters[2], y: letters[3] } : glyphs;
}

// La dernière entrée qui a une touche : une famille de la table, ou `null` (rien que le doigt
// ou la souris jusqu'ici). Toucher ou cliquer ne la change pas : une manette branchée, ou le
// clavier une fois servi, gardent leur bouton.
const EVENT = "gameflex-edge:input-kind";
let kind = null;

export const setInputKind = (next) => {
    if (next !== kind) {
        kind = next;
        document.documentElement.dataset.input = next || "pointer";
        window.dispatchEvent(new Event(EVENT));
    }
};

export function useInputKind() {
    const [current, setCurrent] = useState(kind);

    useEffect(() => {
        const update = () => setCurrent(kind);
        window.addEventListener(EVENT, update);
        update();

        return () => window.removeEventListener(EVENT, update);
    }, []);

    return current;
}
