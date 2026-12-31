import React from "react";

// UNE LIGNE DE JOURNAL (la charte des bandes, « Journaux » : « la gravité a sa couleur et son mot : on repère une erreur sans tout
// lire ») : son heure, son niveau, puis son message, sur la même ligne quand l'écran est large. `level` : le niveau tel que le
// journal l'écrit ; `name`, dans la langue de la page.
const TONES = { INFO: "sky", WARN: "amber", WARNING: "amber", ERROR: "rose", FATAL: "rose", PANIC: "rose" };

export function LogRow({ time = null, level = "", name, text }) {
    return (
        <div className={`gf-row gf-log tone-${TONES[String(level).toUpperCase()] || "slate"}`}>
            <time>{time}</time>
            <em>{name}</em>
            <span>{text}</span>
        </div>
    );
}
