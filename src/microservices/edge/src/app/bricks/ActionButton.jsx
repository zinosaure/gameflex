import React from "react";
import { FieldButton } from "./FieldButton.jsx";

// LE GESTE D'UNE SECTION QUI N'A QUE LUI : UN BOUTON, SUR TOUTE SA LARGEUR (le porteur, 2026-12-30, sur une ligne de texte seule dans sa
// section : « "Se déconnecter" doit être un bouton avec w-100. Vérifie si tu n'as pas laissé d'autres de ce genre »), quand il agit
// aussitôt. Parmi d'autres lignes, il reste une ligne, avec son icône (NavRow, `icon`) ; s'il ouvre une page ou pose une question, aussi.
//
// `kind` : `main`, le geste de la page ; `other`, celui d'à côté (libs/ui.js). `note` : ce qu'il fait, ou ce qu'il a donné, dessous.
// `pending` : il est en cours ; `progress` (0 à 100, -1 sans total) : ce qu'il télécharge, sa part écrite dessus et sa barre dessous.
export function ActionButton({ note = null, progress = null, pending = false, kind = "main", ...button }) {
    const known = progress !== null && progress >= 0;

    return (
        <div className="gf-gestures">
            <FieldButton {...button} kind={kind} pending={pending || progress !== null} told={known ? `${progress} %` : null} />
            {progress !== null && <span className={`gf-progress ${known ? "" : "gf-unknown"}`} style={{ "--v": known ? `${progress}%` : undefined }} aria-hidden="true"></span>}
            {note && <span className="gf-row-help">{note}</span>}
        </div>
    );
}
