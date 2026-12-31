// Route : /setup/account — LE COMPTE ROOT : les comptes, puis « Réinitialiser le mot de
// passe root » — un mot de passe tiré au sort, montré une fois ; il ne sert qu'à créer le premier administrateur.
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { CopyField } from "../bricks/CopyField.jsx";
import { InfoRow } from "../bricks/InfoRow.jsx";
import NavRow from "../bricks/NavRow.jsx";
import { Note } from "../bricks/Note.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { Section } from "../bricks/Section.jsx";
import { useConfirm } from "../bricks/use-confirm.jsx";
import { call } from "./host.js";
import { deviceGuide, SetupPage, useSetup } from "./Shared.jsx";
import { toast } from "../shell/Toasts.jsx";

export default function Account() {
    const { t } = useTranslation();
    const confirm = useConfirm();
    const { state } = useSetup();
    const [password, setPassword] = useState("");
    const accounts = state.accounts || {};

    return (
        <SetupPage title={t("setup.rootAccount")} guides={[[deviceGuide(state), "first-start"]]}>
            <Section title={t("setup.accounts")} help={t("setup.accountsHelp")} sense="info">
                <Rows>
                    <InfoRow label={t("setup.root")} value={accounts.root || "root"} />
                    <InfoRow label={t("setup.admins")} value={String(accounts.admins ?? 0)} />
                    <InfoRow label={t("setup.players")} value={String(accounts.players ?? 0)} />
                </Rows>
                {(accounts.admins ?? 0) === 0 && <Note>{t("setup.firstUse")}</Note>}
            </Section>
            <Section title={t("setup.rootPassword")} help={t("setup.rootPasswordHelp")} sense="modify">
                <Rows>
                    {password ? <CopyField id="dc-root-password" label={t("setup.newPassword")} help={t("setup.newPasswordHelp")} value={password} />
                        : <NavRow id="dc-root-reset" label={t("setup.resetRoot")} help={t("setup.resetRootHelp")} opens="confirm"
                            onOpen={() => confirm({ title: t("setup.resetRoot"), message: t("setup.resetRootConfirm"), onConfirm: async () => {
                                const answer = await call("/root-password", "POST", {});

                                if (answer.ok) {
                                    setPassword(answer.password);
                                } else {
                                    toast(t("settings.actionFailed"), "danger");
                                }
                            } })} />}
                </Rows>
            </Section>
        </SetupPage>
    );
}
