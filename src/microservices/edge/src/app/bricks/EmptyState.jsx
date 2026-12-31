import React from "react";
import { EmptyRow } from "./EmptyRow.jsx";
import { Rows } from "./Rows.jsx";

// RIEN À MONTRER, dans une liste qui n'est pas une Listing (la liste des sauvegardes d'un jeu, les personnes d'une
// partie) : la même forme que celle d'une Listing vide.
export function EmptyState({ icon = "bi-inbox", text }) {
    return <Rows><EmptyRow icon={icon} text={text} /></Rows>;
}
