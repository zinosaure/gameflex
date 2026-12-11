import { useEffect, useState } from "react";

import { isPadSwapped } from "../engine/libs/gamepad-preferences.js";

// LES TOUCHES DE CHAQUE ENTRÉE (le porteur, 2026-11-12) : chaque geste nommé par la touche
// de la DERNIÈRE entrée utilisée : la famille de la manette (par son `Gamepad.id`), ou le
// clavier — le clavier à l'écran (Keyboard.jsx) et le mappage d'un jeu PC. Le panneau des
// raccourcis qui les listait est supprimé (`#894`).
//
// LA TABLE, définie une fois. Les gestes sont ceux de libs/input.js : `a` (sud),
// `b` (est), `x` (ouest), `y` (nord), `l2`, `r2`, `select`, `start`. Des formes ou du
// texte simples, jamais un logo de marque.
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
// La manette clipsée du porteur (GameSir, étiquettes Nintendo) n'est reconnue Nintendo
// que si son id le dit ; sinon elle reçoit les étiquettes Xbox.
//
// UNE MANETTE DONT ON ÉCHANGE A/B ET X/Y (#104, engine/libs/gamepad-preferences.js) : le geste `a` est fait par le
// bouton qui portait `b`, et `x` par celui de `y` — son genre (`padKind`) se termine par « :swapped », et ses étiquettes
// (`glyphsOf`) s'échangent avec. C'est la seule façon de les lire : `GLYPHS[genre]` ignorerait l'échange.

// `l1`, `r1`, `l3`, `r3` (les gâchettes hautes et le clic des sticks) : pour le mappage des boutons d'un jeu PC
// (engine/stream/streamex/pad-mapping.js), qui nomme tous les boutons de la manette.
export const GLYPHS = {
    playstation: { a: "✕", b: "○", x: "□", y: "△", l1: "L1", r1: "R1", l2: "L2", r2: "R2", select: "Create", start: "Options", l3: "L3", r3: "R3", home: "PS" },
    nintendo: { a: "B", b: "A", x: "Y", y: "X", l1: "L", r1: "R", l2: "ZL", r2: "ZR", select: "−", start: "+", l3: "LS", r3: "RS", home: "Home" },
    xbox: { a: "A", b: "B", x: "X", y: "Y", l1: "LB", r1: "RB", l2: "LT", r2: "RT", select: "View", start: "Menu", l3: "LS", r3: "RS", home: "Guide" },
    keyboard: { a: "Entrée", b: "Échap", x: "X", y: "Y", l2: "Q", r2: "E", select: "M", start: "S" },
};

export const padFamily = (id = "") => {
    if (/054c|sony|dualshock|dualsense|playstation/i.test(id)) {
        return "playstation";
    }

    if (/057e|nintendo|switch|joy-?con|pro controller/i.test(id)) {
        return "nintendo";
    }

    return "xbox";
};

// Le genre d'une manette tenue : sa famille, et son échange A/B et X/Y.
export const padKind = (pad) => `${padFamily(pad?.id)}${isPadSwapped(pad) ? ":swapped" : ""}`;

// Les étiquettes d'un genre (une famille, « :swapped » s'il y a l'échange).
export function glyphsOf(kind) {
    const [family, swapped] = String(kind).split(":");
    const glyphs = GLYPHS[family] || GLYPHS.xbox;

    return swapped ? { ...glyphs, a: glyphs.b, b: glyphs.a, x: glyphs.y, y: glyphs.x } : glyphs;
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
