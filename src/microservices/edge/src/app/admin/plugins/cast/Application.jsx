// Route : /admin/plugins/cast/application — l'identifiant du récepteur.
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { Loading } from "../../../bricks/Loading.jsx";
import { Rows } from "../../../bricks/Rows.jsx";
import { Section } from "../../../bricks/Section.jsx";
import { ButtonSection, saveState, useFormReply } from "../../../bricks/ButtonSection.jsx";
import { TextRow } from "../../../bricks/TextRow.jsx";
import { saveCastSettings } from "../../../libs/api.js";
import { Form, FormButton, formContext } from "../../../ui/Forms.jsx";
import SettingsPage, { useSettingsNavigation } from "../../../settings/SettingsPage.jsx";
import { CAST, useCastApplication } from "../Cast.jsx";

export default function CastApplication() {
    const { t } = useTranslation();
    const { back } = useSettingsNavigation();
    const applicationId = useCastApplication();

    return (
        <SettingsPage title={t("settings.cast.applicationId")} parent={CAST} guides={[["remoteAccess"]]}>
            {applicationId === undefined ? <Section><Loading /></Section> : <CastApplicationForm stored={applicationId} onSaved={() => back(CAST)} />}
        </SettingsPage>
    );
}

// Rien de changé, rien à enregistrer (`isReplaced`) ; un identifiant refusé se dit, le champ reste.
function CastApplicationForm({ stored, onSaved }) {
    const { t } = useTranslation();
    const [values, setValues] = useState({ applicationId: stored });
    const reply = useFormReply(values);
    const [pending, setPending] = useState(false);
    const form = formContext(values, setValues);
    const typed = values.applicationId.trim().toUpperCase();
    const isReplaced = typed !== "" && typed !== stored;

    return (
        <Form props={{ onSubmit: async (event) => {
            event.preventDefault();

            if (!isReplaced || pending) {
                return;
            }
            reply.clear();
            setPending(true);
            const answer = await saveCastSettings(typed);
            setPending(false);

            if (answer.ok) {
                reply.success(t("settings.cast.saved"));
                onSaved();
            } else {
                reply.failed(t(answer.status === 400 ? "settings.cast.invalid" : "settings.saveFailed"));
            }
        } }}>
            <Section title={t("settings.cast.applicationId")} help={t("settings.cast.applicationIdHelp")} sense="modify">
                <Rows>
                    <TextRow id="applicationId" context={form} label={t("settings.cast.applicationId")}
                        props={{ autoComplete: "off", placeholder: "CC1AD845", maxLength: 8, "data-key": "cast-application-id" }} />
                </Rows>
            </Section>
            <ButtonSection state={saveState(t, { changed: isReplaced, pending })} reply={reply.view}>
                <FormButton id="cast-save" label={t("settings.save")} isReplaced={isReplaced} pending={pending} />
            </ButtonSection>
        </Form>
    );
}
