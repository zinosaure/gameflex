import React from "react";
import { subtitleLines } from "../globals/subtitles.jsx";
import { useLayoutKind } from "../libs/layout.js";

// DES GESTES CÔTE À CÔTE SUR UNE LIGNE : le retour et l'avance rapides d'une partie. Ce ne sont pas les valeurs d'un choix, qui se replient
// sur leur ligne (SelectRow). `gestures` : [{ id, label, on, disabled, onRun }], `on` : il est en cours. `short` : son nom, à côté d'eux sur un
// téléphone debout.
export function GestureRow({ label, short = null, help = null, gestures }) {
    const inline = useLayoutKind() === "portrait" && short;

    return (
        <div className={`gf-row gf-set gf-choice ${inline ? "gf-choice-short" : ""}`}>
            <span className="gf-row-text">
                <span className="gf-row-label" title={inline ? label : undefined}>{inline ? short : label}</span>
                {!inline && subtitleLines(help)}
            </span>
            <div className="gf-options" role="group" aria-label={label}>
                {gestures.map(({ id, label: name, on = false, disabled = false, onRun }) => (
                    <button key={id} type="button" className="gf-option" aria-pressed={on} data-nav data-key={id} disabled={disabled} onClick={onRun}>{name}</button>
                ))}
            </div>
        </div>
    );
}
