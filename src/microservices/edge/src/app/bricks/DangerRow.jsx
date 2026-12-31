import React from "react";
import NavRow from "./NavRow.jsx";
import { useConfirm } from "./use-confirm.jsx";

// UN GESTE QUI DÉTRUIT : une ligne rouge de la section « Danger », qui pose sa question au bas de l'écran (useConfirm), son
// bouton rouge ; grisée quand le geste n'est pas disponible, sa raison en `help`. `question` : le texte de la question, son
// titre étant le geste lui-même (`label`). `pending` : le geste confirmé est en cours, comme toute NavRow. `body` : un contenu
// à la place de la question, pour un champ à remplir avant de confirmer (le mot de passe redemandé pour désactiver son
// compte, `#853`) — celui de `useConfirm`, qui garde ce qu'il lit jusqu'à la confirmation. `opens` : ce que dit son bord droit
// (NavRow) — la poubelle, le geste qui retire quelque chose ; `confirm`, « ? », celui qui remet à zéro ou qui arrête.
export function DangerRow({ id, label, help = null, question = null, body = null, confirmLabel = null, disabled = false, pending = false, opens = "delete", onConfirm }) {
    const confirm = useConfirm();

    return (
        <NavRow id={`${id}-ask`} label={label} help={help} danger={!disabled} disabled={disabled} pending={pending} opens={opens}
            onOpen={() => confirm({ title: label, message: question, body, confirmLabel: confirmLabel || label, danger: true, onConfirm })} />
    );
}
