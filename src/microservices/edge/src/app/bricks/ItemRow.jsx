import React from "react";
import { InListing } from "../globals/listing.js";
import { RowText } from "./RowText.jsx";

// UN ÉLÉMENT D'UNE LISTE QUI SE LIT, SANS GESTE (une partie d'hier, un jeu joué, le code de triche d'une base) : son nom, et
// dessous, en petit, ce qu'on en sait (`value`, joint par « • » ; `state`, l'état qu'il dit) puis `help`.
export function ItemRow({ lead = null, label, value = null, state = undefined, help = null }) {
    return (
        <div className="gf-row">
            {lead}
            <InListing.Provider value><RowText label={label} value={value} state={state} help={help} /></InListing.Provider>
        </div>
    );
}
