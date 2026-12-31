import React from "react";

// UNE LISTE VIDE LE DIT À SA PLACE (le porteur, 2026-11-14 : « Pour toutes les listes vides, il faut afficher au moins un
// lien (un placeholder) grisé avec le message ») : une icône et le message, au milieu, sur la couleur de la section — ni
// bouton, ni `data-nav` (la lumière de la croix ne s'y pose pas). « Aucun jeu. », ou ce qu'une recherche n'a pas trouvé.
// Définie ICI une fois : la dernière ligne d'une Listing vide, ou EmptyState pour une liste qui ne se feuillette pas. Le
// geste qui y remédie est une ligne de son groupe, pas un bouton.
export function EmptyRow({ icon = "bi-inbox", text }) {
    return (
        <div className="gf-empty" aria-disabled="true">
            <i className={`bi ${icon}`} aria-hidden="true"></i>
            <span>{text}</span>
        </div>
    );
}
