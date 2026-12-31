import React from "react";
import { partsOf, isFact, subtitleLines, valueLine } from "../globals/subtitles.jsx";
import { useInListing } from "../globals/listing.js";
import { DEFAULT_PILL, isStateTone, Pill } from "./Pill.jsx";

// LES MARQUES APRÈS UN TITRE, écrites une fois : celui d'une ligne, et le serveur exploré.
//   - CHOISI (le porteur, 2026-11-25 : « au lieu de mettre en bold et couleur primary, on mettra un petit icône check en
//     vert à côté du titre ») : l'émulateur en service, une console activée, un jeu déjà ici ;
//   - UN SERVEUR EN LIGNE (chantier 107 ; le porteur, 2026-12-16 : « pour en ligne et hors ligne on va utiliser des
//     icônes shield (couleur success) ou x (danger) ») : le bouclier ;
//   - LE CONTRAIRE (chantier 100, idée 1) : un serveur fédéré qui ne répond pas, ou qui refuse ce qui nous y relie ;
//   - LE SENS D'UNE CONNEXION, juste après le titre (chantier 107 ; le porteur, 2026-12-17 : « les icônes diagonale
//     haut-droit pour sortant couleur success et diagonale bas-gauche couleur primary pour entrant juste après le
//     titre ») : `outgoing`, `incoming` — les deux pour une connexion dans les deux sens ;
//   - UNE NOUVEAUTÉ À VOIR LÀ (`#1041`) : `notice`, le point d'exclamation orange de l'application Android.
export function Marks({ checked = false, crossed = false, shielded = false, outgoing = false, incoming = false, notice = false }) {
    return (
        <>
            {outgoing && <i className="bi bi-arrow-up-right gf-mark gf-state-success" role="img" aria-label="↗"></i>}
            {incoming && <i className="bi bi-arrow-down-left gf-mark gf-state-primary" role="img" aria-label="↙"></i>}
            {checked && <i className="bi bi-check-circle-fill gf-mark gf-state-success" role="img" aria-label="✓"></i>}
            {shielded && <i className="bi bi-shield-fill-check gf-mark gf-state-success" role="img" aria-label="✓"></i>}
            {crossed && <i className="bi bi-x-circle-fill gf-mark gf-state-danger" role="img" aria-label="✗"></i>}
            {notice && <i className="bi bi-exclamation-circle-fill gf-mark gf-state-warning" role="img" aria-label="!"></i>}
        </>
    );
}

// LE TEXTE D'UNE LIGNE, TOUJOURS DANS CET ORDRE (le porteur, 2026-12-30 : « Évite les valeurs sur le côté droit. […] Le format est toujours ainsi :
// Titres (icône), Valeur (colorée), Sous-titres ») : son titre ; sa valeur dessous, en couleur, celle d'un état quand elle en dit un ; puis son
// aide (globals/subtitles.jsx). Le bord droit n'a que l'icône de ce que fait la ligne. DANS UNE LISTE (Listing), tout ce qu'on sait d'un élément
// est son sous-titre, joint par « • ».
// `state` : l'état que dit la valeur (Pill : success, danger…). `max` : combien de renseignements au plus.
export function RowText({ label, value = null, state = DEFAULT_PILL, help = null, max = Infinity, children = null, ...marks }) {
    const listed = useInListing();
    const told = isStateTone(state) ? partsOf(value).map((part, index) => <Pill key={index} tone={state}>{isFact(part) ? part.value : part}</Pill>)
        : partsOf(value).map((part, index) => (React.isValidElement(part) || isFact(part) ? part : <Pill key={index}>{part}</Pill>));

    return (
        <span className="gf-row-text">
            <span className="gf-row-label">{label}<Marks {...marks} /></span>
            {!listed && valueLine(told)}
            {subtitleLines(listed ? [told, help] : help, max)}
            {children}
        </span>
    );
}
