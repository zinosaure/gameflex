import { dayRange, localeOf, playTime, shortDay } from "./format.js";

// LE TEMPS DE JEU EN COLONNES (bricks/Columns.jsx), d'après les heures que rend le service des comptes (`hours`, usage.go : le début
// de chaque heure où une partie a commencé, en UTC, et le temps de ces parties). LES JOURS SONT CEUX DE QUI REGARDE : c'est ici
// qu'ils se coupent. Un mois ou moins, une colonne par jour ; six mois, par semaine ; trois ans, par mois ; au-delà, par année.
const MONDAY = 6;
const at = (date, change = {}) => new Date(change.year ?? date.getFullYear(), change.month ?? date.getMonth(), change.day ?? date.getDate());
const STARTS = {
    day: (date) => at(date),
    week: (date) => at(date, { day: date.getDate() - (date.getDay() + MONDAY) % 7 }),
    month: (date) => at(date, { day: 1 }),
    year: (date) => at(date, { month: 0, day: 1 }),
};
const NEXT = {
    day: (date) => at(date, { day: date.getDate() + 1 }),
    week: (date) => at(date, { day: date.getDate() + 7 }),
    month: (date) => at(date, { month: date.getMonth() + 1 }),
    year: (date) => at(date, { year: date.getFullYear() + 1 }),
};
const DAY_MS = 24 * 60 * 60 * 1000;
const UNITS = [["day", 31], ["week", 26 * 7], ["month", 36 * 31], ["year", Infinity]];
// Combien de noms tiennent sous les colonnes d'un téléphone, selon ce qu'ils disent.
const NAMES = { day: 4, week: 4, month: 8, year: 8 };

const isoDay = (date) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
const written = (date, language, options) => date.toLocaleDateString(localeOf(language), options);

// Le nom entier d'une colonne : « samedi 27 décembre 2026 », « 22-28 décembre 2026 », « décembre 2026 », « 2026 ».
const longName = (unit, date, language) => ({
    day: () => written(date, language, { weekday: "long", day: "numeric", month: "long", year: "numeric" }),
    week: () => dayRange(isoDay(date), isoDay(at(date, { day: date.getDate() + 6 })), language),
    month: () => written(date, language, { month: "long", year: "numeric" }),
    year: () => written(date, language, { year: "numeric" }),
}[unit]());

// Et le court : une semaine de jours a les siens (« lun. »), sinon le jour, le mois ou l'année.
const shortName = (unit, date, language, few) => ({
    day: () => (few ? written(date, language, { weekday: "short" }) : shortDay(date, language)),
    week: () => shortDay(date, language),
    month: () => written(date, language, { month: "short" }),
    year: () => written(date, language, { year: "numeric" }),
}[unit]());

// LES TRAITS QUI LE MESURENT : deux ou trois, à des durées qu'on lit d'un coup (minutes, puis heures).
const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 180, 300, 600, 1200, 3000, 6000, 12000, 30000];

function ticksOf(seconds) {
    const step = (STEPS.find((minutes) => seconds / 60 <= minutes * 3) || Math.ceil(seconds / 180)) * 60;
    const count = Math.max(1, Math.ceil(seconds / step));

    return { top: count * step, ticks: Array.from({ length: count + 1 }, (_, index) => ({ at: index / count, label: index ? playTime(index * step) : "0" })) };
}

// `period` : { from, to }, deux jours écrits AAAA-MM-JJ, l'un ou l'autre absent. Rend { unit, columns, ticks, top }, ou null sans partie.
export function usageColumns(hours, period, language) {
    if (!hours?.length) {
        return null;
    }
    const played = hours.map((hour) => [new Date(hour.at), hour.seconds]);
    const last = STARTS.day(period.to ? new Date(`${period.to}T00:00:00`) : new Date());
    const wanted = STARTS.day(period.from ? new Date(`${period.from}T00:00:00`) : played[0][0]);
    // Sans début choisi, une semaine au moins : une seule colonne ne dessine rien.
    const first = period.from ? wanted : new Date(Math.min(wanted, at(last, { day: last.getDate() - 6 })));
    const [unit] = UNITS.find(([, days]) => Math.round((last - first) / DAY_MS) + 1 <= days);
    const columns = [];

    for (let start = STARTS[unit](first); start <= last; start = NEXT[unit](start)) {
        columns.push({ start, value: 0 });
    }
    played.forEach(([hour, seconds]) => {
        const column = columns.filter(({ start }) => start <= hour).pop();

        if (column) {
            column.value += seconds;
        }
    });
    const few = unit === "day" && columns.length <= 7;
    const every = few ? 1 : Math.ceil(columns.length / NAMES[unit]);

    return {
        unit, ...ticksOf(Math.max(...columns.map((column) => column.value))),
        columns: columns.map(({ start, value }, index) => ({
            key: isoDay(start), value, told: playTime(value), long: longName(unit, start, language), name: index % every ? "" : shortName(unit, start, language, few),
        })),
    };
}
