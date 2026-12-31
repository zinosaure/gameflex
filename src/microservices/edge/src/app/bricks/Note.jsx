import React from "react";

// Une ligne de texte atténuée, au bord gauche : un renseignement, ou ce qui n'a pas pu se lire (une erreur se dit là, sans
// encadré : plus d'`alert`, le porteur, 2026-11-16 : « retirer les alerts »). `bad` : un refus, en rouge, qu'un lecteur d'écran dit
// aussitôt.
export function Note({ bad = false, children }) {
    return <p className={`gf-note ${bad ? "gf-state-danger" : ""}`} role={bad ? "alert" : undefined}>{children}</p>;
}
