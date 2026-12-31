import React, { useContext, useLayoutEffect, useRef, useState } from "react";
import { PageHeading, SENSES, SenseTone } from "../globals/sections.js";

// UNE SECTION : son titre, précédé du trait de sa couleur, sa description, puis ce qu'elle contient — des lignes dans
// `Rows`, ou ce qui s'y pose seul (un texte, des cartes, des chiffres). Pas de boîte (pieces.css, `.gf-section`).
// `sense` : ce que fait la section (globals/sections.js) — la couleur de son trait et de ce qu'elle contient ; sans lui,
// celle de la bande où est la page.
// `badge` : ce qui suit le titre.
// `disabled` : la section reste à l'écran, grisée et inerte, comme une ligne désactivée (SwitchRow) — ce qu'elle règle
// ne vaut pas dans le choix du moment (le VPN quand il n'est pas l'intégré).
// `help` : CHAQUE SECTION TITRÉE A SA DESCRIPTION SOUS SON TITRE (chantier 81 ; le porteur, 2026-12-08 : « Il faut que
// chaque section ait une description », `#888`) — une phrase, ce que la section permet ou montre. Sans elle, la console
// le dit (`[section]`, comme `[i18n]` pour une clé absente), hors de la version publiée : une épreuve le voit.
// LA PREMIÈRE SECTION D'UNE PAGE, SI ELLE PORTE SON NOM, NE LE RÉPÈTE PAS (la charte des bandes) : son contenu suit le titre de la page ; sa
// description aussi, quand la page n'a rien dit d'elle-même.
const reportMissing = process.env.NODE_ENV !== "production";

export function Section({ title = null, help = null, badge = null, sense = null, disabled = false, className = "", children }) {
    if (reportMissing && title && !help) {
        console.warn(`[section] sans description : ${typeof title === "string" ? title : "(titre)"}`);
    }

    const page = useContext(PageHeading);
    const box = useRef(null);
    const [leads, setLeads] = useState(true);
    const same = typeof title === "string" && title === page.title;
    // Seulement la première de la page : plus bas, son titre dit qu'on y revient.
    useLayoutEffect(() => {
        if (same) {
            setLeads(box.current.closest(".gf-content, .play-lines")?.querySelector(".gf-section") === box.current);
        }
    });
    const heading = same && leads ? null : title;
    const told = same && leads && page.told ? null : help;

    return (
        <section ref={box} className={`gf-section ${heading ? "" : "gf-untitled"} ${sense ? `tone-${SENSES[sense]}` : ""} ${disabled ? "gf-off" : ""} ${className}`} inert={disabled ? "" : undefined}
            aria-disabled={disabled || undefined}>
            {heading && <h2 className="gf-title"><span>{heading}</span>{badge && <span className="gf-title-mark">{badge}</span>}</h2>}
            {told && <p className="gf-help">{told}</p>}
            {sense ? <SenseTone.Provider value={SENSES[sense]}>{children}</SenseTone.Provider> : children}
        </section>
    );
}
