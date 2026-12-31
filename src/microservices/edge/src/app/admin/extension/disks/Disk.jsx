// Route : /admin/extension/disks/<nom> — les jeux d'un disque, par console.
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useParams } from "react-router-dom";
import { EmptyState } from "../../../bricks/EmptyState.jsx";
import { Loading } from "../../../bricks/Loading.jsx";
import { Section } from "../../../bricks/Section.jsx";
import { listDisks } from "../../../libs/api.js";
import SettingsPage, { NotFound, openPath } from "../../../settings/SettingsPage.jsx";
import { ConsoleList } from "../../Consoles.jsx";
import { sourcePath } from "../../consoles/Games.jsx";
import { useDiskText } from "../../Extension.jsx";

// SES JEUX PAR CONSOLE : la liste des consoles des Réglages (ConsoleList), le nombre de jeux du disque sous chacune (le porteur,
// 2026-11-14 : « quand on ouvre une ressource interne, mettre le nombre de jeux en sous-titre et non à côté ») ; une console s'ouvre sur
// ses liens, comme dans sa liste (chantier 53, P13 : « Quand on clique sur une console, ça peut nous ramener sur la fiche console
// directement ? »), « Jeux » sur ceux de ce disque. Le disque : celui que la liste a passé, sinon relu (un lien direct, un rechargement).
export default function Disk() {
    const { t } = useTranslation();
    const { name } = useParams();
    const passed = useLocation().state?.disk;
    const [disk, setDisk] = useState(() => (passed?.name === name ? passed : undefined));
    const text = useDiskText();

    useEffect(() => {
        if (disk === undefined) {
            listDisks().then((answer) => setDisk((answer.ok ? answer.data || [] : []).find((entry) => entry.name === name) || false));
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [name]);

    return (
        <SettingsPage title={name} parent={openPath("/admin/extension/disks", name)} guides={[["storage", "more-disks-of-games"]]}>
            {disk === undefined ? <Section><Loading /></Section> : !disk ? <NotFound /> : !disk.present ? (
                <Section title={t("resources.disks.contentsTitle")} help={t("resources.disks.contentsHelp")} sense="info"><EmptyState icon="bi-exclamation-triangle" text={text("absent")} /></Section>
            ) : <ConsoleList countOf={(id) => disk.consoles?.[id] || 0} gamesOf={(entry) => sourcePath(entry.id, `disk-${name}`)} />}
        </SettingsPage>
    );
}
