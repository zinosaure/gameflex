// Route : /admin/extension/disks — les disques de ce serveur, un listing (Disks, ../Extension.jsx). Ceux d'un téléphone, d'un PC ou de
// GameFlex OS s'ajoutent à l'accueil de l'application : la page y mène, sur l'écran de l'appareil lui-même (`#1054`).
import React from "react";
import { useTranslation } from "react-i18next";
import NavRow from "../../bricks/NavRow.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { hostGuide } from "../../libs/capabilities.js";
import { can, useData } from "../../libs/data.jsx";
import { useAppHome } from "../../settings/Settings.jsx";
import SettingsPage from "../../settings/SettingsPage.jsx";
import { Disks as DiskListing } from "../Extension.jsx";

export default function Disks() {
    const { t } = useTranslation();
    const { capabilities } = useData();
    const goHome = useAppHome();

    return (
        <SettingsPage title={t("resources.internalTitle")} parent="/admin/extension"
            guides={[hostGuide("disks", ["storage", "more-disks-of-games"])]}>
            <DiskListing />
            {(can(capabilities, "appHome") || can(capabilities, "appHomeLink")) && (
                <Section title={t("setup.diskAdd")} help={t("resources.disks.addThere")} sense="modify">
                    <Rows><NavRow id="dk-app-home" label={t("settings.items.appHome.label")} help={t("settings.items.appHome.help")} onOpen={goHome} /></Rows>
                </Section>
            )}
        </SettingsPage>
    );
}
