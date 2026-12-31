import React from "react";
import { subtitleLines } from "../globals/subtitles.jsx";
import { RowNote } from "./RowNote.jsx";

// UN CHAMP (la charte des bandes, 2026-12-29) : son nom au-dessus, le champ sur toute la largeur, SON AIDE DESSOUS — ou, à sa
// place, ce qui y est faux (`problem`, en rouge) ; puis son bouton (`addon`, un FieldButton), sur toute la largeur aussi (le
// porteur, 2026-12-09 : « Faire passer le bouton en dessous du champ et en w-100 avec du texte et non du icône »). `note` : ce
// qui change avec la valeur (RowNote) — jamais dans `help`. Jamais de trait entre deux champs. `name` : l'identifiant du
// champ, quand le nom doit y mener au toucher.
export function StackRow({ label = null, help = null, problem = null, note = null, addon = null, name = undefined, children }) {
    return (
        <div className="gf-row gf-field">
            {label && <label className="gf-field-label" htmlFor={name}>{label}</label>}
            {children}
            {problem ? <span className="gf-field-help bad" role="alert">{problem}</span> : subtitleLines(help)}
            <RowNote>{note}</RowNote>
            {addon && <div className="gf-field-add">{addon}</div>}
        </div>
    );
}
