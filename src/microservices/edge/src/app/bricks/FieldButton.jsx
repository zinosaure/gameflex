import React from "react";
import { useButton } from "../libs/ui.js";
import { Working } from "../ui/Forms.jsx";

// LE BOUTON D'UN CHAMP (copier, chercher, détecter…) : SOUS LE CHAMP, SUR TOUTE SA LARGEUR, ET SON TEXTE (le porteur,
// 2026-12-09 : « pour les champs qui on des bouton en input-group ou juste à côté en flex. Faire passer le bouton en
// dessous du champ et en w-100 avec du texte et non du icône ») — avant, une icône seule accolée au champ (IconAddon,
// 2026-11-13). StackRow le pose sous son contrôle (`addon`). Le geste seul d'une section est le même bouton (ActionButton).
//
// `pending` : il est en cours — quatre traits à la place de son texte, ou ce qu'on en sait (`told`). Il garde alors la lumière d'une
// manette : un bouton désactivé la perdrait.
export function FieldButton({ id, label, kind = "other", disabled = false, pending = false, told = null, onClick }) {
    const button = useButton();

    return (
        <button type="button" className={`${button(kind)} w-100`} data-nav data-key={id} disabled={disabled} aria-busy={pending || undefined} aria-disabled={pending || undefined}
            aria-label={pending && typeof label === "string" ? label : undefined} onClick={pending ? undefined : onClick}>
            {pending ? told || <Working /> : label}
        </button>
    );
}
