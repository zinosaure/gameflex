import React from "react";
import { useTranslation } from "react-i18next";
import { SYMBOLS } from "../libs/glyphs.js";

// LES SYMBOLES D'UNE MANETTE DANS UN TEXTE, EN ICÔNES (`#1083` ; le porteur, 2026-12-30 : « Pour les boutons de la Playstation dans les mapping :
// triangle, carré, rond, croix. Utilise fontawesomes. Comme c'est déjà le cas pour les touches de la manette virtuelle de la Playstation. La
// ça fait moche. ») : une touche réglée, le bouton que M1 recopie, le geste d'une touche du clavier à l'écran. `text` : ce qu'on en dirait
// (« ✕ + L1 », « Manette △ ») ; ses symboles deviennent les icônes de la manette dessinée (libs/glyphs.js, SYMBOLS), le reste s'écrit.
const SPLIT = new RegExp(`([${Object.keys(SYMBOLS).join("")}])`);

export function Glyphs({ text }) {
    const { t } = useTranslation();

    return String(text).split(SPLIT).map((part, index) => (SYMBOLS[part]
        ? <i key={index} className={`bi ${SYMBOLS[part].icon} gf-glyph`} role="img" aria-label={t(`gamepads.symbols.${SYMBOLS[part].name}`)}></i> : part));
}
