// Route : /account/mysaves/<source>/console/<console> : les jeux d'une console qui ont des sauvegardes — ceux du rétro
// (leurs emplacements, leur carte mémoire), ou ceux d'une console récente (un dossier par jeu), dont chaque ligne s'ouvre sur ses gestes.
import React from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useParams } from "react-router-dom";
import NavRow from "../../../bricks/NavRow.jsx";
import { Rows } from "../../../bricks/Rows.jsx";
import { Section } from "../../../bricks/Section.jsx";
import { counted } from "../../../libs/format.js";
import SettingsPage, { useSettingsNavigation } from "../../../settings/SettingsPage.jsx";
import { PlaceBody, SaveConsoleGames, SaveRetroGames, SAVES_GUIDES, useConsoleGames, useConsoleName, useIsRetro, usePlace } from "../../MySaves.jsx";

export default function Console() {
    const { t } = useTranslation();
    const { consoleId } = useParams();
    const place = usePlace();
    const { open } = useSettingsNavigation();
    const { pathname } = useLocation();
    const title = useConsoleName()(consoleId);
    const retro = useIsRetro()(consoleId);
    const [games, refresh] = useConsoleGames(consoleId, retro ? null : place.where);

    return (
        <SettingsPage title={title} parent={place.base} levels={place.levels} guides={SAVES_GUIDES}>
            <PlaceBody place={place}>
                <Section title={t("saves.gamesTitle")} help={t("saves.consoleHelp")} sense="info">
                    {retro ? <SaveRetroGames consoleId={consoleId} where={{ ...place.where, base: place.base }} />
                        : <SaveConsoleGames consoleId={consoleId} place={place} games={games} onDone={refresh} />}
                </Section>
                {!retro && (games || []).length > 1 && (
                    <Section title={t("more")} help={t("saves.consoleMoreHelp")} sense="modify">
                        <Rows>
                            <NavRow id="sx-all" label={t("saves.wholeConsole", { name: title })} value={counted(t, "games", games.length)} onOpen={() => open(`${pathname}/all`, "sx-all")} />
                        </Rows>
                    </Section>
                )}
            </PlaceBody>
        </SettingsPage>
    );
}
