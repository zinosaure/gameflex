// Route : /admin/members/<id>/usage/sessions : SES PARTIES UNE À UNE, les plus récentes de la période : leur jeu, leur
// début et leur fin, leur temps et les données reçues.
import React from "react";
import { useTranslation } from "react-i18next";
import { memberUsage } from "../../../libs/api.js";
import { UsagePeriod, UsageSessions, usePeriod, useUsage } from "../../../account/MyUsage.jsx";
import { MemberSubPage } from "../../Members.jsx";

function MemberSessions({ member }) {
    const [period, setPeriod] = usePeriod();
    const [usage] = useUsage(() => memberUsage(member.id, period), `${member.id}|${period.key}`);

    return (
        <>
            <UsagePeriod period={period} onChange={setPeriod} />
            <UsageSessions usage={usage} />
        </>
    );
}

export default function MemberSessionsPage() {
    const { t } = useTranslation();

    return <MemberSubPage title={t("usage.sessionsTitle")} under={["usage", t("usage.memberTitle")]} render={(member) => <MemberSessions member={member} />} />;
}
