// Route : /settings/profile/federation/connections/pending/<id> — UNE CONNEXION EN ATTENTE (chantier 90) : pour qui,
// pour combien de temps une fois échangée, jusqu'à quand elle attend ; la révoquer.
import React from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { revokeMyPendingConnection } from "../../../../libs/api.js";
import { dateTime } from "../../../../libs/format.js";
import SettingsPage, { NotFound, useSettingsNavigation } from "../../../SettingsPage.jsx";
import { DangerSection } from "../../../../bricks/DangerSection.jsx";
import { InfoRow } from "../../../../bricks/InfoRow.jsx";
import { Loading } from "../../../../bricks/Loading.jsx";
import { Rows } from "../../../../bricks/Rows.jsx";
import { Section } from "../../../../bricks/Section.jsx";
import { useFeedback } from "../../../../bricks/use-feedback.jsx";
import { usePassed } from "../../../Federation.jsx";
import { loadMyPending, PENDING_CONNECTIONS, TOKEN_GUIDES, useLevels } from "../../Federation.jsx";

export default function Invitation() {
    const { t, i18n } = useTranslation();
    const feedback = useFeedback();
    const { invitationId } = useParams();
    const { back } = useSettingsNavigation();
    const levels = useLevels();
    const invitation = usePassed("invitation", invitationId, loadMyPending);

    if (!invitation) {
        return (
            <SettingsPage title={t("myFed.pendingTitle")} parent={PENDING_CONNECTIONS} levels={levels} guides={TOKEN_GUIDES}>
                {invitation === false ? <NotFound /> : <Section><Loading /></Section>}
            </SettingsPage>
        );
    }

    return (
        <SettingsPage title={invitation.label} parent={PENDING_CONNECTIONS} levels={levels} guides={TOKEN_GUIDES}>
            <Section title={t("invitations.detailTitle")} help={t("myFed.pendingDetailHelp")} sense="info">
                <Rows>
                    <InfoRow icon="bi-person" label={t("fed.forWho")} value={invitation.label} />
                    <InfoRow icon="bi-calendar-event" label={t("members.tokenDuration")} value={invitation.duration ? t(`members.tokenDurations.${invitation.duration}`) : null} />
                    <InfoRow icon="bi-hourglass-split" label={t("invitations.expiresLabel")} value={dateTime(invitation.expires_at, i18n.language)} />
                </Rows>
            </Section>
            <DangerSection id={`mf-inv-revoke-${invitation.id}`} help={t("invitations.revokeHelp")} label={t("invitations.revokeTitle")} confirmLabel={t("fed.revoke")}
                question={`${t("invitations.revokeConfirm")} ${invitation.label}`} onConfirm={async () => {
                    const answer = await revokeMyPendingConnection(invitation.id);
                    feedback.result(answer.ok, t("invitations.revoked", { name: invitation.label }), answer.detail || t("settings.actionFailed"));

                    if (answer.ok) {
                        back(PENDING_CONNECTIONS);
                    }
                }} />
        </SettingsPage>
    );
}
