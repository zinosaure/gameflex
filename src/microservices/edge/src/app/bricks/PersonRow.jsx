import React from "react";
import { Avatar } from "./Avatar.jsx";
import { RowText } from "./RowText.jsx";
import { Sign } from "./Sign.jsx";

// QUELQU'UN, SUR UNE LIGNE QUI NE S'OUVRE PAS : son avatar, son nom, ce qu'il tient dessous (`value`). Sans nom, une place : `icon` à
// la place de l'avatar. Une personne dont la ligne agit ou s'ouvre est une NavRow, l'avatar en `lead` ; une demande à répondre, une RequestRow.
export function PersonRow({ name = "", label = name, icon = "bi-controller", value = null, help = null }) {
    return (
        <div className="gf-row">
            {name ? <Avatar name={name} /> : <Sign icon={icon} />}
            <RowText label={label} value={value} help={help} />
        </div>
    );
}
