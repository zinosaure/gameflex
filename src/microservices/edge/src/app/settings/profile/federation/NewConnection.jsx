// Route : /settings/profile/federation/connections/new — créer une nouvelle connexion vers mon compte.
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChoiceRow } from "../../../bricks/ChoiceRow.jsx";
import { CopyField } from "../../../bricks/CopyField.jsx";
import NavRow from "../../../bricks/NavRow.jsx";
import { Rows } from "../../../bricks/Rows.jsx";
import { Section } from "../../../bricks/Section.jsx";
import { SelectRow } from "../../../bricks/SelectRow.jsx";
import { SubmitRow } from "../../../bricks/SubmitRow.jsx";
import { useFeedback } from "../../../bricks/use-feedback.jsx";
import { cancelPairingCode, createInvitation, createMyConnection, createPairingCode } from "../../../libs/api.js";
import { invitationLink, InvitationReveal, useShareOrigin } from "../../../screens/access/Invitation.jsx";
import { PairingReveal, usePairing } from "../../../screens/access/Pairing.jsx";
import { toast } from "../../../shell/Shell.jsx";
import { Form, FormButton, formContext } from "../../../ui/Forms.jsx";
import SettingsPage, { useSettingsNavigation } from "../../SettingsPage.jsx";
import { AccessForWhoSection } from "../../Federation.jsx";
import { CONNECTIONS, durationOptions, TOKEN_GUIDES, useLevels } from "../Federation.jsx";

// LES AIDES DE « POUR QUI ? » pour une connexion (le groupe est celui d'un nouvel accès, Federation.jsx).
const FOR_WHO = { section: "myFed.forWhoSectionHelp", name: "myFed.forWhoHelp" };

// UNE CONNEXION VERS MON COMPTE, PAR L'UNE DES TROIS MÉTHODES (chantier 90 ; le porteur, 2026-11-30 : « dans créer une
// nouvelle connexion, c'est avec les 3 options. Comme pour federation ») — le choix segmenté de « Créer un nouvel accès »,
// aux mêmes mots et dans le même ordre : code d'appairage — proposé d'abord, il ouvre lui-même le mode découverte de mon
// compte —, QR code, jeton. Puis « Pour qui ? » — le groupe d'un nouvel accès — et la durée, avec UN bouton, dont le
// libellé dit ce qu'on obtiendra.
//
// Ce qu'on obtient prend la page : le code et son attente (PairingReveal ; servi, retour à la liste), l'invitation
// (InvitationReveal, sans « Partager » : c'est mon compte), ou le lien et le jeton, jusqu'à « J'ai copié ».
export default function NewConnection() {
    const { t } = useTranslation();
    const feedback = useFeedback();
    const levels = useLevels();
    const origin = useShareOrigin();
    const pairing = usePairing();
    const { back } = useSettingsNavigation();
    const [values, setValues] = useState({ label: "", duration: "", share: "code" });
    const [pending, setPending] = useState(false);
    const [created, setCreated] = useState(null);
    const [invited, setInvited] = useState(null);
    const [code, setCode] = useState(null);
    const form = formContext(values, setValues);
    const set = (patch) => setValues((previous) => ({ ...previous, ...patch }));
    const label = (values.label || "").trim();
    const ready = Boolean(label) && values.duration !== "";
    const done = () => back(CONNECTIONS);

    const create = async () => {
        setPending(true);
        const request = { kind: "account", label, duration: values.duration };
        const answer = values.share === "code" ? await createPairingCode(request)
            : values.share === "qr" ? await createInvitation(request) : await createMyConnection(request);
        setPending(false);

        if (!answer.ok || !answer.item) {
            feedback.failed(answer.detail || t("settings.actionFailed"));

            return;
        }
        ({ code: setCode, qr: setInvited, token: setCreated })[values.share](answer.item);
    };

    return (
        <SettingsPage title={t("myFed.newConnection")} parent={CONNECTIONS} levels={levels} guides={TOKEN_GUIDES}>
            {code ? (
                <PairingReveal created={code} pairing={pairing} onCancel={() => cancelPairingCode(code.id)} onDone={(text) => {
                    toast(text);
                    setCode(null);
                    done();
                }} />
            ) : invited ? (
                <InvitationReveal link={invitationLink(origin, invited.code)} expiresAt={invited.expires_at} title={t("myFed.invitationTitle", { label: invited.label })}
                    canShare={false} onDone={done} />
            ) : created ? (
                <>
                    {/* Le lien et le jeton restent sur sa page : le revoir plus tard ne demande que de l'ouvrir. */}
                    <Section title={t("myFed.createdTitle", { label: created.label })} help={t("myFed.createdHelp")} sense="modify">
                        <Rows>
                            <CopyField id="mf-created-link" label={t("members.tokenLink")} help={t("members.tokenLinkHelp")} value={origin} />
                            <CopyField id="mf-created-token" label={t("members.tokenValue")} help={t("members.tokenValueHelp")} value={created.token || ""} />
                        </Rows>
                    </Section>
                    <Section title={t("more")} help={t("fed.createdMoreHelp")} sense="optional">
                        <Rows>
                            <NavRow id="mf-created-done" icon="bi-check2" label={t("fed.done")} opens="action" onOpen={done} />
                        </Rows>
                    </Section>
                </>
            ) : (
                <Form props={{ onSubmit: (event) => {
                    event.preventDefault();

                    if (ready && !pending) {
                        create();
                    }
                } }}>
                    <Section title={t("fed.joinMethodTitle")} help={t("myFed.methodHelp")} sense="modify">
                        <Rows>
                            <ChoiceRow id="mf-share" label={t("fed.shareAs")} help={t("myFed.shareAsHelp")} value={values.share} onChange={(share) => set({ share })}
                                options={[["code", t("pairing.code")], ["qr", t("fed.shareQr")], ["token", t("fed.shareToken")]]} />
                        </Rows>
                    </Section>
                    <AccessForWhoSection form={form} texts={FOR_WHO} />
                    <Section title={t("myFed.durationTitle")} help={t("myFed.durationHelp")} sense="modify">
                        <Rows>
                            <SelectRow id="mf-duration" label={t("members.tokenDuration")} help={t("members.tokenDurationHelp")} value={values.duration}
                                onChange={(duration) => set({ duration: duration || "" })} options={durationOptions(t)} />
                            <SubmitRow>
                                <FormButton id="mf-create" label={t({ code: "pairing.create", qr: "invitations.create", token: "fed.createToken" }[values.share])}
                                    isReplaced={Boolean(label) && values.duration !== ""} pending={pending} />
                            </SubmitRow>
                        </Rows>
                    </Section>
                </Form>
            )}
        </SettingsPage>
    );
}
