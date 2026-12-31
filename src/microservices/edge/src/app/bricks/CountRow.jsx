import React, { useRef } from "react";
import { useTranslation } from "react-i18next";
import { ICON_BUTTON, useButton } from "../libs/ui.js";
import { DropRow } from "./DropRow.jsx";
import { useSteps } from "./use-steps.js";

// UN PETIT NOMBRE, UN DE PLUS OU DE MOINS, replié sur sa ligne comme tout réglage (DropRow) ; ouvert, « − 2 + » (le porteur, 2026-12-30, à la place
// de deux glissières de huit crans : « Remplace Manette par partie et Parties en même temps par des input increase/decrease », puis « les mettre
// comme pour les radios buttons et switch »). Une grandeur, une opacité, une pente, une taille, est une glissière (RangeRow).
//
// `text` : la valeur en mots (« Sans limite ») ; sans lui, le nombre. À LA MANETTE, repliée ou ouverte, GAUCHE en retire un, DROITE en ajoute un. Au
// bout, le bouton qui ne mène plus à rien est grisé.
export function CountRow({ id, label, help = null, note = null, value, min = 0, max, text = null, disabled = false, onChange }) {
    const step = (by) => {
        const next = value + by;

        if (next < min || next > max) {
            return false;
        }
        onChange(next);

        return true;
    };

    return (
        <DropRow id={id} label={label} kind="count" value={text ?? value} help={help} note={note} disabled={disabled} onStep={step}>
            {() => <Counter id={id} label={label} value={value} min={min} max={max} text={text} onStep={step} />}
        </DropRow>
    );
}

function Counter({ id, label, value, min, max, text, onStep }) {
    const { t } = useTranslation();
    const button = useButton();
    const line = useRef(null);
    useSteps(line, onStep);
    const press = (by, icon, name) => (
        <button type="button" className={`${ICON_BUTTON} ${button("other")}`} tabIndex={-1} aria-label={t(name)} title={t(name)} disabled={value + by < min || value + by > max}
            onClick={() => onStep(by)}><i className={`bi ${icon}`}></i></button>
    );

    return (
        <div ref={line} role="spinbutton" tabIndex={0} className="gf-row gf-set gf-counter" data-nav data-key={`${id}-count`} data-steps="" aria-label={typeof label === "string" ? label : undefined}
            aria-valuenow={value} aria-valuemin={min} aria-valuemax={max} aria-valuetext={text ?? undefined}>
            {press(-1, "bi-dash-lg", "count.less")}
            <b aria-hidden="true">{value}</b>
            {press(1, "bi-plus-lg", "count.more")}
        </div>
    );
}
