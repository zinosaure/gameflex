import React from "react";

// LE SIGNE D'UN AVIS, en tête de sa ligne : une icône nue, de la couleur de ce qu'il dit (`tone` : globals/sections.js).
export function Sign({ icon, tone = null }) {
    return <span className={`gf-sign ${tone ? `tone-${tone}` : ""}`} aria-hidden="true"><i className={`bi ${icon}`}></i></span>;
}
