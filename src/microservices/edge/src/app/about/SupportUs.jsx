// Route : /about/support-us — SOUTIEN (le porteur, 2026-12-21 : « Soutien (avec nouvelle route publique) ») : ce qui aide
// GameFlex à continuer — offrir un café, sur sa page hors de l'application (libs/links.js, COFFEE_URL). Publique, comme
// tout À propos : elle se lit sans compte.
import React from "react";
import { useTranslation } from "react-i18next";
import { COFFEE_URL, openExternal } from "../libs/links.js";
import SettingsPage from "../settings/SettingsPage.jsx";
import NavRow from "../bricks/NavRow.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { Section } from "../bricks/Section.jsx";

export default function SupportUs() {
    const { t } = useTranslation();

    return (
        <SettingsPage title={t("settings.items.supportUs.label")}>
            <Section title={t("settings.groups.support")} help={t("settings.groupsHelp.support")} sense="optional">
                <Rows>
                    <NavRow id="su-coffee" label={t("settings.items.coffee.label")} help={t("settings.items.coffee.help")} opens="link"
                        onOpen={() => openExternal(COFFEE_URL)} />
                </Rows>
            </Section>
        </SettingsPage>
    );
}
