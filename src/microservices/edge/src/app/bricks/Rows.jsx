import React from "react";
import { AutoSaved } from "./AutoMark.jsx";

// LES LIGNES D'UNE SECTION, l'une sous l'autre. UN TRAIT SÉPARE DEUX LIGNES, JAMAIS DEUX RÉGLAGES (le porteur, 2026-12-29 :
// « Tu peux remettre les interlignes mais pas dans les formulaires et switches ») : deux lignes qui mènent ailleurs, qui
// agissent ou qui se lisent ont un trait ; deux interrupteurs, deux choix, deux cases ou deux champs qui se suivent n'en
// ont pas. Chaque brique dit ce qu'elle est (`.gf-drop`, `.gf-set`, `.gf-field`), et pieces.css pose les traits : aucune page n'en
// déclare.
//
// `auto` : ses réglages s'enregistrent au changement, hors d'une SaveSection (useAutoSave, ou gardés dans ce navigateur) : chacun le dit
// par un éclair après son nom (AutoMark).
export function Rows({ className = "", auto = false, children }) {
    const list = <div className={`gf-list ${className}`}>{children}</div>;

    return auto ? <AutoSaved.Provider value>{list}</AutoSaved.Provider> : list;
}
