import React from "react";
import { SYMBOLS } from "./glyphs.js";

// LA MANETTE À L'ÉCRAN AU STYLE DU LAUNCHER (chantier 52, option A du porteur) : le moteur de
// placement, les dispositions enregistrées et l'éditeur restent ceux de la webapp
// (stream/onscreen/Controllers.jsx) ; seul le dessin des boutons change, par son PadLookContext. La
// même apparence dans une partie (PlayShell.jsx) et dans l'éditeur (account/gamepads/layout/Controller.jsx) : ce qu'on
// y voit est ce qu'on aura en jeu.
//
// Un disque sombre et translucide, un liseré clair, le glyphe en blanc ; l'appui prend l'indigo du
// thème. Les glyphes sont ceux de Bootstrap Icons, ou une lettre : les gabarits (controllers/presets.js)
// nomment des icônes Font Awesome, traduites ici — une icône qui n'y est pas montre le texte du bouton. Ses formes et ses flèches sont aussi
// celles des touches réglées (libs/glyphs.js, SYMBOLS).

const ICONS = {
    "fa-play": "bi-play-fill",
    "fa-stop": "bi-stop-fill",
    "fa-plus": "bi-plus-lg",
    "fa-minus": "bi-dash-lg",
    "fa-bars": "bi-list",
    "fa-xmark": SYMBOLS["✕"].icon,
    "fa-circle": SYMBOLS["○"].icon,
    "fa-square": SYMBOLS["□"].icon,
    "fa-arrow-up": SYMBOLS["↑"].icon,
    "fa-arrow-down": SYMBOLS["↓"].icon,
    "fa-arrow-left": SYMBOLS["←"].icon,
    "fa-arrow-right": SYMBOLS["→"].icon,
};
const LETTERS = { "fa-a": "A", "fa-b": "B", "fa-x": "X", "fa-y": "Y", "fa-z": "Z", "fa-l": "L", "fa-r": "R" };

// LA SOURIS À L'ÉCRAN (`#1100`) : celle de Bootstrap Icons (mouse2), le bouton qui clique rempli.
const MOUSE = "M3 5.188C3 2.341 5.22 0 8 0s5 2.342 5 5.188v5.625C13 13.658 10.78 16 8 16s-5-2.342-5-5.188V5.189zm4.5-4.155C5.541 1.289 4 3.035 4 5.188V5.5h3.5z"
    + "m1 0V5.5H12v-.313c0-2.152-1.541-3.898-3.5-4.154M12 6.5H4v4.313C4 13.145 5.81 15 8 15s4-1.855 4-4.188z";
const CLICKED = {
    "mouse-left": "M7.5 1.033C5.541 1.289 4 3.035 4 5.188V5.5h3.5z",
    "mouse-right": "M8.5 1.033V5.5H12v-.313c0-2.152-1.541-3.898-3.5-4.154z",
};

function glyph(button) {
    if (CLICKED[button.icon]) {
        return <svg viewBox="0 0 16 16" width="1.3em" height="1.3em" fill="currentColor" aria-hidden="true"><path d={MOUSE} /><path d={CLICKED[button.icon]} /></svg>;
    }
    const classes = String(button.icon || "").split(/\s+/);
    const bootstrap = classes.find((name) => name.startsWith("bi-"));
    const awesome = classes.find((name) => ICONS[name] || LETTERS[name]);

    if (bootstrap || ICONS[awesome]) {
        return <i className={`bi ${bootstrap || ICONS[awesome]}`}></i>;
    }

    return <span className="pad-letter">{LETTERS[awesome] || button.text || button.name}</span>;
}

// L'appui prend la couleur des choix de l'apparence (`--choose`, appearance.css), son liseré la même en clair.
const PRESS = (share) => `color-mix(in srgb, var(--choose) ${share}%, transparent)`;
// Le disque, son liseré et son ombre, définis une fois : les boutons ET le pavé tactile (#758 ; le porteur, 2026-11-17 :
// « la couleur des bordures n'est pas comme les autres »).
// Leurs valeurs sont celles du thème (launcher.css, `--pad-*`) : les ronds d'une partie (PlayShell.jsx, `#926`) les
// reprennent.
const DISC = "var(--pad-disc)";
const EDGE = "var(--pad-edge)";
const SHADOW = "var(--pad-shadow)";

export const PAD_LOOK = {
    face: ({ pressed, selected, diagonal }) => (diagonal
        ? { color: pressed ? "#fff" : "rgba(255, 255, 255, .6)" }
        : {
            borderRadius: "50%",
            color: pressed ? "#fff" : "rgba(255, 255, 255, .88)",
            background: pressed ? PRESS(85) : DISC,
            border: selected ? "2px solid var(--ink-indigo)" : `1px solid ${pressed ? "var(--ink-indigo)" : EDGE}`,
            boxShadow: SHADOW,
            textShadow: "0 1px 2px rgba(0, 0, 0, .5)",
        }),
    // Le pavé tactile (TouchpadSurface.jsx) : le même disque et le même liseré qu'un bouton, l'appui de la même couleur.
    surface: ({ touched }) => ({
        background: touched ? PRESS(55) : DISC,
        border: `1px solid ${touched ? "var(--ink-indigo)" : EDGE}`,
        boxShadow: SHADOW,
    }),
    glyph,
    thumb: (dragging) => (dragging ? PRESS(80) : "rgba(255, 255, 255, .28)"),
};
