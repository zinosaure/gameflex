import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { dayRange, monthName, weekdayNames } from "../libs/format.js";
import { ICON_BUTTON, useButton } from "../libs/ui.js";

// UN CALENDRIER, de mois en mois (la charte des bandes, 2026-12-29) : un seul jour (`single`), ou UNE PÉRIODE, QUI SE TOUCHE EN
// DEUX FOIS, son début puis sa fin (dans l'ordre qu'on veut). Les jours sont des textes, « AAAA-MM-JJ », vides quand rien n'est
// choisi : ceux que l'adresse d'une page et le serveur emploient. `min`, `max` : les jours au-delà se grisent. `years` : une
// liste des années à côté du mois, quand il faut remonter loin (la sortie d'un jeu).
//
// Chaque jour est un bouton (`data-nav`) : la croix les parcourt comme une grille. Aujourd'hui est souligné.
const pad = (number) => String(number).padStart(2, "0");
export const isoDay = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const dateOf = (day) => new Date(`${day}T00:00:00`);
const monthOf = (day) => day.slice(0, 7);
const shiftMonth = (month, step) => {
    const [year, number] = month.split("-").map(Number);

    return isoDay(new Date(year, number - 1 + step, 1)).slice(0, 7);
};

export function Calendar({ id, from = "", to = "", single = false, min = "", max = "", years = false, onChange }) {
    const { t, i18n } = useTranslation();
    const button = useButton();
    const today = isoDay(new Date());
    const [month, setMonth] = useState(() => monthOf(to || from || (max && max < today ? max : today)));
    // Le premier jour touché d'une période, en attendant le second.
    const [first, setFirst] = useState("");
    const [year, number] = month.split("-").map(Number);
    const count = new Date(year, number, 0).getDate();
    const blanks = (new Date(year, number - 1, 1).getDay() + 6) % 7;
    const days = Array.from({ length: count }, (_, index) => `${month}-${pad(index + 1)}`);
    const out = (day) => Boolean((min && day < min) || (max && day > max));
    const start = from || to;
    const end = to || from;

    // Une période posée d'ailleurs (« 7 jours ») se montre à son mois.
    const [shown, setShown] = useState(end);
    if (end !== shown) {
        setShown(end);

        if (end && !days.includes(end) && !days.includes(start)) {
            setMonth(monthOf(end));
        }
    }

    const pick = (day) => {
        if (single) {
            onChange(day, day);
        } else if (first) {
            setFirst("");
            onChange(...(first < day ? [first, day] : [day, first]));
        } else {
            setFirst(day);
            onChange(day, day);
        }
    };
    const move = (step, icon, label) => {
        const next = shiftMonth(month, step);
        const off = Boolean((min && next < monthOf(min)) || (max && next > monthOf(max)));

        return (
            <button type="button" className={`${ICON_BUTTON} ${button()}`} data-nav data-key={`${id}-${step < 0 ? "before" : "after"}`} aria-label={label} title={label} disabled={off}
                onClick={() => setMonth(next)}>
                <i className={`bi ${icon}`}></i>
            </button>
        );
    };
    const oldest = Number((min || "1950").slice(0, 4));
    const newest = Number((max || today).slice(0, 4));
    const length = start ? Math.round((dateOf(end) - dateOf(start)) / 86400000) + 1 : 0;

    return (
        <div className="gf-calendar">
            <div className="gf-calendar-head">
                {move(-1, "bi-chevron-left", t("calendar.before"))}
                {years ? (
                    <span>
                        <b>{monthName(month, i18n.language, false)}</b>
                        <select className="form-select" data-nav data-passes data-key={`${id}-year`} aria-label={t("calendar.year")} value={year}
                            onChange={(event) => setMonth(`${event.target.value}-${pad(number)}`)}>
                            {Array.from({ length: newest - oldest + 1 }, (_, index) => newest - index).map((option) => <option key={option} value={option}>{option}</option>)}
                        </select>
                    </span>
                ) : <b>{monthName(month, i18n.language)}</b>}
                {move(1, "bi-chevron-right", t("calendar.after"))}
            </div>
            <div className="gf-days">
                {weekdayNames(i18n.language).map((name) => <small key={name}>{name}</small>)}
                {Array.from({ length: blanks }, (_, index) => <span key={`blank-${index}`}></span>)}
                {days.map((day, index) => (
                    <button key={day} type="button" className={`${start && day >= start && day <= end ? "in" : ""} ${day === start || day === end ? "edge" : ""} ${day === today ? "today" : ""}`}
                        data-nav data-key={`${id}-${day}`} aria-pressed={Boolean(start) && day >= start && day <= end} disabled={out(day)} onClick={() => pick(day)}>{index + 1}</button>
                ))}
            </div>
            {!single && <p className="gf-calendar-said">{start ? `${dayRange(start, end, i18n.language)} • ${t("units.days", { count: length })}` : t("calendar.none")}</p>}
        </div>
    );
}
