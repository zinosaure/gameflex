import React from "react";
import { DEFAULT_PILL } from "./Pill.jsx";
import { InListing } from "../globals/listing.js";
import { partsOf } from "../globals/subtitles.jsx";
import { RowText } from "./RowText.jsx";

// UN RENSEIGNEMENT, comme « À propos du téléphone » d'Android (le porteur, 2026-11-16 : « Au lieu de les mettre en 2
// colonnes ») : le texte de toute ligne (RowText), son nom, SA VALEUR DESSOUS, sur toute la largeur — une valeur longue (un chemin, une adresse,
// l'éditeur d'un jeu) passe à la ligne sans rien pousser. Aucun geste. Une liste de valeurs se joint par « • ». `help` : ce
// que la ligne désigne, sous sa valeur. `state` : l'état que dit la valeur (Pill : success, danger…) ; `pill(texte, tone)`
// parmi elles garde le sien. `lead` : une image (un avatar). Sans valeur, pas de ligne.
export function InfoRow({ lead = null, label, value, state = DEFAULT_PILL, help = null }) {
    return partsOf(value).length > 0 && (
        <div className="gf-row">
            {lead}
            <InListing.Provider value={false}><RowText label={label} value={value} state={state} help={help} /></InListing.Provider>
        </div>
    );
}
