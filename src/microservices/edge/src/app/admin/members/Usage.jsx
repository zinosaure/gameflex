// Route : /admin/members/<id>/usage : SES DONNÉES D'UTILISATION, celles d'un membre sur ce serveur, comme les miennes
// (account/MyUsage.jsx) : la période, le total, les consoles, les jeux, ses parties sous « Plus », et les effacer. Elles ne
// dépendent pas des droits du compte : la page s'ouvre aussi pour root et pour soi.
import React from "react";
import { useTranslation } from "react-i18next";
import { DangerSection } from "../../bricks/DangerSection.jsx";
import { memberUsage, resetMemberUsage } from "../../libs/api.js";
import { counted } from "../../libs/format.js";
import { toast } from "../../shell/Toasts.jsx";
import { SessionsRow, UsageConsoles, UsageGames, UsagePeriod, UsageTime, UsageTotals, usePeriod, useUsage } from "../../account/MyUsage.jsx";
import { memberName, MemberSubPage } from "../Members.jsx";

function MemberUsage({ member }) {
    const { t } = useTranslation();
    const [period, setPeriod] = usePeriod();
    const [usage, refresh] = useUsage(() => memberUsage(member.id, period), `${member.id}|${period.key}`);

    return (
        <>
            <UsagePeriod period={period} onChange={setPeriod} />
            <UsageTotals usage={usage} help={t("usage.totalMemberHelp", { name: memberName(member) })} />
            <UsageTime usage={usage} period={period} />
            <UsageConsoles usage={usage} />
            <UsageGames usage={usage} />
            <SessionsRow />
            <DangerSection id="usage-reset-member" label={t("usage.resetMember")} help={t("usage.resetMemberHelp")}
                question={t("usage.resetMemberConfirm", { name: memberName(member) })} disabled={!usage?.sessions?.length} onConfirm={async () => {
                    const answer = await resetMemberUsage(member.id);

                    if (!answer.ok) {
                        toast(answer.detail || t("settings.actionFailed"), "danger");

                        return;
                    }
                    toast(t("usage.resetDone", { plays: counted(t, "plays", answer.item?.removed || 0) }), "success");
                    refresh();
                }} />
        </>
    );
}

export default function MemberUsagePage() {
    const { t } = useTranslation();

    return <MemberSubPage title={t("usage.memberTitle")} render={(member) => <MemberUsage member={member} />} />;
}
