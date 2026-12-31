import React, { useEffect, useLayoutEffect, useRef } from "react";
import { bequeathLight, FOLD_MS, focusElement, pushScreenBack, revealWhole } from "../libs/input.js";
import { InListing } from "../globals/listing.js";
import { Fold } from "./Fold.jsx";
import { RowText } from "./RowText.jsx";
import { Rows } from "./Rows.jsx";

// UNE LIGNE QUI S'OUVRE SUR PLACE, COMME UNE BANDE (le porteur, 2026-12-29, sur le tableau des membres : « au lieu d'afficher les boutons tu
// affiches les liens comme sur les bandes. Essaie d'adapter ça partout où c'est possible ») : ce qu'on peut faire d'un élément d'une
// liste est dessous, une ligne par geste — un trait entre deux, le chevron quand elle ouvre une page, rouge quand elle détruit —, sans
// quitter la liste. PLUS DE BOUTONS SOUS UNE LIGNE, et plus de page qui ne fait que porter des liens : une page reste pour ce qui se
// remplit, se cherche ou se regarde, et la ligne y mène.
//
// `open`, `onToggle` : une seule s'ouvre à la fois, c'est la liste qui le tient — dans l'adresse pour une page des réglages
// (settings/SettingsPage.jsx, useOpenRow) : on la retrouve ouverte en revenant d'un de ses liens. Sa couleur est celle de sa section
// (`tone` la remplace). `children` : d'abord ce qu'on en sait que sa ligne ne dit pas (InfoRow), puis ses gestes (NavRow), puis ce qui
// détruit (DangerRow). Le reste est d'une NavRow : `lead`, `value`, `help`, les marques.
//
// À LA MANETTE : A l'ouvre, la lumière va à son premier geste ; B la referme et revient sur elle. Retirée de sa liste, elle laisse la
// lumière à sa voisine.
export function BandRow({ id, label, value = null, state = undefined, help = null, lead = null, tone = null, open, onToggle, disabled = false, children, ...marks }) {
    const row = useRef(null);
    const head = useRef(null);
    const links = useRef(null);
    const asked = useRef(false);

    // Ouverte d'ici, la lumière va à son premier geste, et la ligne se montre en entier ; retrouvée ouverte, la page la pose où elle était.
    useEffect(() => {
        if (!open || !asked.current) {
            return undefined;
        }
        asked.current = false;
        focusElement(links.current.querySelector("[data-nav]:not(:disabled)") || head.current);
        const timer = setTimeout(() => revealWhole(row.current), FOLD_MS);

        return () => clearTimeout(timer);
    }, [open]);

    useLayoutEffect(() => {
        const element = row.current;

        return () => {
            const next = element.nextElementSibling || element.previousElementSibling;

            bequeathLight(element, next?.querySelector("[data-nav]") || null);
        };
    }, []);

    // B, dans ses lignes, la referme ; le reste de la manette va à l'écran.
    const dropBack = useRef(null);
    useEffect(() => () => dropBack.current?.(), []);
    const enter = () => {
        dropBack.current = dropBack.current || pushScreenBack(() => {
            focusElement(head.current);
            onToggle();
        });
    };
    const leave = (event) => {
        if (!links.current?.contains(event.relatedTarget)) {
            dropBack.current?.();
            dropBack.current = null;
        }
    };

    return (
        <div ref={row} className={`gf-band-row ${open ? "open" : ""} ${tone ? `tone-${tone}` : ""}`}>
            <button ref={head} type="button" className="gf-row" data-nav data-key={id} aria-expanded={open} disabled={disabled} onClick={() => {
                asked.current = !open;
                onToggle();
            }}>
                {lead}
                <RowText label={label} value={value} state={state} help={help} {...marks} />
                <i className="bi bi-chevron-down gf-row-end" aria-hidden="true"></i>
            </button>
            {/* Ses lignes sont celles d'une bande, pas d'une liste : leur valeur est sous leur titre. */}
            <div ref={links} onFocus={enter} onBlur={leave}>
                <InListing.Provider value={false}><Fold open={open}>{open && <Rows>{children}</Rows>}</Fold></InListing.Provider>
            </div>
        </div>
    );
}
