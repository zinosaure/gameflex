// Route : /setup/invite — INVITER : le code QR et l'adresse de cette machine sur le réseau, à scanner, à copier ou, là où l'hôte a sa feuille de partage
// (`shares`, Android ; le porteur, 2026-10-16), à envoyer. Rien ne se crée : chacun s'y connecte avec son compte.
import React from "react";
import { useTranslation } from "react-i18next";
import { CopyField } from "../bricks/CopyField.jsx";
import { EmptyRow } from "../bricks/EmptyRow.jsx";
import NavRow from "../bricks/NavRow.jsx";
import { QrCode } from "../bricks/QrCode.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { Section } from "../bricks/Section.jsx";
import { TextSection } from "../bricks/TextSection.jsx";
import { call } from "./host.js";
import { SetupPage, useSetup } from "./Shared.jsx";

export default function Invite() {
    const { t } = useTranslation();
    const { state } = useSetup();
    const address = state.running ? state.lanUrl : null;

    return (
        <SetupPage title={t("setup.invite")} guides={[["remoteAccess"]]}>
            <Section title={t("setup.inviteTitle")} help={t("setup.inviteAddressHelp")} sense="info">
                <Rows>
                    {address ? (
                        <>
                            <QrCode value={address} />
                            <CopyField id="dc-address" label={t("setup.address")} value={address} />
                            {state.shares && <NavRow id="dc-share" label={t("setup.share")} help={t("setup.shareHelp")} opens="action" icon="bi-share"
                                onOpen={() => { call("/share", "POST", { text: address }); }} />}
                        </>
                    ) : <EmptyRow icon="bi-wifi-off" text={t(state.running ? "setup.inviteNoNetwork" : "setup.inviteStopped")} />}
                </Rows>
            </Section>
            <TextSection title={t("setup.goodToKnow")} icon="bi-info-circle" help={t("setup.inviteKnow")} items={["network", "accounts"].map((key) => ({ key: `dc-invite-${key}`,
                title: t(`setup.inviteTopics.${key}.title`), text: t(`setup.inviteTopics.${key}.text`) }))} />
        </SetupPage>
    );
}
