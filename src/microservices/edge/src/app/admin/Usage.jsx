// Route : /admin/usage : LES DONNÉES D'UTILISATION DU SERVEUR (chantier 109, `#989` ; le porteur, 2026-12-25 : « Admin pour
// tout le monde et l'utilisateur ses données ») : tous les comptes d'ici ensemble, sur une période : le total, les
// consoles, un membre par ligne (sa page : ses données à lui), les jeux sous « Plus », ce qui se retient (usage/Settings.jsx),
// et tout effacer (« l'admin peut réinitialiser les données si besoin »). Les parties des comptes d'ici chez un serveur ami comptent chez lui ; celles
// des comptes de ses amis ici comptent ici.
import React from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router-dom";
import { DangerSection } from "../bricks/DangerSection.jsx";
import { Listing, useListSearch } from "../bricks/Listing.jsx";
import NavRow from "../bricks/NavRow.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { Section } from "../bricks/Section.jsx";
import { resetServerUsage, serverUsage } from "../libs/api.js";
import { clock, counted } from "../libs/format.js";
import { toast } from "../shell/Toasts.jsx";
import SettingsPage, { useQueryState, useSettingsNavigation } from "../settings/SettingsPage.jsx";
import { receivedOf, UsageConsoles, UsagePeriod, UsageTime, UsageTotals, usePeriod, useUsage, withPeriod } from "../account/MyUsage.jsx";
import { MEMBERS } from "./Members.jsx";

export const SERVER_USAGE = "/admin/usage";

export default function Usage() {
    const { t } = useTranslation();
    const { open } = useSettingsNavigation();
    const location = useLocation();
    const [period, setPeriod] = usePeriod();
    const [usage, refresh] = useUsage(() => serverUsage(period), period.key);
    const [read, update] = useQueryState({ page: "1" });
    const members = useListSearch(usage?.members || [], (member) => `${member.display_name} ${member.username}`);

    return (
        <SettingsPage title={t("settings.items.usage.label")}>
            <UsagePeriod period={period} onChange={setPeriod} />
            <UsageTotals usage={usage} help={t("usage.totalServerHelp")} />
            <UsageTime usage={usage} period={period} />
            <UsageConsoles usage={usage} />
            <Section title={t("usage.playersTitle")} help={t("usage.playersHelp")} sense="play">
                <Listing items={members.found} overall={(usage?.members || []).length} loading={usage === undefined} search={members.search}
                    onSearch={(q) => { members.onSearch(q); update({ page: null }); }} placeholder={t("usage.playersSearch")} searchKey="usage-players-search"
                    empty={t("usage.none")} page={read("page")} onPage={(page) => update({ page })}
                    // DEUX INFORMATIONS (une ligne qui mène à une page, globals/subtitles.jsx) : son temps de jeu et les
                    // données reçues ; le reste est sur sa page.
                    render={(member) => (
                        <NavRow key={member.user_id} id={`usage-member-${member.user_id}`} label={member.display_name || member.username}
                            help={[clock(member.seconds), receivedOf(member.bytes, t)]}
                            onOpen={() => open(withPeriod(`${MEMBERS}/${member.user_id}/usage`, location), `usage-member-${member.user_id}`)} />
                    )} />
            </Section>
            <Section title={t("more")} help={t("usage.serverMoreHelp")} sense="play">
                <Rows>
                    <NavRow id="usage-games" label={t("usage.gamesTitle")} help={t("usage.serverGamesRowHelp")}
                        onOpen={() => open(withPeriod(`${SERVER_USAGE}/games`, location), "usage-games")} />
                </Rows>
            </Section>
            {/* SES RÉGLAGES, SUR LEUR PROPRE ROUTE, comme ceux des Journaux. */}
            <Section title={t("usage.settingsSection")} help={t("usage.settingsSectionHelp")} sense="modify">
                <Rows>
                    <NavRow id="usage-settings" label={t("usage.settingsTitle")} help={t("usage.settingsRowHelp")}
                        onOpen={() => open(`${SERVER_USAGE}/settings`, "usage-settings")} />
                </Rows>
            </Section>
            <DangerSection id="usage-reset" label={t("usage.resetServer")} help={t("usage.resetServerHelp")} question={t("usage.resetServerConfirm")}
                disabled={!usage?.members?.length} onConfirm={async () => {
                    const answer = await resetServerUsage();

                    if (!answer.ok) {
                        toast(answer.detail || t("settings.actionFailed"), "danger");

                        return;
                    }
                    toast(t("usage.resetDone", { plays: counted(t, "plays", answer.item?.removed || 0) }), "success");
                    refresh();
                }} />
        </SettingsPage>
    );
}
