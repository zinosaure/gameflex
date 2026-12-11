// Route : /settings/profile/mfa/disable — DÉSACTIVER LA DOUBLE AUTHENTIFICATION (`#849`, un des deux liens de
// settings/profile/Mfa.jsx) : le mot de passe et un code de l'application ; faite, la page revient à la double
// authentification. Imposée (par ce serveur, par un administrateur), le formulaire reste là, désactivé par son Ruleset,
// sa raison à la place de l'aide de ses champs : sa ligne est déjà grisée, mais on arrive aussi par un lien.
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { disableMfa } from "../../../libs/api.js";
import { Form, formContext, FormButton, Ruleset } from "../../../ui/Forms.jsx";
import SettingsPage, { useSettingsNavigation } from "../../SettingsPage.jsx";
import { GuideSection } from "../../../bricks/GuideSection.jsx";
import { Loading } from "../../../bricks/Loading.jsx";
import { Rows } from "../../../bricks/Rows.jsx";
import { Section } from "../../../bricks/Section.jsx";
import { ButtonSection, useFormReply } from "../../../bricks/ButtonSection.jsx";
import { TextRow } from "../../../bricks/TextRow.jsx";
import { MFA, MFA_GUIDES, requiredByText, submitOn, useMfa } from "../Mfa.jsx";
import { toast } from "../../../shell/Shell.jsx";

const EMPTY = { password: "", code: "" };

export default function Disable() {
    const { t } = useTranslation();
    const { back } = useSettingsNavigation();
    const { state } = useMfa();
    const [values, setValues] = useState(EMPTY);
    const [pending, setPending] = useState(false);
    const required = Boolean(state?.required);
    const imposed = () => (required ? Ruleset.isDisabled(t("mfa.cannotDisable", { by: requiredByText(t, state) })) : null);
    const form = formContext(values, setValues, { password: imposed, code: imposed });
    const reply = useFormReply(values);

    const disable = async () => {
        reply.clear();
        setPending(true);
        const result = await disableMfa(values.password, values.code.trim());
        setPending(false);

        if (!result.ok) {
            reply.failed(result.detail || t("settings.saveFailed"));

            return;
        }
        setValues(EMPTY);
        toast(t("mfa.disabled"), "success");
        back(MFA);
    };

    const body = () => {
        if (state === null) {
            return <Section title={t("danger")} help={t("mfa.disableHelp")} sense="danger"><Loading /></Section>;
        }
        // Arrivé par un lien, elle déjà désactivée : rien à faire.
        if (!state?.enabled) {
            return <Section title={t("mfa.disableTitle")} help={t("mfa.notEnabled")} sense="info" />;
        }

        return (
            <Form props={submitOn(() => !required && !pending && disable())}>
                <Section title={t("danger")} help={t("mfa.disableHelp")} sense="danger">
                    <Rows>
                        <TextRow id="password" kind="password" label={t("settings.currentPassword")} help={t("mfa.passwordHelp")} context={form}
                            props={{ autoComplete: "current-password", "data-key": "mfa-off-password" }} />
                        <TextRow id="code" label={t("mfa.code")} help={t("mfa.codeHelp")} context={form} props={{ autoComplete: "one-time-code", "data-key": "mfa-off-code" }} />
                    </Rows>
                </Section>
                <ButtonSection state={required ? t("submit.mfaDisable.required") : pending ? t("submit.state.pending")
                        : values.password && values.code.trim() ? t("submit.mfaDisable.ready") : t("submit.mfaDisable.idle")} reply={reply.view}>
                    <FormButton id="mfa-disable" kind="danger" label={t("mfa.disable")} isReplaced={Boolean(values.password && values.code.trim())} disabled={required}
                        pending={pending} />
                </ButtonSection>
            </Form>
        );
    };

    return (
        <SettingsPage title={t("mfa.disableTitle")} parent={MFA}>
            {body()}
            <GuideSection guides={MFA_GUIDES} />
        </SettingsPage>
    );
}
