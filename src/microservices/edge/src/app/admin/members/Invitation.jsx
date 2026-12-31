// Route : /admin/members/<id>/invitation — LE LIEN D'UN MEMBRE, MONTRÉ UNE FOIS (chantier 55) : celui de sa création, un nouveau, ou
// celui de la réinitialisation de son mot de passe. Il lui est remis par le geste qui le crée (Members.jsx, handInvitation) ; la page
// rechargée, il n'y est plus : retour à la liste, qui en crée un autre.
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useParams } from "react-router-dom";
import { InvitationReveal, useMemberLink } from "../../screens/access/Invitation.jsx";
import SettingsPage, { openPath, useSettingsNavigation } from "../../settings/SettingsPage.jsx";
import { memberName, MEMBERS, MEMBERS_GUIDES, takeInvitation } from "../Members.jsx";

export default function MemberInvitation() {
    const { t } = useTranslation();
    const { memberId } = useParams();
    const { back } = useSettingsNavigation();
    const memberLink = useMemberLink();
    const [shown] = useState(() => takeInvitation(memberId));
    const list = openPath(MEMBERS, memberId);

    if (!shown) {
        return <Navigate to={list} replace />;
    }
    const { member, invitation } = shown;

    return (
        <SettingsPage title={memberName(member)} parent={list} guides={MEMBERS_GUIDES}>
            <InvitationReveal link={memberLink(invitation.code)} expiresAt={invitation.expires_at} title={t("members.invitationTitle", { name: memberName(member) })}
                help={t(invitation.kind === "reset" ? "members.invitationResetHelp" : "members.invitationHelp")} validity="members.invitationValidUntil" onDone={() => back(list)} />
        </SettingsPage>
    );
}
