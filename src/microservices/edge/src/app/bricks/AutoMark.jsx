import React, { createContext, useContext } from "react";
import { useTranslation } from "react-i18next";

// CE QUI S'ENREGISTRE TOUT SEUL LE DIT, après son nom (le porteur, 2026-12-30 : « je propose que les switches, radio, ou autre champs
// qui sont en auto-commit, on rajoute donc un icone à la fin du titre pour qu'on puisse savoir que c'est du auto-commit ») : un éclair.
// Un champ d'un formulaire à bouton n'en a pas : il attend ce bouton (SaveSection). Ni le menu d'une partie, où tout agit aussitôt sur
// elle, ni ce qu'un préréglage change pour la prochaine, ni un filtre, ni un choix qui ne fait que montrer autre chose : rien ne s'y
// enregistre.
//
// `AutoSaved` dit aux lignes qu'il contient qu'elles s'enregistrent seules : SaveSection le pose, `Rows auto` ailleurs.
export const AutoSaved = createContext(false);

export function AutoMark() {
    const { t } = useTranslation();
    const saved = useContext(AutoSaved);

    // L'espace qui ne se coupe pas : le nom passe à la ligne avec son éclair, jamais l'éclair seul.
    return saved && <>{"\u00a0"}<i className="bi bi-lightning-charge-fill gf-auto" role="img" aria-label={t("settings.autoSaved")} title={t("settings.autoSaved")}></i></>;
}
