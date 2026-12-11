import React, { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { SETTINGS_ROUTES } from "../globals/routes.js";
import { focusElement } from "../libs/input.js";
import { foldText, Listing } from "../bricks/Listing.jsx";
import NavRow from "../bricks/NavRow.jsx";
import { pill } from "../bricks/Pill.jsx";
import { SearchChips } from "../bricks/SearchChips.jsx";
import { Section } from "../bricks/Section.jsx";
import { useSearchParam, useSettingsNavigation } from "./SettingsPage.jsx";

// LA RECHERCHE DES RÉGLAGES (`#895` ; le porteur, 2026-12-08 : « dans settings, avec la section mon compte rajoutes la
// section "Rechercher" qui aura un bar de recherche et qui affichera les liens vers la page correspondante. Nouveautés :
// en dessous de la barre de recherche on aura des pastilles qui permettra de remplir la barre de recherche
// automatique » ; puis, pour les pastilles, « Les deux » — les recherches récentes, et des suggestions —, les récentes
// gardées « Dans le navigateur », et la section « toujours en premier », au FE comme ailleurs) :
//
// - L'INDEX : les pages des Réglages dont la route porte un titre (`title`, globals/routes.js), seulement celles que ce
//   compte peut ouvrir (`canOpen`, la règle des routes de Settings.jsx). Une page se cherche par son titre et son fil
//   d'Ariane (les pages au-dessus d'elle dans l'index), sans accents ni majuscules ; chaque mot tapé doit s'y trouver.
// - LES RÉSULTATS : une ligne par page (Listing), son fil d'Ariane dessous, en texte coloré quelle que soit sa longueur
//   (un listing met en gris une aide de plus de 40 caractères, RowText) ; elle ouvre la page. La recherche reste dans
//   l'adresse (`?q=`) : le retour la retrouve, la lumière sur la ligne d'où l'on vient.
// - SOUS LE CHAMP VIDE, LES PASTILLES (SearchChips) : les recherches récentes de ce navigateur — celles qui ont mené à une
//   page —, la plus récente d'abord, chacune sa croix, et « Tout effacer » ; puis les suggestions. Une pastille remplit le
//   champ, et la lumière va sur le premier résultat.
// - LES SUGGESTIONS SONT TROIS MOTS-CLÉS (le porteur, 2026-12-09 : « il y a trop de suggestions, le mieux ce serait de
//   mettre que 3 ou 4 maximum et juste des mots clés », puis « J'aurais mis manette, federation et sauvegardes ») : le
//   nom d'une rubrique des Réglages, qui ramène toutes ses pages, plutôt que le titre entier d'une page ; ce qu'on y
//   cherche souvent, pas le mot de passe. Seuls ceux qui trouvent une page que CE compte peut ouvrir (« certaines
//   suggestions ne peut pas être vu par les utilisateurs normal. Donc ça ne sert à rien de proposer ») : l'index ne
//   tient que celles-là (canOpen).
const RECENT_KEY = "gameflex-settings-searches";
const RECENT_MAX = 6;
const SUGGESTED_KEYWORDS = ["settings.search.keywords.gamepads", "settings.search.keywords.federation", "settings.search.keywords.saves"];

// Les recherches récentes, gardées dans ce navigateur. Une navigation privée qui refuse le stockage : aucune, sans erreur.
const readRecent = () => {
    try {
        const stored = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");

        return Array.isArray(stored) ? stored.filter((query) => typeof query === "string" && query.trim()).slice(0, RECENT_MAX) : [];
    } catch {
        return [];
    }
};

const writeRecent = (list) => {
    try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(list));
    } catch {
        // Le stockage refusé : la liste vit le temps de la page.
    }
};

export function SearchSection({ canOpen }) {
    const { t } = useTranslation();
    const { open } = useSettingsNavigation();
    const [query, setQuery] = useSearchParam("q");
    const [recent, setRecent] = useState(readRecent);
    const keep = (list) => {
        setRecent(list);
        writeRecent(list);
    };

    // L'index de ce compte : chaque page, son titre, son fil d'Ariane et ce qui se cherche.
    const pages = useMemo(() => {
        const shown = SETTINGS_ROUTES.filter((route) => route.title && canOpen(route));
        const titleOf = new Map(shown.map((route) => [route.path, t(route.title)]));

        return shown.map((route) => {
            const segments = route.path.split("/");
            const trail = [t("settings.title"), ...segments.slice(0, -1).map((_, depth) => titleOf.get(segments.slice(0, depth + 1).join("/"))).filter(Boolean)];
            const title = titleOf.get(route.path);

            return { path: route.path, title, trail: trail.join(" / "), text: foldText(`${title} ${trail.join(" ")}`) };
        });
    }, [t, canOpen]);
    const matching = (text) => {
        const wanted = foldText(text).split(/\s+/).filter(Boolean);

        return wanted.length ? pages.filter((page) => wanted.every((word) => page.text.includes(word))) : [];
    };
    const words = foldText(query).split(/\s+/).filter(Boolean);
    const found = matching(query);
    const suggestions = SUGGESTED_KEYWORDS.map((key) => t(key))
        .filter((keyword) => matching(keyword).length > 0 && !recent.some((entry) => foldText(entry) === foldText(keyword)));

    // Une pastille remplit le champ : la lumière, qui était sur elle, va sur le premier résultat.
    const pick = (text) => {
        setQuery(text);
        requestAnimationFrame(() => focusElement(document.querySelector('[data-key^="ss-r-"]') || document.querySelector('[data-key="ss-search"]'), true));
    };
    // Une page ouverte depuis une recherche : la recherche devient la plus récente.
    const openPage = (page) => {
        const typed = query.trim();

        if (typed) {
            keep([typed, ...recent.filter((entry) => foldText(entry) !== foldText(typed))].slice(0, RECENT_MAX));
        }
        open(`/settings/${page.path}`, `ss-r-${page.path}`);
    };
    const chips = words.length ? null : (
        <>
            {recent.length > 0 && (
                <SearchChips id="ss-recent" title={t("settings.search.recent")} chips={recent} onPick={pick}
                    onRemove={(text) => keep(recent.filter((entry) => entry !== text))} removeLabel={(text) => t("settings.search.remove", { query: text })}
                    action={(
                        <button type="button" className="gf-search-clear" data-nav data-key="ss-clear" onClick={() => {
                            keep([]);
                            requestAnimationFrame(() => focusElement(document.querySelector('[data-key="ss-suggest-0"]'), true));
                        }}>{t("settings.search.clear")}</button>
                    )} />
            )}
            {suggestions.length > 0 && <SearchChips id="ss-suggest" title={t("settings.search.suggestions")} chips={suggestions} onPick={pick} />}
        </>
    );

    return (
        <Section title={t("settings.groups.search")} help={t("settings.groupsHelp.search")} sense="info">
            <Listing items={found} queried search={query} onSearch={setQuery} searchKey="ss-search" placeholder={t("settings.search.placeholder")} under={chips}
                empty={null} render={(page) => (
                    <NavRow key={page.path} id={`ss-r-${page.path}`} label={page.title} help={pill(page.trail)} onOpen={() => openPage(page)} />
                )} />
        </Section>
    );
}
