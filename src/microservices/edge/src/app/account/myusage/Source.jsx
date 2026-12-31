// Route : /account/myusage/<source> : MES DONNÉES D'UTILISATION chez ce serveur ou chez un serveur fédéré (avec mon compte
// de là-bas) : la période, le total, les consoles, les jeux, puis les parties une à une sous « Plus ». Sous le code d'un
// serveur exploré, ce sont les miennes chez lui : le retour mène à Mon compte chez lui (useExploredSource).
import React from "react";
import { useTranslation } from "react-i18next";
import SettingsPage, { ACCOUNT } from "../../settings/SettingsPage.jsx";
import { useExploredSource } from "../MySaves.jsx";
import { SessionsRow, USAGE, UsageConsoles, UsageGames, UsagePeriod, UsagePlaceBody, UsageTime, UsageTotals, useMyUsage, usePeriod, useUsagePlace } from "../MyUsage.jsx";

export default function Source() {
    const { t } = useTranslation();
    const place = useUsagePlace();
    const explored = useExploredSource();
    const [period, setPeriod] = usePeriod();
    const [usage, , outdated] = useMyUsage(place, period);

    return (
        <SettingsPage title={place.name} parent={explored ? ACCOUNT : USAGE} levels={place.levels}>
            <UsagePlaceBody place={place} outdated={outdated}>
                <UsagePeriod period={period} onChange={setPeriod} />
                <UsageTotals usage={usage} help={t(place.here ? "usage.totalHereHelp" : "usage.totalThereHelp")} />
                <UsageTime usage={usage} period={period} />
                <UsageConsoles usage={usage} />
                <UsageGames usage={usage} server={place.peer?.id} />
                <SessionsRow />
            </UsagePlaceBody>
        </SettingsPage>
    );
}
