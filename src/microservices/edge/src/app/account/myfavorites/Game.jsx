// Route : /account/myfavorites/game?console=&ref= — LA FICHE D'UN FAVORI (GameSheet, Sheet.jsx), jeu fédéré compris : son jeu, celui que la
// liste a passé (l'historique), sinon relu chez sa source (un lien direct, un rechargement). Un favori dont le jeu n'est plus là n'a pas de
// fiche : sa ligne, ouverte, dit pourquoi.
import React, { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useLocation, useSearchParams } from "react-router-dom";
import { romSource } from "../../libs/api.js";
import { useData } from "../../libs/data.jsx";
import { favoriteKey, useFavorites } from "../../libs/favorites.js";
import { useGameMetadata } from "../../libs/metadata.js";
import { GameSheet, sheetConsole } from "./Sheet.jsx";
import SettingsPage, { NotFound, openPath } from "../../settings/SettingsPage.jsx";
import { Loading } from "../../bricks/Loading.jsx";
import { Section } from "../../bricks/Section.jsx";
import { FAVORITES, titleOf, useFavoriteGames } from "../MyFavorites.jsx";

export default function FavoriteGame() {
    const { t } = useTranslation();
    const [params] = useSearchParams();
    const location = useLocation();
    const { consoles } = useData();
    const favorites = useFavorites();
    const consoleId = params.get("console") || "";
    const reference = params.get("ref") || "";
    const item = favorites.items.find((entry) => entry.consoleId === consoleId && entry.reference === reference) || null;
    const stateOf = useFavoriteGames(useMemo(() => (item ? [item] : []), [item]));
    const console = sheetConsole(consoles, consoleId);
    const given = location.state?.game?.consoleId === consoleId && location.state.game.reference === reference ? location.state.game : null;
    const state = (item ? stateOf(item) : undefined) ?? (given && console ? { console, game: given } : undefined);
    const metadata = useGameMetadata(state?.game ? consoleId : null, reference, romSource(state?.game));
    const parent = openPath(FAVORITES, favoriteKey(consoleId, reference));

    if (state && !state.game) {
        return <Navigate to={parent} replace />;
    }

    return (
        <SettingsPage title={metadata?.title || state?.game?.title || (item ? titleOf(item) : reference)} parent={parent}>
            {!favorites.loaded || (item && !state) ? <Section title={t("details")} help={t("gameAdmin.sections.detailsHelp")} sense="info"><Loading /></Section>
                : state ? <GameSheet console={state.console} game={state.game} /> : <NotFound />}
        </SettingsPage>
    );
}
