import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ICON_BUTTON, useButton } from "../libs/ui.js";
import { reasonOf } from "../ui/Forms.jsx";
import { StackRow } from "./StackRow.jsx";

// UN CODE À CHIFFRES : LES MÊMES CASES, QU'ON LE MONTRE OU QU'ON LE TAPE (la charte des bandes) — un code d'appairage (6), celui de
// la double authentification (6), un code PIN (4). Un écart au milieu : on le lit et on le recopie en deux fois.
//
// `CodeCells` les montre ; copiées, elles se collent sans espace (le porteur, 2026-11-30 : un seul mot, `aria-label`).
export function CodeCells({ id = undefined, value = "", length = value.length, secret = false, at = -1, label = undefined }) {
    return (
        <span className="gf-cells" data-key={id} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : "true"}>
            {Array.from({ length }, (_, index) => (
                <span key={index} className={`${index === at ? "at" : ""} ${index === length / 2 ? "gf-half" : ""}`}>{value[index] ? (secret ? "•" : value[index]) : ""}</span>
            ))}
        </span>
    );
}

// `CodeField` le fait taper : un vrai champ, transparent, sur ses cases — le clavier de l'appareil, le code qu'un téléphone
// propose, le clavier à l'écran d'une manette (shell/Keyboard.jsx) y écrivent comme ailleurs. SEUL SUR SON ÉCRAN, LE DERNIER
// CHIFFRE L'ENVOIE (`onDone(code)`) : il n'y a rien à relire, et le bouton qu'on cherchait n'est plus là ; parmi d'autres champs,
// c'est le bouton du formulaire (CodeRow). `secret` : un code PIN, des points à la place des chiffres. `refused` : le dernier essai,
// en rouge ; qui l'affiche repart d'un champ vide. `busy` : le code part ; le champ garde le curseur, et le clavier du téléphone reste
// ouvert pour un second essai. `eager` : l'écran n'a que ce champ, il l'a d'emblée (un écran fermé par un
// code). Un code collé avec son espace (« 482 913 ») s'écrit sans.
export function CodeField({ id, length = 6, value, label, secret = false, refused = false, disabled = false, busy = false, eager = false, onChange, onDone = null }) {
    const field = useRef(null);
    const [inside, setInside] = useState(false);

    useEffect(() => {
        if (eager) {
            field.current?.focus({ preventScroll: true });
        }
    }, [eager]);

    return (
        <span className={`gf-code ${refused ? "bad" : ""} ${disabled ? "gf-off" : ""} ${busy ? "gf-busy" : ""}`}>
            <CodeCells value={value} length={length} secret={secret} at={inside ? Math.min(value.length, length - 1) : -1} />
            <input ref={field} id={id} type={secret ? "password" : "text"} inputMode="numeric" autoComplete={secret ? "off" : "one-time-code"} value={value} disabled={disabled} readOnly={busy}
                data-nav data-key={id} name={id}
                aria-label={label} aria-invalid={refused || undefined} onFocus={() => setInside(true)} onBlur={() => setInside(false)} onChange={(event) => {
                    const next = event.target.value.replace(/\D/g, "").slice(0, length);

                    onChange(next);

                    if (next.length === length && next !== value) {
                        onDone?.(next);
                    }
                }} />
        </span>
    );
}

// `CodeRow` : un code parmi les champs d'un formulaire (`context`, formContext ; `name`, son nom dans les valeurs), comme TextRow :
// son nom au-dessus, son aide dessous, ou ce qui y est faux.
export function CodeRow({ id, name, label, help = null, context, length = 6, secret = false }) {
    const reason = reasonOf(context, name);

    return (
        <StackRow label={label} name={id} help={reason.off || help} problem={reason.bad}>
            <CodeField id={id} label={label} length={length} secret={secret} value={context.values[name] || ""} refused={Boolean(reason.bad)} disabled={Boolean(reason.off)}
                onChange={(next) => context.setValues({ [name]: next })} />
        </StackRow>
    );
}

// `CodeShown` : un code à soi, qu'on relit (mon code PIN de fédération) : ses points, et l'œil qui le montre.
export function CodeShown({ id, label, value }) {
    const { t } = useTranslation();
    const button = useButton();
    const [shown, setShown] = useState(false);

    return (
        <div className="gf-row gf-field">
            <span className="gf-field-label">{label}</span>
            <div className="gf-code-shown">
                <CodeCells id={id} value={value} secret={!shown} label={shown ? value : label} />
                <button type="button" className={`${ICON_BUTTON} ${button("other")}`} data-nav data-key={`${id}-show`} aria-pressed={shown}
                    aria-label={t(shown ? "keyboard.hide" : "keyboard.show")} title={t(shown ? "keyboard.hide" : "keyboard.show")}
                    onClick={() => setShown(!shown)}><i className={`bi ${shown ? "bi-eye-slash" : "bi-eye"}`} aria-hidden="true"></i></button>
            </div>
        </div>
    );
}
