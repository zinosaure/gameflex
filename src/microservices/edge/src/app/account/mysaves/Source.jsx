// Route : /account/mysaves/<source> : SES SAUVEGARDES — un serveur fédéré, sous quel compte d'abord. Sous le code d'un
// serveur exploré, ce sont Mes sauvegardes chez lui : le retour mène à Mon compte chez lui (useExploredSource).
import React from "react";
import { useTranslation } from "react-i18next";
import { GuideSection } from "../../bricks/GuideSection.jsx";
import { Section } from "../../bricks/Section.jsx";
import SettingsPage, { ACCOUNT } from "../../settings/SettingsPage.jsx";
import { BASE, PlaceBody, SaveList, SAVES_GUIDES, useExploredSource, usePlace } from "../MySaves.jsx";

export default function Source() {
    const { t } = useTranslation();
    const place = usePlace();
    const explored = useExploredSource();

    return (
        <SettingsPage title={place.name} parent={explored ? ACCOUNT : BASE} levels={place.levels}>
            <PlaceBody place={place}>
                <Section title={t("saves.listTitle")} help={t("saves.listHelp")} sense="info">
                    <SaveList where={place.where} base={place.base} />
                </Section>
            </PlaceBody>
            <GuideSection guides={SAVES_GUIDES} />
        </SettingsPage>
    );
}
