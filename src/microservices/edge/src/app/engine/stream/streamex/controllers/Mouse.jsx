import React, { useEffect, useRef } from "react";
import { Mouse } from "../../../controllers/Controllers.jsx";

// LA SOURIS À L'ÉCRAN d'un jeu PC ou Steam (`#1100`) : son stick mène le pointeur, à la vitesse du mode souris (createMouseMode, pc-games.js), et ses deux boutons
// sont ceux de la souris, tenus aussi longtemps que le doigt (glisser une fenêtre, une barre de défilement). Le troisième ouvre un clavier (`#1101`), au doigt
// levé : un navigateur n'en ouvre un que d'un geste fini.
const BUTTONS = { CLICK_LEFT: 1, CLICK_RIGHT: 3 };

export default function MousePad({ point, sendInput, openKeyboard }) {
    const held = useRef(new Set());
    const click = useRef(null);
    click.current = (name, down) => {
        if (!(name in BUTTONS) || held.current.has(name) === down) {
            return;
        }
        held.current[down ? "add" : "delete"](name);
        sendInput(`${down ? "md" : "mu"},${BUTTONS[name]}`, { ordered: true });
    };

    // Retirée de l'écran un doigt dessus, elle lâche ce qu'elle tient.
    useEffect(() => () => {
        [...held.current].forEach((name) => click.current(name, false));
        point(0, 0);
    }, [point]);

    return <Mouse onButtonDown={(name) => click.current(name, true)} onButtonUp={(name) => (name === "KEYBOARD" ? openKeyboard() : click.current(name, false))}
        onAnalogMove={(name, x, y) => point(x, y)} />;
}
