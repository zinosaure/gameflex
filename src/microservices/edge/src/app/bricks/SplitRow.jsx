import React from "react";
import { ICON_BUTTON, useButton } from "../libs/ui.js";
import { RowText } from "./RowText.jsx";

// UNE LIGNE QUI OUVRE, ET UN GESTE À SON BORD DROIT (le porteur, 2026-11-16, « Ma partie en cours » d'En direct : « Juste
// un élément avec le titre, le sous-titre […] Et à droite le bouton power off ») : la ligne d'une NavRow, et au bord droit
// un bouton carré à icône seule (ICON_BUTTON : son nom en aria-label et en title). Un bouton dans un bouton n'existe pas :
// DEUX boutons côte à côte, la ligne d'abord, qui prend la place et toute la hauteur, puis le geste. Toucher la ligne fait
// `onOpen` ; toucher le bouton, `action.onClick`. À LA MANETTE : la croix atteint la ligne (A l'ouvre), DROITE le bouton (A
// agit), GAUCHE revient. `action` : { id, icon, label, kind (la sorte du bouton, useButton), pending (la roue à sa place),
// disabled, onClick }.
export function SplitRow({ id, lead = null, label, value = null, help = null, onOpen, action }) {
    const button = useButton();

    return (
        <div className="gf-row gf-row-split">
            <button type="button" className="gf-row" data-nav data-key={id} data-opens="action" onClick={onOpen}>
                {lead}
                <RowText label={label} value={value} help={help} />
            </button>
            <button type="button" className={`${ICON_BUTTON} ${button(action.kind || "other")}`} data-nav data-key={action.id} disabled={action.disabled || action.pending}
                aria-label={action.label} title={action.label} onClick={action.onClick}>
                {action.pending ? <span className="spinner-border spinner-border-sm" role="status"></span> : <i className={`bi ${action.icon}`}></i>}
            </button>
        </div>
    );
}
