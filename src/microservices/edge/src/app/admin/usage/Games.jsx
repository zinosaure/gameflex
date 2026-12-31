// Route : /admin/usage/games : LES JEUX JOUÉS SUR CE SERVEUR, tous les comptes ensemble, le plus joué d'abord, sur la
// période : leur console, leur temps de jeu, leurs parties et les données reçues.
import React from "react";
import { useTranslation } from "react-i18next";
import { serverUsage } from "../../libs/api.js";
import SettingsPage from "../../settings/SettingsPage.jsx";
import { UsageGames, UsagePeriod, usePeriod, useUsage } from "../../account/MyUsage.jsx";
import { SERVER_USAGE } from "../Usage.jsx";

export default function Games() {
    const { t } = useTranslation();
    const [period, setPeriod] = usePeriod();
    const [usage] = useUsage(() => serverUsage(period), period.key);

    return (
        <SettingsPage title={t("usage.gamesTitle")} parent={SERVER_USAGE}>
            <UsagePeriod period={period} onChange={setPeriod} />
            <UsageGames usage={usage} />
        </SettingsPage>
    );
}
