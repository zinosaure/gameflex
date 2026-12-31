import React from "react";
import { subtitleLines } from "../globals/subtitles.jsx";

// PLUSIEURS CHOSES À LA FOIS, UNE PILE DE CASES, partout la même (le porteur, 2026-12-29 : « Mets les "plusieurs à là fois"
// en stack checkbox ») : les filtres d'une liste, les consoles d'un membre, ce qu'une connexion partage. `partial` : la case
// qui en tient d'autres, quand certaines seulement sont cochées ; `child` : une de celles qu'elle tient, en retrait. Toute la
// ligne se touche, A la coche. Désactivée : grisée, sa raison en `help`.
export function CheckRow({ id, label, help = null, checked, partial = false, child = false, disabled = false, onChange }) {
    return (
        <button type="button" role="checkbox" aria-checked={partial ? "mixed" : Boolean(checked)} className={`gf-row gf-set ${child ? "gf-check-child" : ""}`} data-nav data-key={id}
            disabled={disabled} onClick={() => onChange(partial || !checked)}>
            <span className="gf-box" aria-hidden="true"><i className="bi bi-check-lg"></i></span>
            <span className="gf-row-text">
                <span className="gf-row-label">{label}</span>
                {subtitleLines(help)}
            </span>
        </button>
    );
}
