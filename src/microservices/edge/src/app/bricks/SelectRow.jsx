import React from "react";
import { DropRow, useDropSearch } from "./DropRow.jsx";
import { Radio } from "./RadioRow.jsx";

// UN SEUL PARMI PLUSIEURS, REPLIÉ SUR SA LIGNE (DropRow) : son nom, la valeur en service dessous, et ouvert, un rond par valeur avec son
// explication ; en choisir une le replie. LE MÊME POUR DEUX VALEURS (SwitchRow : `kind`) ET POUR CENT (le porteur, 2026-12-29) :
// au-delà de douze, une recherche en tête. Replié, GAUCHE et DROITE passent à la valeur d'avant ou d'après qui n'est pas grisée.
// `options` : [{ value, label, help?, sample?, disabled?, text? }], ou des groupes, [{ label, options }] ; `sample`, ce que donne une valeur, dessiné
// devant elle ; `text`, ce que la recherche lit d'un nom qui n'est pas qu'un texte (Glyphs). Chaque valeur a sa clé, `<id>-<valeur>`.
const flat = (options) => options.flatMap((option) => (option.options ? option.options.map((child) => ({ ...child, group: option.label })) : [option]));
const keyOf = (id, option) => `${id}-${option.value === "" || option.value == null ? "default" : option.value}`;

export function SelectRow({ id, label, kind = "one", help = null, note = null, value, options, onChange, disabled = false, addon = null }) {
    const all = flat(options);
    const isChosen = (option) => String(option.value ?? "") === String(value ?? "");
    const step = (delta) => {
        const usable = all.filter((option) => !option.disabled || isChosen(option));
        const next = usable[usable.findIndex(isChosen) + delta];

        if (next) {
            onChange(next.value);
        }

        return Boolean(next);
    };

    return (
        <DropRow id={id} label={label} kind={kind} value={all.find(isChosen)?.label ?? ""} help={help} note={note} disabled={disabled} addon={addon} onStep={step}>
            {(close) => <Values id={id} label={label} all={all} isChosen={isChosen} onPick={(option) => {
                close();

                if (!isChosen(option)) {
                    onChange(option.value);
                }
            }} />}
        </DropRow>
    );
}

function Values({ id, label, all, isChosen, onPick }) {
    const [field, matches] = useDropSearch(id, all.length);
    const shown = all.filter((option) => isChosen(option) || matches(option.text || option.label, option.group || ""));

    return (
        <div role="radiogroup" aria-label={typeof label === "string" ? label : undefined}>
            {field}
            {shown.map((option, index) => (
                <React.Fragment key={option.value ?? "none"}>
                    {option.group && option.group !== shown[index - 1]?.group && <div className="gf-drop-group">{option.group}</div>}
                    <Radio id={keyOf(id, option)} label={option.label} help={option.help} sample={option.sample} chosen={isChosen(option)} disabled={Boolean(option.disabled)}
                        onPick={() => onPick(option)} />
                </React.Fragment>
            ))}
        </div>
    );
}
