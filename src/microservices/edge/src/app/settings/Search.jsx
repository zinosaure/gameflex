import React, { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { SETTINGS_ROUTES } from "../globals/routes.js";
import { useData } from "../libs/data.jsx";
import { focusElement } from "../libs/input.js";
import { foldText, matching } from "../bricks/Listing.jsx";
import { SearchChips } from "../bricks/SearchChips.jsx";
import { ABOUT, ACCOUNT, ADMIN, useListTitle } from "./SettingsPage.jsx";

// LA RECHERCHE DES RÉGLAGES (`#895`), DANS LA PAGE DE LA RECHERCHE (le porteur, 2026-12-22 : « c'est possible de
// mettre la recherche qui se trouve dans settings, dans le panneau search général des jeux. Comme ça tu rajoutes en
// premier un bouton-group pour choisir quel type de recherche on souhaite faire avant de typer. Du coup il n'y aura que
// les récentes recherches (pour les 2 types) avec max 5 dernières et plus de suggestions ») : les listes des Réglages
// n'ont plus de section « Rechercher » ; la page (screens/search/Search.jsx) cherche des jeux OU une page des Réglages.
// Ce fichier tient ce que la recherche des Réglages a en propre — son index —, et ce que les deux partagent : les
// recherches récentes.
//
// - L'INDEX : les pages des Réglages dont la route porte un titre (`title`, globals/routes.js), seulement celles que ce
//   compte peut ouvrir (`canOpen`, la règle des routes de Settings.jsx). Une page se cherche par son titre et son fil
//   d'Ariane (les pages au-dessus d'elle dans l'index), sans accents ni majuscules ; chaque mot tapé doit s'y trouver.
//   LA PAGE DE CHAQUE CONSOLE AUSSI (le porteur, 2026-12-23 : « dans réglages permet aussi la recherche par nom
//   console ») : sa route n'a pas de titre (`admin/consoles/:consoleId`), elle prend le nom de la console, et se trouve
//   par lui, son identifiant (« PS5 ») ou son éditeur, sous les Réglages avancés et sa famille (Rétro gaming, Streamex) —
//   seulement quand ce compte peut ouvrir la liste de sa famille.
// - LES RECHERCHES RÉCENTES, chaque sorte les siennes, gardées dans ce navigateur : celles qui ont mené à une page ou à
//   un jeu, la plus récente d'abord, CINQ AU PLUS. Sous le champ vide, en pastilles (SearchChips), chacune sa croix, et
//   « Tout effacer » ; une pastille remplit le champ, et la lumière va sur le premier résultat. PLUS DE SUGGESTIONS.
export const RECENT_MAX = 5;

// Les recherches récentes d'une sorte (`storageKey`). Une navigation privée qui refuse le stockage : aucune, sans erreur
// — la liste vit alors le temps du panneau.
const readRecent = (storageKey) => {
    try {
        const stored = JSON.parse(localStorage.getItem(storageKey) || "[]");

        return Array.isArray(stored) ? stored.filter((query) => typeof query === "string" && query.trim()).slice(0, RECENT_MAX) : [];
    } catch {
        return [];
    }
};

export function useRecentSearches(storageKey) {
    const [list, setList] = useState(() => readRecent(storageKey));
    const keep = (next) => {
        setList(next);
        try {
            localStorage.setItem(storageKey, JSON.stringify(next));
        } catch {
            // Le stockage refusé : rien à garder.
        }
    };

    return {
        list,
        // Une recherche qui a mené quelque part devient la plus récente.
        remember: (text) => {
            const typed = text.trim();

            if (typed) {
                keep([typed, ...list.filter((entry) => foldText(entry) !== foldText(typed))].slice(0, RECENT_MAX));
            }
        },
        remove: (text) => keep(list.filter((entry) => entry !== text)),
        clear: () => keep([]),
    };
}

// LES PASTILLES DES RECHERCHES RÉCENTES, sous le champ vide (`id` : le préfixe de leurs data-key). Une pastille remplit
// le champ (`onPick`) ; « Tout effacer » rend la lumière au champ (`searchKey`).
export function RecentSearches({ id, recent, searchKey, onPick }) {
    const { t } = useTranslation();

    if (!recent.list.length) {
        return null;
    }

    return (
        <SearchChips id={id} title={t("settings.search.recent")} chips={recent.list} onPick={onPick}
            onRemove={recent.remove} removeLabel={(text) => t("settings.search.remove", { query: text })}
            action={(
                <button type="button" className="gf-link" data-nav data-key={`${id}-clear`} onClick={() => {
                    recent.clear();
                    requestAnimationFrame(() => focusElement(document.querySelector(`[data-key="${searchKey}"]`), true));
                }}>{t("settings.search.clear")}</button>
            )} />
    );
}

// Les listes des consoles d'une famille, d'où s'ouvre la page de chacune (admin/Consoles.jsx, ConsolesOf).
const FAMILIES = ["admin/retrogaming", "admin/streamex"];

// L'INDEX DE CE COMPTE : chaque page, son titre, son fil d'Ariane et ce qui se cherche. Le fil commence par la liste de
// sa racine (Mon compte, les Réglages avancés, À propos du serveur) ; une page du menu (la Session) n'en a pas. Rend
// `find(texte)`, les pages où se trouve chaque mot tapé.
export function useSettingsIndex(canOpen) {
    const { t } = useTranslation();
    const heads = { account: useListTitle(ACCOUNT), admin: useListTitle(ADMIN), about: useListTitle(ABOUT) };
    const { consoles } = useData();
    const pages = useMemo(() => {
        const shown = SETTINGS_ROUTES.filter((route) => route.title && canOpen(route));
        const titleOf = new Map(shown.map((route) => [route.path, t(route.title)]));

        const pages = shown.map((route) => {
            const segments = route.path.split("/");
            const trail = [heads[segments[0]], ...segments.slice(1, -1).map((_, depth) => titleOf.get(segments.slice(0, depth + 2).join("/"))).filter(Boolean)].filter(Boolean);
            const title = titleOf.get(route.path);

            return { path: route.path, title, trail: trail.join(" / "), text: `${title} ${trail.join(" ")}` };
        });
        const families = new Set(shown.filter((route) => FAMILIES.includes(route.path)).map((route) => route.path.split("/")[1]));
        const consolePages = (consoles || []).filter((entry) => families.has(entry.method))
            .sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true, sensitivity: "base" }))
            .map((entry) => {
                const trail = [heads.admin, titleOf.get(`admin/${entry.method}`)].join(" / ");

                return { path: `admin/consoles/${encodeURIComponent(entry.id)}`, title: entry.name, trail,
                    text: `${entry.name} ${entry.id} ${entry.publisher || ""} ${trail}` };
            });

        return [...pages, ...consolePages];
    }, [t, canOpen, consoles, heads.account, heads.admin, heads.about]);

    return (text) => {
        const matches = matching(text);

        return text.trim() ? pages.filter((page) => matches(page.text)) : [];
    };
}
