import React from "react";

// UNE LIGNE FANTÔME, le temps qu'une liste se lise (Listing) : la forme d'une ligne — l'image s'il y en a une, un trait pour
// le libellé, un plus court pour ce qu'on en sait —, une lumière qui passe : la hauteur ne saute pas quand la liste arrive.
// `lead` : l'image de la vraie ligne — "cover" (une pochette), "thumb" (une vignette d'état), "avatar", ou rien ; `help` : son
// sous-titre. RIEN NE S'Y TOUCHE : ni bouton, ni `data-nav`. Les traits n'ont pas tous la même longueur (`index`).
const LENGTHS = [[62, 34], [48, 40], [70, 28], [54, 36], [40, 30]];
const LEADS = { cover: "gf-cover", thumb: "thumb ratio ratio-4x3", avatar: "gf-avatar" };

export function PlaceholderRow({ lead = null, help = true, index = 0 }) {
    const [label, detail] = LENGTHS[index % LENGTHS.length];

    return (
        <div className="gf-row gf-ghost" aria-hidden="true">
            {LEADS[lead] && <span className={LEADS[lead]}></span>}
            <span className="gf-row-text">
                <u style={{ width: `${label}%` }}></u>
                {help && <u style={{ width: `${detail}%` }}></u>}
            </span>
        </div>
    );
}
