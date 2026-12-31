import React from "react";
import { fieldContext, Form, NewPassword, reasonOf } from "../ui/Forms.jsx";
import { StackRow } from "./StackRow.jsx";

// UN CHAMP DE TEXTE (Form.Text, Form.Password, Form.IntFloat, Form.Longtext de Skeleton) dans le contexte d'un formulaire
// (`context`, formContext) ou seul (`value` + `onChange`). `kind` : text, password, new-password (un mot de passe choisi, sa
// jauge et la règle : NewPassword, chantier 55), number, longtext. CE QUE DIT SA RÈGLE (son Ruleset) SE LIT DESSOUS, à la
// place de son aide (reasonOf) : pourquoi il est désactivé, ou, en rouge, ce qui y est faux.
export function TextRow({ id, label, help = null, context = null, value = "", onChange = () => {}, kind = "text", props = {}, addon = null, min, max, step }) {
    const own = context || fieldContext(id, value, onChange);
    // DES NOMS, DES TITRES, DES ADRESSES : le navigateur les soulignait en rouge, sa langue n'étant pas la leur. Une note, elle, se relit.
    const field = { id, "data-nav": true, "data-key": id, autoComplete: "off", spellCheck: kind === "longtext", "aria-label": typeof label === "string" ? label : undefined, ...props };
    const reason = reasonOf(own, id);

    return (
        <StackRow label={label} name={field.id} help={reason.off || help} problem={reason.bad} addon={addon}>
            {kind === "password" ? <Form.Password name={id} context={own} props={field} />
                : kind === "new-password" ? <NewPassword name={id} context={own} props={field} />
                    : kind === "number" ? <Form.IntFloat name={id} context={own} min={min} max={max} step={step} props={field} />
                        : kind === "longtext" ? <Form.Longtext name={id} context={own} props={field} />
                            : <Form.Text name={id} context={own} props={field} />}
        </StackRow>
    );
}
