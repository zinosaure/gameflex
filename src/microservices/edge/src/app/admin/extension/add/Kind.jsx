// Route : /admin/extension/add/<genre> — la connexion d'un genre.
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import { ButtonSection, saveState, useFormReply } from "../../../bricks/ButtonSection.jsx";
import { GuideSection } from "../../../bricks/GuideSection.jsx";
import { Rows } from "../../../bricks/Rows.jsx";
import { Section } from "../../../bricks/Section.jsx";
import { addResource } from "../../../libs/api.js";
import { FormButton, Ruleset } from "../../../ui/Forms.jsx";
import SettingsPage, { openPath } from "../../../settings/SettingsPage.jsx";
import { emptyResource, KINDS, ResourceFields, resourceForm, resourceReady, sentValues } from "../ExternalResources.jsx";
import { EXTERNAL_GUIDES } from "../../Extension.jsx";
import { toast } from "../../../shell/Toasts.jsx";

// LE FORMULAIRE D'UN GENRE : celui de gameflex-federation (ExternalResources.jsx), anonyme ou avec un compte. Enregistrée,
// la ressource se lit en fond, et sa page s'ouvre.
export default function AddExternalKind() {
    const { t } = useTranslation();
    const { kind } = useParams();
    const navigate = useNavigate();
    const [values, setValues] = useState(() => emptyResource(kind));
    const [pending, setPending] = useState(false);
    const reply = useFormReply(values);
    const form = resourceForm(values, setValues, kind, t);

    if (!KINDS.some((entry) => entry.kind === kind)) {
        return <Navigate to="/admin/extension/add" replace />;
    }

    return (
        <SettingsPage title={t(`fedService.kinds.${kind}.add`)} parent="/admin/extension/add">
            <form onSubmit={async (event) => {
                event.preventDefault();
                if (!resourceReady(values, kind) || Ruleset.hasFeedbacks(form)) {
                    return;
                }
                reply.clear();
                setPending(true);
                const answer = await addResource({ ...sentValues(values, kind), kind });
                setPending(false);
                if (!answer.ok) {
                    reply.failed(answer.errorMessage || t("fedService.failed"));

                    return;
                }
                toast(t("fedService.connections.added"), "success");
                navigate(openPath("/admin/extension/external", answer.data.id), { replace: true });
            }}>
                <Section title={t("resources.external.connection")} help={t(`fedService.kinds.${kind}.intro`)} sense="modify">
                    <Rows>
                        <ResourceFields kind={kind} form={form} values={values} setValues={setValues} />
                    </Rows>
                </Section>
                <ButtonSection state={saveState(t, { changed: resourceReady(values, kind), broken: Ruleset.hasFeedbacks(form), pending })} reply={reply.view}>
                    <FormButton id="rx-add" label={t("fedService.connections.add")} isReplaced={resourceReady(values, kind)} disabled={Boolean(Ruleset.hasFeedbacks(form))}
                        pending={pending} />
                </ButtonSection>
            </form>
            <GuideSection guides={EXTERNAL_GUIDES} />
        </SettingsPage>
    );
}
