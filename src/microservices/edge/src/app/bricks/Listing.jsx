import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { focusElement, pointing, pushScreenInput } from "../libs/input.js";
import { ICON_BUTTON } from "../libs/ui.js";
import { Form, PadReach, usePagination } from "../ui/Forms.jsx";
import { EmptyRow } from "./EmptyRow.jsx";
import { FilterGroups } from "./FilterGroups.jsx";
import { Fold } from "./Fold.jsx";
import { InListing } from "../globals/listing.js";
import { PlaceholderRow } from "./PlaceholderRow.jsx";
import { Rows } from "./Rows.jsx";

export const foldText = (text) => String(text ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// CE QUI SE TAPE DANS UNE LISTE TROUVE CE QU'ELLE A, PARTOUT PAREIL (`#1018`) : sans accents ni majuscules, chaque mot où
// qu'il soit (« kart mario » trouve « Mario Kart 64 »). Rend la question à poser à chaque ligne, avec ses textes ; quand
// rien n'est tapé, toutes y répondent.
export const matching = (search) => {
    const words = foldText(search).split(/\s+/).filter(Boolean);

    return (...texts) => {
        const text = words.length ? foldText(texts.join(" ")) : "";

        return words.every((word) => text.includes(word));
    };
};

// UNE RECHERCHE DANS UNE LISTE DÉJÀ LUE (chantier 81, la passe de vérification ; le porteur, 2026-11-25 : « certains listing
// n'ont pas de search bar ») — écrite ICI une fois pour les listings qui filtrent ce qu'ils ont : `textOf(item)` dit ce qui
// se cherche. Rend { search, onSearch, found } pour <Listing>.
export function useListSearch(items, textOf) {
    const [search, setSearch] = useState("");
    const matches = matching(search);

    return { search, onSearch: setSearch, found: (items || []).filter((item) => matches(textOf(item))) };
}

// UNE LISTE QU'ON CHERCHE ET QU'ON FEUILLETTE (10 par page, `pageSize`) : la recherche de Skeleton (Form.SearchText), ses
// filtres qui s'ouvrent dessous, le nombre trouvé, les lignes, puis la pagination de Skeleton (usePagination). `page` et
// `onPage` : la page tenue par l'appelant (dans l'adresse), pour la retrouver au retour d'une ligne ouverte — la lumière y
// revient ; sinon la liste la tient. `total` : une liste que le SERVEUR feuillette (les membres) — `items` est alors la page
// lue, et `total` le nombre de tous.
//
// TOUTE LISTE LUE EN ASYNCHRONE EN EST UNE (le porteur, 2026-11-14 : « Rajouter des pagination pour les listes
// asynchrone »). Celle qu'on ne cherche pas n'a pas de recherche (`onSearch` absent), et celle qui ne se compte pas, pas de
// nombre (`found` absent) : elle n'est que ses lignes, et sa pagination dès qu'elle dépasse une page. `head` : des lignes en
// tête de chaque page, dans le même groupe, qui ne comptent pas dans la page (« Toutes ses sauvegardes », « Cette machine »).
//
// PENDANT QU'ELLE SE LIT (`loading`), DES LIGNES FANTÔMES (le porteur, 2026-11-14 : « il faut aussi utiliser ces
// placeholder pendant que ça charge ») : autant que les lignes qu'elle montrait, sinon autant qu'une page ; de la forme de ses
// vraies lignes (`placeholderRow`, une fonction de l'index) ; la pagination reste à l'écran, inerte.
//
// VIDE, ELLE LE DIT À LA PLACE DE SES LIGNES (EmptyRow) — sous ses lignes de tête s'il y en a : `empty` (« Aucun jeu. ») ;
// quand une recherche n'a rien trouvé, la loupe et `noMatch`, sinon « Rien ne correspond à « … ». » (`null` : rien, la liste
// dit autrement pourquoi). Le nombre trouvé ne se dit alors pas.
//
// SES FILTRES (`filters` : `[{ key, title, help?, rows }]`, FilterGroups) S'OUVRENT SOUS LA RECHERCHE, par le bouton à sa
// droite (la charte des bandes, 2026-12-29 ; un panneau latéral avant) : la page ne se quitte pas, et la liste suit ce qu'on
// coche. La pastille du bouton dit combien sont posés (`filterCount`) : un bouton enfoncé ne change pas de couleur
// (libs/ui.js). Chaque page les garde dans son adresse. À la manette, la lumière y entre, B les referme et la rend au bouton.
//
// DES LIGNES QUI S'OUVRENT SUR PLACE (BandRow) : `opened(item)` dit laquelle l'est, et la liste s'ouvre sur sa page tant qu'aucune n'est
// choisie (`page` vide).
//
// SOUS LE CHAMP (`under`) : ce qui la remplit d'un toucher — les recherches récentes. AU-DESSUS (`over`) : ce qui en décide
// — le choix Jeux ou Réglages de la loupe.
export function Listing({ items, render, loading = false, search = "", onSearch = null, placeholder = "", found = null, empty = null, noMatch = undefined, filters = null, filterCount = 0, head = null,
    pageSize = 10, page = null, onPage = null, total = null, placeholderRow = null, searchKey = "sc-search", overall = null, queried = false, opened = null, under = null, over = null }) {
    const { t } = useTranslation();
    const [ownPage, setOwnPage] = useState(1);
    const pager = useRef(null);
    const pressed = useRef(-1);
    const lastShown = useRef(0);
    const served = total !== null;
    const pages = Math.max(1, Math.ceil((served ? total : items.length) / pageSize));
    const at = opened && !served ? items.findIndex(opened) : -1;
    const shown = Math.min(Math.max(1, Number(page || (at < 0 ? ownPage : Math.floor(at / pageSize) + 1)) || 1), pages);
    const setPage = (next) => (onPage || setOwnPage)(next);
    const rows = served ? items : items.slice((shown - 1) * pageSize, shown * pageSize);
    const ghosts = !loading ? 0 : rows.length > 0 ? rows.length : lastShown.current > 0 ? lastShown.current : pageSize;
    const groups = (filters || []).filter(Boolean);
    const searched = (search || "").trim();
    // LA RECHERCHE ET LES FILTRES, SEULEMENT AU-DELÀ D'UNE PAGE (le porteur, 2026-11-25 : « afficher la barre de recherche
    // que quand il y a plus d'une page en pagination […] ça dépend avant tout du nombre d'éléments venant du backend ») — et
    // tant qu'une recherche est tapée ou un filtre posé : ce qu'ils ont réduit à une page ne les retire pas sous la main. LE
    // TOTAL AVANT LES FILTRES (`overall`) en décide (le porteur, 2026-11-26 : « Si un listing a un total de plus de 10 et que
    // le filtre affiche 5, le search bar doit quand même rester »). UNE LISTE QUI EST LE RÉSULTAT DE SA RECHERCHE
    // (`queried` : la recherche d'images, ImageSearch.jsx) la garde toujours : sans rien de tapé, elle n'a aucune ligne.
    const searching = Boolean(onSearch || groups.length) && (queried || (overall ?? (served ? total : items.length)) > pageSize || searched !== "" || filterCount > 0);
    const blank = !loading && !rows.length && !items.length;
    const blankText = !searched ? empty : noMatch === undefined ? t("settings.noMatch", { search: searched }) : noMatch;
    // Le nombre trouvé est le résultat de la recherche : une recherche cachée (une seule page) ne le dit pas.
    const note = loading || blank || ((onSearch || groups.length) && !searching) ? null : found;
    const [filtering, setFiltering] = useState(false);
    const filterButton = useRef(null);
    const filterBox = useRef(null);
    const closeFilters = () => {
        setFiltering(false);
        requestAnimationFrame(() => filterButton.current?.isConnected && focusElement(filterButton.current));
    };
    // LE CHAMP SUIT AUSSI CE QUI LE REMPLIT DU DEHORS (`#895` : une recherche récente) : Form.SearchText garde ce qu'on y tape
    // et ne relit sa valeur qu'à sa naissance ; une recherche qui n'est pas la dernière tapée le refait naître, avec elle.
    const typed = useRef(search || "");
    const refill = useRef(0);

    if ((search || "") !== typed.current) {
        typed.current = search || "";
        refill.current += 1;
    }
    const searchForm = {
        values: { q: search },
        setValues: (next) => {
            typed.current = next.q || "";
            setPage(1);
            onSearch(next.q || "");
        },
        files: {},
        setFiles: () => {},
        rulesets: {},
    };
    const pagination = usePagination({
        isPending: loading,
        currentPosition: shown,
        itemCount: served ? total : items.length,
        itemsPerPage: pageSize,
        maxButtons: 5,
        // Skeleton redessine sa pagination à chaque page : la lumière revient au bouton qu'on vient d'appuyer.
        onPositionChange: (next) => {
            pressed.current = Array.from(pager.current?.querySelectorAll("button, select") || []).indexOf(document.activeElement);
            setPage(next);
        },
    });

    // Les filtres ouverts : la lumière va sur le premier, B les referme.
    useEffect(() => {
        if (!filtering) {
            return undefined;
        }
        if (!pointing()) {
            requestAnimationFrame(() => focusElement(filterBox.current?.querySelector("[data-nav]")));
        }

        return pushScreenInput({ back: closeFilters });
    }, [filtering]);

    // Les lignes montrées, retenues : relue, la liste en fait autant de fantômes.
    useEffect(() => {
        if (!loading) {
            lastShown.current = rows.length;
        }
    });

    // La lumière rendue au bouton de la pagination qu'on vient d'appuyer. Une page que le serveur donne se LIT d'abord
    // (la pagination est inerte entre-temps, la lumière la quitte) : rendue quand la lecture finit.
    const wasLoading = useRef(loading);
    useEffect(() => {
        const settled = wasLoading.current && !loading;
        wasLoading.current = loading;

        if (loading || (served && !settled)) {
            return;
        }
        const controls = Array.from(pager.current?.querySelectorAll("button, select") || []);
        const target = controls[pressed.current];
        pressed.current = -1;

        if (target) {
            focusElement(target.disabled ? controls.find((control) => control.tagName === "SELECT") || target : target);
        }
    }, [shown, loading]);

    return (
        <div className="gf-listing">
            {searching && (
                <div>
                    {over}
                    <div className="gf-search">
                        {onSearch && <Form.SearchText key={refill.current} name="q" context={searchForm}
                            props={{ placeholder, autoComplete: "off", spellCheck: false, "data-nav": true, "data-live": "", "data-key": searchKey, "aria-label": placeholder }} />}
                        {groups.length > 0 && (
                            <button ref={filterButton} type="button" className={`${ICON_BUTTON} btn btn-primary`} data-nav data-key={`${searchKey}-filter`}
                                aria-label={t("settings.filters")} title={t("settings.filters")} aria-pressed={filterCount > 0} aria-expanded={filtering}
                                onClick={() => (filtering ? closeFilters() : setFiltering(true))}>
                                <i className={`bi ${filtering ? "bi-x-lg" : "bi-funnel"}`}></i>
                                {filterCount > 0 && <span className="gf-badge">{filterCount}</span>}
                            </button>
                        )}
                    </div>
                    {groups.length > 0 && <Fold open={filtering} wide><div ref={filterBox} className="gf-filters"><FilterGroups groups={groups} /></div></Fold>}
                    {under}
                </div>
            )}
            {note && <p className="gf-count">{note}</p>}
            {(rows.length > 0 || head || ghosts > 0 || (blank && blankText)) && (
                <InListing.Provider value={Boolean(onSearch)}>
                    <Rows className={searching || note ? "gf-listing-rows" : ""}>
                        {head}
                        {loading
                            ? Array.from({ length: ghosts }, (_, index) => (
                                <React.Fragment key={`ghost-${index}`}>{placeholderRow ? placeholderRow(index) : <PlaceholderRow index={index} />}</React.Fragment>
                            ))
                            : rows.length ? rows.map(render) : blankText && <EmptyRow icon={searched ? "bi-search" : "bi-inbox"} text={blankText} />}
                    </Rows>
                </InListing.Provider>
            )}
            {pages > 1 && (
                <div ref={pager} className="gf-pager" inert={loading ? "" : undefined} aria-busy={loading || undefined}>
                    {/* LA MANETTE JUSQU'À LA PAGINATION, partout où une liste se feuillette (le porteur, 2026-11-16 : « Avec une
                        manette, la pagination dans recherche ne fonctionne pas ») : Skeleton dessine ses boutons sans
                        `data-nav`. */}
                    <PadReach>
                        <pagination.PrevNext>
                            <pagination.Selectbox />
                        </pagination.PrevNext>
                    </PadReach>
                </div>
            )}
        </div>
    );
}
