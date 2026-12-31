import React from "react";

// L'INSIGNE DE L'ADMINISTRATION, défini ICI une fois : à côté du nom d'un administrateur, partout où un compte se nomme (AccountName) —
// dans Mon compte aussi, à la place du mot « Administrateur » (le porteur, 2026-12-30). `label` : ce qu'il dit à un lecteur d'écran, et dans
// sa bulle.
export function AdminMark({ label }) {
    return <i className="bi bi-patch-check-fill gf-mark gf-state-success" role="img" aria-label={label} title={label}></i>;
}
