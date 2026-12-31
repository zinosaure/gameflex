import React, { useContext, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { subtitleLines, valueLine } from "../globals/subtitles.jsx";
import { FOLD_MS, focusElement, pushScreenInput, revealWhole } from "../libs/input.js";
import { AutoMark, AutoSaved } from "./AutoMark.jsx";
import { Fold } from "./Fold.jsx";
import { matching } from "./Listing.jsx";
import { RowNote } from "./RowNote.jsx";
import { FoldedSteps, useSteps } from "./use-steps.js";

// UN RÉGLAGE, REPLIÉ SUR SA LIGNE : ce que partagent le choix d'une valeur (SelectRow), l'interrupteur (SwitchRow), le choix de plusieurs
// (MultiSelectRow), la période (DateRangeRow), le nombre (CountRow) et la glissière (RangeRow). TOUS PAREILS (le porteur, 2026-12-30 : « Titres
// (icône), Valeur (colorée), Sous-titres ») : son nom, sa valeur dessous, en couleur, son aide ; et à son bord droit l'icône de ce qu'il est
// (`kind`) : le rond d'un seul choix, l'interrupteur, la case de plusieurs, le calendrier, « ± » et les curseurs. JAMAIS DE VALEURS CÔTE À CÔTE,
// ni au bord droit.
//
// IL FAUT L'OUVRIR POUR LE CHANGER (le porteur, 2026-12-30, sur les glissières : « C'est plus sécurisé ça évite qu'on fasse une fausse manip sans se
// rendre compte et qu'on change les données »). Ouvert, il a le fond d'une ligne ouverte (BandRow), et dessous, à sa place, de quoi le changer :
// le même au doigt, à la souris, à la manette et sur GameFlex OS, où la liste du navigateur ne paraît pas (`#1035`).
//
// `value` : ce qui est choisi. `note` : ce qui change avec la valeur, sous la ligne (RowNote) ; `help` ne change jamais.
// `addon` : un geste sur ce choix (FieldButton), sous lui. `children(close)` : de quoi le changer ; `close` le replie, la lumière sur la ligne.
//
// À LA MANETTE : A l'ouvre, la lumière va sur ce qui est choisi et n'en sort plus (son calque, `data-nav-layer`) ; B le replie, avant
// tout autre. Replié, GAUCHE et DROITE le demandent à `onStep(pas)`, qui dit s'il l'a pris ; sinon la croix en sort. Au doigt et à la
// souris, toucher ailleurs le replie, une fois ce geste fait : la page ne bouge pas sous le doigt. Le décompte de l'enregistrement n'est pas ailleurs
// (save-countdown.jsx) : son « Annuler » laisse la ligne ouverte sur ce qu'il a remis.
const KINDS = { one: "bi-record-circle", on: "bi-toggle-on", off: "bi-toggle-off", several: "bi-check2-square", period: "bi-calendar3", count: "bi-plus-slash-minus", size: "bi-sliders" };

export function DropRow({ id, label, value, kind = "one", help = null, note = null, disabled = false, addon = null, onStep = null, children }) {
    const [open, setOpen] = useState(false);
    const box = useRef(null);
    const row = useRef(null);
    const list = useRef(null);
    const steps = useContext(FoldedSteps) && onStep !== null;

    useSteps(row, (step) => steps && !open && onStep(step));

    const close = (lit = true) => {
        setOpen(false);

        if (lit) {
            focusElement(row.current);
        }
    };
    useEffect(() => {
        if (!open) {
            return undefined;
        }
        const outside = (event) => !event.composedPath().some((one) => one === box.current || one.classList?.contains("gf-saving")) && close(false);
        const drop = pushScreenInput({ back: () => close(), switchTab: () => {}, select: () => {}, start: () => {} });
        // Jamais le champ d'une recherche : il ferait surgir le clavier d'un téléphone.
        requestAnimationFrame(() => focusElement(list.current?.querySelector('[aria-checked="true"]:not(:disabled)')
            || list.current?.querySelector('[data-nav]:not(:disabled):not([type="text"])')));
        document.addEventListener("click", outside);
        const timer = setTimeout(() => revealWhole(box.current), FOLD_MS);

        return () => {
            clearTimeout(timer);
            drop();
            document.removeEventListener("click", outside);
        };
    }, [open]);

    return (
        <div ref={box} className={`gf-drop ${open ? "open" : ""}`} data-kind={kind}>
            <button ref={row} type="button" className="gf-row" data-nav data-key={id} data-steps={steps ? "" : undefined} aria-expanded={open} disabled={disabled}
                onClick={() => (open ? close(false) : setOpen(true))}>
                <span className="gf-row-text">
                    <span className="gf-row-label">{label}<AutoMark /></span>
                    {valueLine(value)}
                    {subtitleLines(help)}
                    <RowNote>{note}</RowNote>
                </span>
                <i className={`bi ${KINDS[kind]} gf-row-end`} aria-hidden="true"></i>
            </button>
            <Fold open={open}>
                <div ref={list} className="gf-drop-list" data-nav-layer={open || undefined} aria-label={typeof label === "string" ? label : undefined}>
                    <AutoSaved.Provider value={false}>{open && children(close)}</AutoSaved.Provider>
                </div>
            </Fold>
            {addon && <div className="gf-gestures">{addon}</div>}
        </div>
    );
}

// AU-DELÀ DE DOUZE VALEURS, UNE RECHERCHE EN TÊTE DE LA LISTE : `[champ, question]`, le champ à poser (rien en deçà) et ce qui dit si une
// valeur y répond (Listing, `matching`). `data-live` : ce n'est pas un champ à enregistrer (SaveSection).
const SEARCH_FROM = 12;

export function useDropSearch(id, count) {
    const { t } = useTranslation();
    const [search, setSearch] = useState("");

    return [count > SEARCH_FROM && (
        <div className="gf-drop-search">
            <input type="text" className="form-control" data-nav data-live="" data-key={`${id}-search`} autoComplete="off" value={search} placeholder={t("brand.search")} aria-label={t("brand.search")}
                onChange={(event) => setSearch(event.target.value)} />
        </div>
    ), matching(search)];
}
