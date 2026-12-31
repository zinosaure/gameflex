// Route : /account/myusage/<source>/sessions : MES PARTIES UNE À UNE chez ce serveur ou chez un serveur fédéré, les plus
// récentes de la période : leur jeu, leur début et leur fin, leur temps et les données reçues.
import React from "react";
import { useTranslation } from "react-i18next";
import SettingsPage from "../../settings/SettingsPage.jsx";
import { UsagePeriod, UsagePlaceBody, UsageSessions, useMyUsage, usePeriod, useUsagePlace } from "../MyUsage.jsx";

export default function Sessions() {
    const { t } = useTranslation();
    const place = useUsagePlace();
    const [period, setPeriod] = usePeriod();
    const [usage, , outdated] = useMyUsage(place, period);

    return (
        <SettingsPage title={t("usage.sessionsTitle")} parent={place.base} levels={place.levels}>
            <UsagePlaceBody place={place} outdated={outdated}>
                <UsagePeriod period={period} onChange={setPeriod} />
                <UsageSessions usage={usage} server={place.peer?.id} />
            </UsagePlaceBody>
        </SettingsPage>
    );
}
