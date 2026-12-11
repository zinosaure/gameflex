// Route : /settings/consoles/<console>/games/<source>/candidates?ref=&service= — ce n'est pas le bon jeu, chez un
// service ou chez un serveur fédéré (`service` « server:<id> ») : sa recherche, ses candidats, son bouton (GameCandidates,
// GameMetadata.jsx). Ouverte par sa ligne de « Ce n'est pas le bon jeu ? » (Match.jsx, `#850`).
import React from "react";
import { useTranslation } from "react-i18next";
import { useData } from "../../../libs/data.jsx";
import { Loading } from "../../../bricks/Loading.jsx";
import { Section } from "../../../bricks/Section.jsx";
import SettingsPage, { NotFound } from "../../SettingsPage.jsx";
import { candidatesTitle, GameCandidates } from "../../server/consoles/GameMetadata.jsx";
import { gamePagePath, gameSourceOf, isLocal, sourcePath, useAddressedGame, useGameTitle, useLevels } from "../Games.jsx";

export default function Candidates() {
    const { t } = useTranslation();
    const { servers } = useData();
    const { consoleId, slug, source, reference, params, game } = useAddressedGame();
    const title = useGameTitle(consoleId, source, game);
    const levels = { ...useLevels(consoleId, slug, title), [`${sourcePath(consoleId, slug)}/match`]: t("gameAdmin.wrongGame") };
    const service = params.get("service") || "";
    const name = candidatesTitle(service, servers, t);

    return (
        <SettingsPage title={name || service} parent={gamePagePath(consoleId, slug, reference, "match")} levels={levels}
            guides={[["consoles"], ["library", "browse-the-catalog-and-keep-favorites"]]}>
            {servers === undefined && service.startsWith("server:") ? <Section><Loading /></Section> : name && isLocal(source) && game !== null ? (
                <GameCandidates key={service} consoleId={consoleId} reference={reference} game={gameSourceOf(source)} service={service} />
            ) : <NotFound />}
        </SettingsPage>
    );
}
