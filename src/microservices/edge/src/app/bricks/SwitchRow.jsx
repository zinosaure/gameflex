import React from "react";
import { useTranslation } from "react-i18next";
import { SelectRow } from "./SelectRow.jsx";

// UN RÉGLAGE OUI OU NON : UN CHOIX DE DEUX VALEURS (le porteur, 2026-12-30 : « pour rester cohérent, remplacer les switches des radios
// buttons […] utiliser un autre icône de droite pour différencier. Mais dans tous les cas le switch aura toujours 2 valeurs »), « Activé » et
// « Désactivé », replié sur sa ligne comme tout réglage (DropRow) ; à son bord droit l'icône d'un interrupteur, colorée quand il est allumé. La piste
// et son rond, qui y étaient depuis le 2026-12-23, sont partis. À la manette, replié, GAUCHE et DROITE le basculent.
//
// Désactivé : grisé, SA RAISON DANS `note` (chantier 81 : jamais caché ; le porteur, 2026-12-08 : la description ne change jamais, RowNote) —
// `help` reste ce qu'il fait. PLUSIEURS CHOSES À CHOISIR DANS UN ENSEMBLE SONT DES CASES (CheckRow), pas des interrupteurs.
export function SwitchRow({ id, label, help = null, note = null, checked, disabled = false, onChange }) {
    const { t } = useTranslation();
    const now = checked ? "on" : "off";

    return <SelectRow id={id} kind={now} label={label} help={help} note={note} value={now} disabled={disabled}
        options={[{ value: "on", label: t("settings.switchOn") }, { value: "off", label: t("settings.switchOff") }]} onChange={(next) => onChange(next === "on")} />;
}
