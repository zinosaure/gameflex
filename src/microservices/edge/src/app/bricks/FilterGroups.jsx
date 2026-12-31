import React from "react";
import { GAME_STATUSES } from "../libs/format.js";
import { MultiSelectRow } from "./MultiSelectRow.jsx";
import { RangeRow } from "./RangeRow.jsx";
import { Rows } from "./Rows.jsx";
import { subtitleLines } from "../globals/subtitles.jsx";
import { SwitchRow } from "./SwitchRow.jsx";

// LES GROUPES DE FILTRES (le porteur, 2026-11-23 : « Tous les filtres doivent avoir des sections avec des titres »), sous la
// recherche d'une liste (Listing) : chaque groupe son titre et sa description — un choix replié (checkGroup) les a sur sa ligne. `groups` :
// `[{ key, title?, help?, rows }]` ; un groupe faux est sauté.
export function FilterGroups({ groups }) {
    return groups.filter(Boolean).map((group) => (
        <div key={group.key} className="gf-filter-group" role={group.title ? "group" : undefined} aria-label={group.title}>
            {group.title && <span className="gf-filter-title">{group.title}</span>}
            {subtitleLines(group.help)}
            <Rows>{group.rows}</Rows>
        </div>
    ));
}

// PLUSIEURS CHOSES À LA FOIS (MultiSelectRow), toutes cochées au départ : les sources, les statuts, les consoles, les niveaux d'un
// journal. Un choix par valeur (`choices` : `[{ value, label, help? }]`, l'identifiant de chaque ligne `<id>-<value>`) ; en décocher une
// l'écarte (`hidden` ; `onChange(valeurs, on)`, que toggleHidden, globals/filters.js, prend). Un seul choix ne filtre rien : pas de groupe.
export function checkGroup({ key, title, help = null, id, choices, hidden, onChange }) {
    const shown = choices.map((choice) => choice.value).filter((value) => !hidden.includes(value));

    return choices.length > 1 && {
        key, rows: (
            <MultiSelectRow id={id} label={title} help={help} options={choices} value={shown} onChange={(next) => {
                const added = next.filter((value) => !shown.includes(value));
                onChange(added.length ? added : shown.filter((value) => !next.includes(value)), added.length > 0);
            }} />
        ),
    };
}

// LA TAILLE, le groupe de filtres des listes de jeux des Réglages (le Catalogue, les jeux d'une console) : une taille
// minimum en Mo (`?minSize=`, 0 : tous) et « Les plus lourds d'abord » (`?sort=size`).
export const sizeGroup = ({ t, id, minSize, onMinSize, heaviest, onHeaviest }) => ({
    key: "size", title: t("catalog.filters.size"), help: t("filters.sizeHelp"), rows: (
        <>
            <RangeRow id={`${id}-min-size`} min={0} max={1000} step={10} unit={t("bytes.MB")} text={minSize ? null : t("gameAdmin.minSizeNone")} label={t("gameAdmin.minSize")}
                help={t("gameAdmin.minSizeHelp")} value={minSize} onChange={(value) => onMinSize(Number(value) > 0 ? Math.round(Number(value)) : null)} />
            <SwitchRow id={`${id}-heaviest`} label={t("gameAdmin.heaviest")} help={t("gameAdmin.heaviestHelp")} checked={heaviest} onChange={onHeaviest} />
        </>
    ),
});

// LES STATUTS D'UN JEU, le groupe de filtres de toute liste de jeux (la bibliothèque, le Catalogue, les jeux d'une console).
export const statusGroup = ({ t, id, hidden, onChange }) => checkGroup({
    key: "statuses", title: t("games.status"), help: t("filters.statusesHelp"), id, hidden, onChange, choices: GAME_STATUSES.map((status) => ({ value: status, label: t(`status.${status}`) })),
});
