// Route : /settings/profile/mfa/codes — NOUVEAUX CODES DE SECOURS (`#849`, un des deux liens de settings/profile/Mfa.jsx) :
// le mot de passe et un code de l'application, puis les dix nouveaux codes, montrés une fois ; « Je les ai gardés » ramène
// à la double authentification. Les anciens ne valent plus rien.
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { renewRecoveryCodes } from "../../../libs/api.js";
import { Form, formContext, FormButton } from "../../../ui/Forms.jsx";
import { RecoveryCodes } from "../../../ui/Mfa.jsx";
import SettingsPage, { useSettingsNavigation } from "../../SettingsPage.jsx";
import { GuideSection } from "../../../bricks/GuideSection.jsx";
import { Loading } from "../../../bricks/Loading.jsx";
import { Rows } from "../../../bricks/Rows.jsx";
import { Section } from "../../../bricks/Section.jsx";
import { ButtonSection, useFormReply } from "../../../bricks/ButtonSection.jsx";
import { TextRow } from "../../../bricks/TextRow.jsx";
import { MFA, MFA_GUIDES, submitOn, useMfa } from "../Mfa.jsx";

const EMPTY = { password: "", code: "" };

export default function Codes() {
    const { t } = useTranslation();
    const { back } = useSettingsNavigation();
    const { state } = useMfa();
    const [values, setValues] = useState(EMPTY);
    const reply = useFormReply(values);
    const [codes, setCodes] = useState(null);
    const [pending, setPending] = useState(false);
    const form = formContext(values, setValues);

    const renew = async () => {
        reply.clear();
        setPending(true);
        const result = await renewRecoveryCodes(values.password, values.code.trim());
        setPending(false);

        if (!result.ok) {
            reply.failed(result.detail || t("settings.saveFailed"));

            return;
        }
        setValues(EMPTY);
        setCodes(result.item.recovery_codes);
    };

    const body = () => {
        if (codes) {
            return <RecoveryCodes codes={codes} title={t("mfa.codesTitle")} help={t("mfa.codesHelp")} onDone={() => back(MFA)} />;
        }
        if (state === null) {
            return <Section title={t("mfa.renewTitle")} help={t("mfa.renewHelp")} sense="modify"><Loading /></Section>;
        }
        // Arrivé par un lien, elle désactivée : rien à refaire.
        if (!state?.enabled) {
            return <Section title={t("mfa.renewTitle")} help={t("mfa.notEnabled")} sense="info" />;
        }

        return (
            <Form props={submitOn(() => !pending && renew())}>
                <Section title={t("mfa.renewTitle")} help={t("mfa.renewHelp")} sense="modify">
                    <Rows>
                        <TextRow id="password" kind="password" label={t("settings.currentPassword")} help={t("mfa.passwordHelp")} context={form}
                            props={{ autoComplete: "current-password", "data-key": "mfa-renew-password" }} />
                        <TextRow id="code" label={t("mfa.code")} help={t("mfa.codeHelp")} context={form} props={{ autoComplete: "one-time-code", "data-key": "mfa-renew-code" }} />
                    </Rows>
                </Section>
                <ButtonSection state={pending ? t("submit.state.pending") : values.password && values.code.trim() ? t("submit.mfaRenew.ready") : t("submit.mfaRenew.idle")} reply={reply.view}>
                    <FormButton id="mfa-renew" label={t("mfa.renew")} isReplaced={Boolean(values.password && values.code.trim())} pending={pending} />
                </ButtonSection>
            </Form>
        );
    };

    return (
        <SettingsPage title={t("mfa.renewTitle")} parent={MFA}>
            {body()}
            <GuideSection guides={MFA_GUIDES} />
        </SettingsPage>
    );
}
