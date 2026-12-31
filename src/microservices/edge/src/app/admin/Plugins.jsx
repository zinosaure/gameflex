// Route : /admin/plugins — LES PLUG-INS (le porteur, 2026-12-21 : « Fournisseurs de métadonnées dans Serveur/Plug-ins -
// Google cast dans Serveur/Plug-ins ») : ce qui s'ajoute au serveur depuis un service dehors, chacun sa page dessous, là
// où l'hôte le déclare — les métadonnées où le kernel les sert, Google Cast partout sauf sur GameFlex OS (#868).
import React from "react";
import { useTranslation } from "react-i18next";
import { can, useData } from "../libs/data.jsx";
import SettingsPage, { useSettingsNavigation } from "../settings/SettingsPage.jsx";
import NavRow from "../bricks/NavRow.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { Section } from "../bricks/Section.jsx";

export const PLUGINS = "/admin/plugins";

export default function Plugins() {
    const { t } = useTranslation();
    const { open } = useSettingsNavigation();
    const { capabilities } = useData();
    const rows = [
        can(capabilities, "metadataServices") && "metadata",
        // Google Cast là où la page caste (`castToTv`) : ni la fenêtre du PC (l'AppImage, GameFlex OS, `#979`), ni le client.
        can(capabilities, "castToTv") && "cast",
    ].filter(Boolean);

    return (
        <SettingsPage title={t("settings.items.plugins.label")} guides={[["library"]]}>
            <Section title={t("plugins.title")} help={t("plugins.help")} sense="modify">
                <Rows>
                    {rows.map((key) => (
                        <NavRow key={key} id={`pl-${key}`} label={t(`settings.items.${key}.label`)} help={t(`settings.items.${key}.help`)}
                            onOpen={() => open(`${PLUGINS}/${key}`, `pl-${key}`)} />
                    ))}
                </Rows>
            </Section>
        </SettingsPage>
    );
}
