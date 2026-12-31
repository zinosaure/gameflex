import React from "react";
import { DropRow } from "./DropRow.jsx";

// UNE GRANDEUR, SUR UNE GLISSIÈRE, repliée sur sa ligne comme tout réglage (DropRow ; le porteur, 2026-12-30 : « Même pour les glissières (input range)
// ça devrait être comme ça. C'est plus sécurisé ça évite qu'on fasse une fausse manip ») : sa piste n'est là qu'une fois la ligne ouverte, le doigt
// qui fait défiler la page ne la tire donc pas.
//
// `text` : la valeur en mots ou avec son signe (« Droites », « 40 % ») ; sans lui, le nombre et son unité. `unit` : elle S'ÉCRIT AUSSI, au bout de la
// piste, pour un nombre exact. `bounds` : ce que disent ses deux bouts, [gauche, droite]. À LA MANETTE, repliée ou ouverte, GAUCHE et DROITE la
// déplacent d'un pas (libs/input.js, stepRange).
export function RangeRow({ id, label, help = null, note = null, value, min, max, step = 1, unit = "", text = null, bounds = null, onChange, disabled = false }) {
    const current = Math.min(max, Math.max(min, Number(value) || 0));
    const share = max > min ? (current - min) / (max - min) * 100 : 0;
    const move = (by) => {
        const next = Math.min(max, Math.max(min, Math.round((current + by * step) / step) * step));

        if (next === current) {
            return false;
        }
        onChange(Number(next.toFixed(4)));

        return true;
    };

    return (
        <DropRow id={id} label={label} kind="size" value={text ?? `${value ?? min}${unit && `\u00a0${unit}`}`} help={help} note={note} disabled={disabled} onStep={move}>
            {() => (
                <div className="gf-row gf-set gf-range">
                    <input type="range" className="gf-track" name={id} value={current} min={min} max={max} step={step} data-nav data-key={`${id}-track`}
                        aria-label={typeof label === "string" ? label : undefined} aria-valuetext={typeof text === "string" ? text : undefined} style={{ "--v": `${share}%` }}
                        onChange={(event) => onChange(Number(event.target.value))} />
                    {unit && (
                        <span className="gf-range-value">
                            <input type="number" data-live="" value={value ?? min} min={min} max={max} step={step} tabIndex={-1} aria-label={typeof label === "string" ? label : undefined}
                                style={{ "--digits": String(max).length }} onChange={(event) => onChange(event.target.value)} />
                            {unit}
                        </span>
                    )}
                    {bounds && <div className="gf-bounds"><span>{bounds[0]}</span><span>{bounds[1]}</span></div>}
                </div>
            )}
        </DropRow>
    );
}
