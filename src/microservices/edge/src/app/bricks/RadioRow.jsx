import React from "react";
import { subtitleLines } from "../globals/subtitles.jsx";

// UNE VALEUR À CHOISIR : un rond, son nom, son explication, et devant eux ce qu'elle donne quand ça se dessine (`sample`). Dans la liste d'un choix
// replié (SelectRow), ou à découvert (RadioRow).
export function Radio({ id, label, help = null, sample = null, chosen, disabled = false, onPick }) {
    return (
        <button type="button" role="radio" aria-checked={chosen} className="gf-row gf-set" data-nav data-key={id} disabled={disabled} onClick={onPick}>
            <span className="gf-dot" aria-hidden="true"></span>
            {sample && <span className="gf-sample" aria-hidden="true">{sample}</span>}
            <span className="gf-row-text">
                <span className="gf-row-label">{label}</span>
                {subtitleLines(help)}
            </span>
        </button>
    );
}

// UN SEUL PARMI PLUSIEURS, À DÉCOUVERT : le choix qui fait toute sa section (d'où récupérer un jeu), l'un sous l'autre. Partout ailleurs,
// un choix est replié sur sa ligne (SelectRow). La croix les parcourt, A en choisit un ; chacun a sa clé (`<id>-<rang>`), pour que la
// lumière arrive sur celui qui est choisi. `options` : [{ value, label, help }]. Son nom et son aide sont ceux de la section qui le tient.
export function RadioRow({ id, label = null, value, options, onChange, disabled = false }) {
    return (
        <div role="radiogroup" aria-label={typeof label === "string" ? label : undefined}>
            {options.map((option, index) => (
                <Radio key={option.value} id={`${id}-${index}`} label={option.label} help={option.help} chosen={option.value === value} disabled={disabled || option.disabled}
                    onPick={() => onChange(option.value)} />
            ))}
        </div>
    );
}
