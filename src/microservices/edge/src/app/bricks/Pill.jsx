import React from "react";

// UNE VALEUR QUI DIT UN ÉTAT PAR SA COULEUR (le porteur, 2026-11-25 : « quand c'est actif c'est vert et quand ça ne l'est
// pas c'est rouge ») : `tone` — success (actif, installé, configuré), danger (inactif, manquant), warning, info — ou une
// variante de Bootstrap (secondary, primary… : le statut d'un jeu prend la sienne, STATUS_PILL). SANS ÉTAT, elle a la couleur de
// là où elle s'écrit : sous le titre d'une ligne, celle de ce qui est choisi (`.gf-row-value`) ; dans un sous-titre, la sienne.
// `pill(texte, tone)` : un morceau de sous-titre coloré, que RowText joint aux autres par « • ».

// LE STATUT D'UN JEU, SA COULEUR, LA MÊME PARTOUT (le badge de sa fiche : STATUS_VARIANT, libs/format.js).
export const STATUS_PILL = { playable: "success", patched: "cyan", glitches: "primary", crashes: "warning", unplayable: "danger", untested: "secondary" };

// RIEN, EN ROUGE (le porteur, 2026-11-25 : « Les pastilles qui sont à valeur 0 tu peux les mettre en rouge. Comme par exemple
// 0 jeux ») : une valeur sans état dont le texte commence par le nombre zéro (« 0 jeu », « 0 », « 0 Go ») passe au rouge —
// une règle posée ici, une fois : le zéro seul, ou suivi de son unité ; un identifiant (« 0e111a4c… ») n'en est pas un. Un NUMÉRO n'est pas un
// compte (#105 : le bouton 0 d'une manette) : `count={false}`.
const ZERO = /^0(?:$|[\s%])/;
const isZero = (children) => (typeof children === "string" || typeof children === "number") && ZERO.test(String(children).trim());

export const DEFAULT_PILL = "default";
export const isStateTone = (tone) => Boolean(tone) && tone !== DEFAULT_PILL;

export function Pill({ tone = DEFAULT_PILL, count = true, children }) {
    const state = isStateTone(tone) ? tone : count && isZero(children) ? "danger" : null;

    return <span className={state ? `gf-state-${state}` : undefined}>{children}</span>;
}

export const pill = (text, tone = DEFAULT_PILL) => (text === null || text === undefined || text === "" ? null : <Pill tone={tone}>{text}</Pill>);
