import React, { Children, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLayoutKind } from "../libs/layout.js";

// DES CARTES QUI DÉFILENT (la charte des bandes, 2026-12-29 ; le porteur : « affiche ces éléments en slides ») : ce qui a une image
// — une sauvegarde, un jeu, une partie en direct — se pose sur une file, qu'on fait glisser au doigt, à la molette, par UN LONG
// BOUTON DE CHAQUE CÔTÉ, À TOUTE SA HAUTEUR (« des boutons (flèches) gauche/droit qui prennent 100 % en hauteur »), ou à la croix
// de la manette : passer d'une carte à l'autre fait défiler la file (`data-slides`, libs/input.js). Aucun repère de page (« tu
// peux enlever l'indicator, on gagnera plus de place comme ça »). Quand tout tient, les boutons s'effacent ; à un bout, le sien
// s'éteint.
//
// ELLE COMMENCE PAR LA PREMIÈRE, même quand ses cartes arrivent l'une après l'autre : le navigateur, lui, resterait sur celle
// qu'il montrait. Dès qu'on y a touché, elle reste où on l'a mise.
//
// COMBIEN SE VOIENT À LA FOIS suit leur sorte et la disposition ; un petit téléphone couché en montre une de moins : un nom doit se
// lire en entier.
const SHOWN = {
    save: { portrait: 2, short: 3, other: 4 },
    game: { portrait: 2, short: 3, other: 4 },
    live: { portrait: 1, short: 2, other: 2 },
};
const NARROW = 700;

export function Slides({ kind = "game", shown = SHOWN[kind], children }) {
    const { t } = useTranslation();
    const layout = useLayoutKind();
    const file = useRef(null);
    const moved = useRef(false);
    const [ends, setEnds] = useState({ start: true, end: true });
    const cards = Children.toArray(children);
    const order = cards.map((card) => card.key).join("|");
    const wanted = shown[layout] ?? shown.other;
    const visible = layout === "short" && window.innerWidth < NARROW ? Math.max(1, wanted - 1) : wanted;

    // UNE FILE QUI PART SE MESURE ENCORE UNE FOIS : le navigateur dit sa nouvelle taille, zéro, avant que son observateur ne soit retiré (la feuille
    // « Continuer » refermée). Il n'y a plus rien à lire (`#1082`).
    const measure = useCallback(() => {
        if (!file.current) {
            return;
        }
        const { scrollLeft, scrollWidth, clientWidth } = file.current;
        const start = scrollLeft < 4;
        const end = scrollLeft >= scrollWidth - clientWidth - 4;

        setEnds((before) => (before.start === start && before.end === end ? before : { start, end }));
    }, []);

    useEffect(() => {
        measure();

        if (typeof ResizeObserver === "undefined") {
            return undefined;
        }
        const observer = new ResizeObserver(measure);
        observer.observe(file.current);

        return () => observer.disconnect();
    }, [measure, cards.length, visible]);

    useLayoutEffect(() => {
        if (!moved.current) {
            file.current.scrollLeft = 0;
        }
    }, [order]);
    const touch = () => {
        moved.current = true;
    };

    const push = (step) => file.current.scrollBy({ left: step * file.current.clientWidth, behavior: "smooth" });

    return (
        <div className={`gf-slides ${cards.length <= visible ? "gf-alone" : ""}`} style={{ "--shown": visible }} onPointerDown={touch} onWheel={touch} onFocus={touch}>
            {/* Ces deux boutons sont au doigt et à la souris : la croix, elle, va de carte en carte. */}
            <button type="button" className="gf-push" tabIndex={-1} disabled={ends.start} aria-label={t("slides.before")} title={t("slides.before")}
                onClick={() => push(-1)}><i className="bi bi-chevron-left"></i></button>
            <div ref={file} className="gf-slides-row" data-slides onScroll={measure}>{cards}</div>
            <button type="button" className="gf-push" tabIndex={-1} disabled={ends.end} aria-label={t("slides.after")} title={t("slides.after")}
                onClick={() => push(1)}><i className="bi bi-chevron-right"></i></button>
        </div>
    );
}
