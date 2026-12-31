import React from "react";
import { useTranslation } from "react-i18next";
import { RangeRow } from "./RangeRow.jsx";

// L'OPACITÉ DE LA MANETTE À L'ÉCRAN (#758) : la même glissière dans l'éditeur de disposition (Mon compte › Manettes ›
// Modifier la disposition) et dans le menu d'une partie — l'opacité de la disposition, de 1 à 100 % par pas de 1 % (le
// porteur, 2026-11-17 : « la limite de l'opacité des boutons soit de 1% à 100% dans les glisseurs » ; 25 % au plus bas
// jusque-là). Ce qu'elle règle (un emplacement en cours d'édition, ou celui en jeu) est l'affaire de la page.
const OPACITY_MIN = 0.01;

export function PadOpacityRow({ id, help = null, value, onChange }) {
    const { t } = useTranslation();

    return <RangeRow id={id} label={t("layout.opacity")} help={help} text={`${Math.round(value * 100)}\u00a0%`} value={value} min={OPACITY_MIN} max={1} step={0.01} onChange={onChange} />;
}
