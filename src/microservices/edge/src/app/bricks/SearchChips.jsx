import React from "react";

// DES PASTILLES QUI REMPLISSENT UNE RECHERCHE (`#895` ; le porteur, 2026-12-08 : « en dessous de la barre de recherche on
// aura des pastilles qui permettra de remplir la barre de recherche automatique », sa capture : la recherche des
// Réglages d'Android) — écrites ICI une fois : un groupe, son titre à gauche et un geste à droite (`action` : « Tout
// effacer »), puis ses pastilles arrondies, à la suite. Une pastille se touche (A) pour remplir la recherche (`onPick`) ;
// sa croix, quand le groupe en a (`onRemove`), la retire. La croix est une commande à elle : la croix de la manette y va
// à droite de la pastille.
export function SearchChips({ id, title, action = null, chips, onPick, onRemove = null, removeLabel = null }) {
    return (
        <div className="gf-search-chips">
            <div className="gf-search-chips-head">
                <span className="gf-search-chips-title">{title}</span>
                {action}
            </div>
            <div className="gf-search-chips-list">
                {chips.map((text, index) => (
                    <span key={text} className="gf-search-chip">
                        <button type="button" className="gf-search-chip-text" data-nav data-key={`${id}-${index}`} onClick={() => onPick(text)}>{text}</button>
                        {onRemove && (
                            <button type="button" className="gf-search-chip-remove" data-nav data-key={`${id}-x-${index}`} aria-label={removeLabel(text)} title={removeLabel(text)}
                                onClick={() => onRemove(text)}>
                                <i className="bi bi-x-circle" aria-hidden="true"></i>
                            </button>
                        )}
                    </span>
                ))}
            </div>
        </div>
    );
}
