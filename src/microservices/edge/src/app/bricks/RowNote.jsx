import React from "react";

// LE TITRE ET LA DESCRIPTION D'UNE LIGNE NE CHANGENT JAMAIS (le porteur, 2026-12-08 : « Pas de changement de
// description. Le message il faut un paragraphe texte (helptext) qui change. Mais jamais le titre ou la description »,
// et « La description qui change doit être plus bas. Après le bouton group, et non pas en haut ») : ce qui dépend de la
// valeur choisie ou de l'état — ce que fait l'option retenue, pourquoi la ligne est désactivée — est un paragraphe à
// part, SOUS le contrôle. Les lignes réglables le prennent (`note`) : ChoiceRow (la note de l'option choisie),
// SelectRow et StackRow, SwitchRow. Posé ici, une fois.
export function RowNote({ children }) {
    return children ? <p className="gf-row-note" aria-live="polite">{children}</p> : null;
}
