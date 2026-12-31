import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { dayRange } from "../libs/format.js";
import { Calendar, isoDay } from "./Calendar.jsx";
import { DropRow } from "./DropRow.jsx";
import { Radio } from "./RadioRow.jsx";

// UNE PÉRIODE, REPLIÉE SUR SA LIGNE comme tout choix (DropRow ; le porteur, 2026-12-26 : « Remplace la période par skeleton
// Calendar/Date » ; un seul calendrier depuis la charte des bandes, 2026-12-29) : les plus demandées d'un toucher — les sept derniers
// jours, ce mois-ci, tout —, ou des dates, un début et une fin sur le calendrier qui paraît alors dessous. `from`, `to` : deux jours
// AAAA-MM-JJ, le dernier compris ; vides, tout. Aucun jour après aujourd'hui. Les données d'utilisation et les Journaux la prennent.
const daysAgo = (count) => {
    const day = new Date();
    day.setDate(day.getDate() - count);

    return isoDay(day);
};

export function DateRangeRow({ id, from, to, onChange }) {
    const { t, i18n } = useTranslation();
    const today = isoDay(new Date());
    const presets = { week: [daysAgo(6), today], month: [`${today.slice(0, 8)}01`, today], all: ["", ""] };
    const chosen = Object.keys(presets).find((name) => presets[name][0] === from && presets[name][1] === to) || null;

    return (
        <DropRow id={id} label={t("calendar.period")} kind="period" value={chosen ? t(`calendar.${chosen}`) : dayRange(from || to, to || from, i18n.language)}>
            {(close) => <Periods id={id} presets={presets} chosen={chosen} from={from} to={to} max={today} onChange={onChange} close={close} />}
        </DropRow>
    );
}

function Periods({ id, presets, chosen, from, to, max, onChange, close }) {
    const { t } = useTranslation();
    const [dates, setDates] = useState(!chosen);

    return (
        <div role="radiogroup" aria-label={t("calendar.period")}>
            {Object.keys(presets).map((name) => (
                <Radio key={name} id={`${id}-${name}`} label={t(`calendar.${name}`)} chosen={!dates && name === chosen} onPick={() => {
                    onChange(...presets[name]);
                    close();
                }} />
            ))}
            <Radio id={`${id}-dates`} label={t("calendar.dates")} help={t("calendar.datesHelp")} chosen={dates} onPick={() => setDates(true)} />
            {dates && <div className="gf-drop-block"><Calendar id={id} from={from} to={to} max={max} onChange={onChange} /></div>}
        </div>
    );
}
