// Route : /account/mysaves/<source>/console/<console>/all : toutes les sauvegardes d'une console récente, une ligne chacune, et leurs gestes.
import React from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { ItemRow } from "../../../bricks/ItemRow.jsx";
import { Listing, useListSearch } from "../../../bricks/Listing.jsx";
import { Loading } from "../../../bricks/Loading.jsx";
import { Section } from "../../../bricks/Section.jsx";
import { KnownGameCover } from "../../../screens/library/HeroArt.jsx";
import SettingsPage, { NotFound, useSettingsNavigation } from "../../../settings/SettingsPage.jsx";
import { gameNoteItem, noteKey, PlaceBody, SaveActions, SAVES_GUIDES, streamexHelp, streamexName, useBackupNotes, useConsoleGames, useConsoleName, usePlace, useSaveSources } from "../../MySaves.jsx";

export default function ConsoleGames() {
    const { t, i18n } = useTranslation();
    const { consoleId } = useParams();
    const place = usePlace();
    const { self } = useSaveSources();
    const { back } = useSettingsNavigation();
    const [games, refresh] = useConsoleGames(consoleId, place.where);
    const notes = useBackupNotes(place.where);
    const consoleName = useConsoleName()(consoleId);
    const parent = `${place.base}/console/${encodeURIComponent(consoleId)}`;
    const title = t("saves.wholeConsole", { name: consoleName });
    const noteOf = (id) => notes?.[noteKey(gameNoteItem(consoleId, id))] || null;
    const shown = useListSearch(games || [], (game) => [streamexName(game, t), game.id, noteOf(game.id)?.note].join(" "));

    return (
        <SettingsPage title={title} parent={parent} levels={{ ...place.levels, [parent]: consoleName }} guides={SAVES_GUIDES}>
            <PlaceBody place={place}>
                {games === null || notes === null ? <Section><Loading /></Section> : !games.length ? <NotFound /> : (
                    <>
                        <Section title={t("saves.gamesTitle")} help={t("saves.chosenHelp")} sense="info">
                            <Listing items={shown.found} overall={games.length} search={shown.search} onSearch={shown.onSearch} placeholder={t("saves.search")} searchKey="sx-chosen-search"
                                render={(game) => (
                                    <ItemRow key={game.id} label={streamexName(game, t)} help={streamexHelp(game, noteOf(game.id), t, i18n.language)}
                                        lead={<KnownGameCover consoleId={consoleId} reference={game.reference} server={place.where.server?.id} />} />
                                )} />
                        </Section>
                        <SaveActions id="sx-all" where={place.where} peers={place.peers} selfName={self} games={games} label={title} canDelete={place.where.kind === "copy"}
                            onDone={refresh} onRemoved={() => back(parent)} />
                    </>
                )}
            </PlaceBody>
        </SettingsPage>
    );
}
