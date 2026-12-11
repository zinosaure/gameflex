import React from "react";
import NavRow from "./NavRow.jsx";
import { useConfirm } from "./use-confirm.jsx";

// UN GESTE QUI DÉTRUIT : une ligne rouge (une NavRow) de la section « Danger », qui ouvre la fenêtre de confirmation
// de Skeleton — « ? » à son bord droit (`opens="confirm"`) ; grisée quand le geste n'est pas disponible, sa raison en
// `help`. `question` : le texte de la
// fenêtre, son titre étant le geste lui-même (`label`).
// `pending` : le geste confirmé est en cours — la pastille devient la roue, comme toute NavRow.
// `body` : un contenu à la place de la question, pour un champ à remplir avant de confirmer (le mot de passe redemandé
// pour désactiver son compte, `#853`) — celui de `useConfirm`, qui garde ce qu'il lit jusqu'à la confirmation.
export function DangerRow({ id, icon = "bi-trash", label, help = null, question = null, body = null, confirmLabel = null, disabled = false, pending = false, onConfirm }) {
    const confirm = useConfirm();

    return (
        <NavRow id={`${id}-ask`} icon={icon} tone={disabled ? "slate" : "rose"} label={label} help={help} danger={!disabled} disabled={disabled} pending={pending} opens="confirm"
            onOpen={() => confirm({ title: label, message: question, body, confirmLabel: confirmLabel || label, onConfirm })} />
    );
}
