import React from "react";

// DES PUCES QUI REMPLISSENT UNE RECHERCHE (`#895` ; le porteur, 2026-12-08 : « en dessous de la barre de recherche on aura des
// pastilles qui permettra de remplir la barre de recherche automatique ») : un groupe, son titre à gauche et un geste à droite
// (`action` : « Tout effacer »), puis ses puces, à la suite. Une puce se touche (A) pour remplir la recherche (`onPick`) ; sa
// croix, quand le groupe en a (`onRemove`), la retire — une commande à elle : la croix de la manette y va à droite.
export function SearchChips({ id, title, action = null, chips, onPick, onRemove = null, removeLabel = null }) {
    return (
        <div>
            <div className="gf-recent-head">
                <span>{title}</span>
                {action}
            </div>
            <div className="gf-chips">
                {chips.map((text, index) => (
                    <span key={text} className="gf-chip-removable">
                        <button type="button" data-nav data-key={`${id}-${index}`} onClick={() => onPick(text)}>{text}</button>
                        {onRemove && (
                            <button type="button" data-nav data-key={`${id}-x-${index}`} aria-label={removeLabel(text)} title={removeLabel(text)} onClick={() => onRemove(text)}>
                                <i className="bi bi-x-lg" aria-hidden="true"></i>
                            </button>
                        )}
                    </span>
                ))}
            </div>
        </div>
    );
}
