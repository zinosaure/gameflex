// Route : /admin/extension/external — les ressources externes, un listing (ExternalResources, ../Extension.jsx), puis
// en ajouter une.
import React from "react";
import { useTranslation } from "react-i18next";
import SettingsPage, { useSettingsNavigation } from "../../settings/SettingsPage.jsx";
import NavRow from "../../bricks/NavRow.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { EXTERNAL_GUIDES, ExternalResources } from "../Extension.jsx";

export default function Externals() {
    const { t } = useTranslation();
    const { open } = useSettingsNavigation();

    return (
        <SettingsPage title={t("resources.external.title")} parent="/admin/extension" guides={EXTERNAL_GUIDES}>
            <ExternalResources />
            <Section title={t("more")} help={t("resources.external.addSectionHelp")} sense="add">
                <Rows>
                    <NavRow id="rs-add-external" label={t("resources.external.add")} help={t("resources.external.addHelp")}
                        onOpen={() => open("/admin/extension/add", "rs-add-external")} />
                </Rows>
            </Section>
        </SettingsPage>
    );
}
