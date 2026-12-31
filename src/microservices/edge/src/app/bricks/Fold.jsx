import React from "react";

// CE QUI S'OUVRE À SA PLACE, sous la ligne ou le bouton qui le commande : la liste d'un choix long, les filtres d'une liste.
// Fermé, il ne se touche ni ne s'éclaire. `wide` : ce qu'il contient sont des lignes de page, dont la lumière et le fond débordent du texte.
export function Fold({ open, wide = false, children }) {
    return (
        <div className={`gf-fold ${open ? "open" : ""} ${wide ? "gf-wide" : ""}`} inert={open ? undefined : ""}>
            <div>{children}</div>
        </div>
    );
}
