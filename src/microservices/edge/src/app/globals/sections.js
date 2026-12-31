import { createContext } from "react";

// LA COULEUR D'UNE SECTION EST SON SENS (chantier 81, §4 ; le porteur, 2026-11-25 : « juste par la couleur de la section
// on doit savoir ce que ça veut dire ») : la couleur dit ce que la section FAIT, pas de quoi elle parle, et les pastilles
// de ses lignes la prennent — une ligne ne choisit plus la sienne. Les variantes de Bootstrap, portées par les couleurs de
// launcher.css (`.tone-*`). Une action qui ne peut pas se faire change la couleur de SA ligne (NavRow, `blocked`).
export const SENSES = {
    danger: "rose", // détruire, retirer, se déconnecter partout (danger)
    modify: "amber", // modifier ce qui existe (warning)
    add: "indigo", // ajouter, créer (primary)
    info: "sky", // informer (info)
    optional: "slate", // facultatif : Plus, Guide (secondary)
    play: "green", // jouer, ouvrir, télécharger (success)
};

// LE TITRE DE LA PAGE, ET SI ELLE A DÉJÀ DIT CE QU'ELLE PERMET (shell/Page.jsx) : une section du même nom ne le répète pas
// (Section.jsx).
export const PageHeading = createContext({ title: null, told: false });

// La couleur de la section où se trouve une ligne : posée par Section.jsx, ôtée par Sheet.jsx, lue par NavRow.jsx.
export const SenseTone = createContext(null);
