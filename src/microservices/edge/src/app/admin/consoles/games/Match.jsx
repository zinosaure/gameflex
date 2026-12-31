// Route : /admin/consoles/<console>/games/<source>/match?ref= — ce n'est pas le bon jeu : une ligne par service et
// par serveur fédéré (GameMatch), chacune ouvre sa page (Candidates.jsx, `#850`).
import React from "react";
import { useTranslation } from "react-i18next";
import SettingsPage, { NotFound, useSettingsNavigation } from "../../../settings/SettingsPage.jsx";
import { GameMatch } from "../GameMetadata.jsx";
import { gamePagePath, isLocal, useAddressedGame, useGameTitle, useLevels } from "../Games.jsx";

export default function Match() {
    const { t } = useTranslation();
    const { consoleId, slug, source, reference, game } = useAddressedGame();
    const { open } = useSettingsNavigation();
    const title = useGameTitle(consoleId, source, game);
    const levels = useLevels(consoleId, slug, title);
    const keyOf = (service) => `mw-${service.replace(":", "-")}`;

    return (
        <SettingsPage title={t("gameAdmin.wrongGame")} parent={gamePagePath(consoleId, slug, reference)} levels={levels} guides={[["consoles"], ["library", "keep-favorites"]]}>
            {!isLocal(source) || game === null ? <NotFound /> : (
                <GameMatch onOpen={(service) => open(gamePagePath(consoleId, slug, reference, "candidates", { service }), keyOf(service), { game })} />
            )}
        </SettingsPage>
    );
}
