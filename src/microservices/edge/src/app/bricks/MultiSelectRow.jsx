import React from "react";
import { useTranslation } from "react-i18next";
import { useLayoutKind } from "../libs/layout.js";
import { CheckRow } from "./CheckRow.jsx";
import { DropRow, useDropSearch } from "./DropRow.jsx";

// PLUSIEURS À LA FOIS, REPLIÉS SUR LEUR LIGNE (DropRow ; le porteur, 2026-12-29 : « si c'est trop long tu mets par exemple : value 1,
// value 2, +4 more ») : ce qui est choisi sous leur nom, et dessous, déplié, la pile de cases (CheckRow). Cocher ne replie pas : B, la ligne ou un toucher ailleurs le font.
//
// `options` : [{ value, label, help?, disabled? }] ; `value` : les valeurs choisies ; `onChange(valeurs)`, les nouvelles, dans l'ordre des
// options. EN TÊTE, « TOUT » à partir de trois (le porteur, 2026-11-25 : « rajouter un switch qui permet de
// sélectionner/désélectionner le tout ») : cochée quand toutes le sont, à moitié quand certaines le sont ; `all` faux quand on ne peut pas
// tout prendre ou tout laisser. `none` : le mot d'un choix vide.
const ALL_FROM = 3;
// Ce qui tient sous le nom, sur une ligne, en lettres.
const ROOM = { portrait: 40, short: 48, land: 70 };

// LES VALEURS CHOISIES, EN COURT : toutes si elles tiennent ; « Tout » quand elles y sont toutes ; sinon les premières, et combien d'autres.
export function chosenText(t, labels, total, room, none) {
    const whole = labels.join(", ");

    if (!labels.length) {
        return none;
    }
    if (labels.length === 1 || whole.length <= room) {
        return whole;
    }
    if (labels.length === total) {
        return t("filters.all");
    }
    const kept = [];

    for (const label of labels) {
        if (kept.length && [...kept, label].join(", ").length > room - 12) {
            break;
        }
        kept.push(label);
    }

    return kept.length === labels.length ? whole : `${kept.join(", ")}, ${t("filters.more", { count: labels.length - kept.length })}`;
}

export function MultiSelectRow({ id, label, help = null, note = null, value, options, onChange, disabled = false, all = true, none = null }) {
    const { t } = useTranslation();
    const kind = useLayoutKind();
    const labels = options.filter((option) => value.includes(option.value)).map((option) => option.label);

    return (
        <DropRow id={id} label={label} kind="several" help={help} note={note} disabled={disabled || !options.length}
            value={chosenText(t, labels, options.length, ROOM[kind] || ROOM.land, none || t("filters.none"))}>
            {() => <CheckList id={id} label={label} value={value} options={options} onChange={onChange} all={all} />}
        </DropRow>
    );
}

// SA PILE SEULE, à découvert : le choix qui fait toute une feuille (les serveurs où envoyer une sauvegarde).
export function CheckList({ id, label = null, value, options, onChange, all: wanted = true }) {
    const { t } = useTranslation();
    const all = wanted && options.length >= ALL_FROM;
    const [field, matches] = useDropSearch(id, options.length);
    const count = options.filter((option) => value.includes(option.value)).length;
    const free = options.filter((option) => !option.disabled).map((option) => option.value);
    const set = (values) => onChange(options.map((option) => option.value).filter((one) => values.includes(one)));

    return (
        <div role="group" aria-label={typeof label === "string" ? label : undefined}>
            {field}
            {all && (
                <CheckRow id={`${id}-all`} label={t("filters.all")} checked={count === options.length} partial={count > 0 && count < options.length} disabled={!free.length}
                    onChange={(on) => set(on ? [...value, ...free] : value.filter((one) => !free.includes(one)))} />
            )}
            {options.filter((option) => matches(option.label)).map((option) => (
                <CheckRow key={option.value} id={`${id}-${option.value}`} child={all} label={option.label} help={option.help || null} checked={value.includes(option.value)}
                    disabled={Boolean(option.disabled)} onChange={(on) => set(on ? [...value, option.value] : value.filter((one) => one !== option.value))} />
            ))}
        </div>
    );
}
