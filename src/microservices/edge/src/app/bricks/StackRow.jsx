import React from "react";
import { helpLines } from "../globals/subtitles.jsx";
import { Form } from "../ui/Forms.jsx";
import { RowNote } from "./RowNote.jsx";

// UNE LIGNE EMPILÉE : Form.Group de Skeleton (le libellé, l'aide) puis le contrôle sur toute la largeur, et son
// bouton (`addon`, un FieldButton) DESSOUS, sur toute la largeur aussi (le porteur, 2026-12-09 : « Faire passer le
// bouton en dessous du champ et en w-100 avec du texte et non du icône »). Pas d'icône. `note` : ce qui change avec la valeur, sous le contrôle
// (RowNote) — jamais dans `help`.
export function StackRow({ label, help, note = null, addon = null, children }) {
    return (
        <div className="list-group-item gf-row gf-row-stack">
            <Form.Group label={label} helpText={helpLines(help)} props={{ className: "mb-0 w-100" }}>
                {children}
                {addon && <div className="mt-2">{addon}</div>}
                <RowNote>{note}</RowNote>
            </Form.Group>
        </div>
    );
}
