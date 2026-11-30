// Route : /settings/federation/new-token — créer un nouvel accès.
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChoiceRow } from "../../bricks/ChoiceRow.jsx";
import { CopyField } from "../../bricks/CopyField.jsx";
import NavRow from "../../bricks/NavRow.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { SubmitRow } from "../../bricks/SubmitRow.jsx";
import { useFeedback } from "../../bricks/use-feedback.jsx";
import { cancelPairingCode, createCatalogToken, createInvitation, createPairingCode } from "../../libs/api.js";
import { invitationLink, InvitationReveal, useShareOrigin } from "../../screens/access/Invitation.jsx";
import { PairingReveal, usePairing } from "../../screens/access/Pairing.jsx";
import { toast } from "../../shell/Shell.jsx";
import { Form, FormButton, formContext } from "../../ui/Forms.jsx";
import SettingsPage, { useSettingsNavigation } from "../SettingsPage.jsx";
import { FEDERATION_GUIDES } from "../profile/Federation.jsx";
import { ACCESSES, AccessForWhoSection, RemoteRightsSection, scopesFor, useLevels } from "../Federation.jsx";

// CRÉER UN ACCÈS, PAR L'UNE DES TROIS MÉTHODES (le porteur, 2026-11-30 : « dans créer un nouvel accès il faut avoir les
// liens vers les 3 options (comme dans Rejoindre un serveur) : code appairage, QR code ou jeton classique ») — le même
// choix segmenté que « Rejoindre un serveur », dans le même ordre. LE CODE D'APPAIRAGE EST PROPOSÉ D'ABORD (« c'est le
// plus facile ») ; il ouvre lui-même le mode découverte du serveur, cinq minutes ou jusqu'à ce qu'il serve (« pas besoin
// d'avoir le switch mode découverte »). Puis les deux groupes communs aux trois méthodes, « Pour qui ? » et « Droits à
// distance » (Federation.jsx) ; UN bouton, dont le libellé dit ce qu'on obtiendra (« Créer le code », « Créer
// l'invitation », « Créer le jeton »).
//
// Ce qu'on obtient prend la page : le code et son attente (PairingReveal ; servi, retour à la liste des accès), l'invitation
// (InvitationReveal), ou le lien et le jeton montrés une seule fois, jusqu'à « J'ai copié ».
export default function NewToken() {
    const { t } = useTranslation();
    const feedback = useFeedback();
    const levels = useLevels();
    const origin = useShareOrigin();
    const pairing = usePairing();
    const { back } = useSettingsNavigation();
    const [values, setValues] = useState({ label: "", providers: false, remoteAdmin: false, relayAllowed: false, share: "code" });
    const [pending, setPending] = useState(false);
    const [created, setCreated] = useState(null);
    const [invited, setInvited] = useState(null);
    const [code, setCode] = useState(null);
    const form = formContext(values, setValues);
    const set = (patch) => setValues((previous) => ({ ...previous, ...patch }));
    const label = (values.label || "").trim();
    const ready = Boolean(label);
    const done = () => back(ACCESSES);
    const rights = { scopes: scopesFor(values), remoteAdmin: values.remoteAdmin, relayAllowed: values.relayAllowed };

    // Chaque méthode, sa demande et ce qu'elle montre ensuite.
    const create = async () => {
        setPending(true);
        const answer = values.share === "code" ? await createPairingCode({ kind: "federation", label, ...rights })
            : values.share === "qr" ? await createInvitation({ kind: "federation", label, ...rights })
                : await createCatalogToken(label, rights.scopes, rights.remoteAdmin, rights.relayAllowed);
        setPending(false);

        if (!answer.ok || !answer.item) {
            feedback.failed(answer.detail || t("settings.actionFailed"));

            return;
        }
        ({ code: setCode, qr: setInvited, token: setCreated })[values.share](answer.item);
    };

    return (
        <SettingsPage title={t("fed.newAccess")} parent={ACCESSES} levels={levels} guides={FEDERATION_GUIDES}>
            {code ? (
                <PairingReveal created={code} pairing={pairing} onCancel={() => cancelPairingCode(code.id)} onDone={(text) => {
                    toast(text);
                    setCode(null);
                    done();
                }} />
            ) : invited ? (
                <InvitationReveal link={invitationLink(origin, invited.code)} expiresAt={invited.expires_at} title={t("invitations.federationTitle", { label: invited.label })} onDone={done} />
            ) : created ? (
                <>
                    {/* Montré une seule fois : l'aide du groupe le dit, plus un encadré `alert` (le porteur, 2026-11-16). */}
                    <Section title={t("fed.createdTitle", { label: created.label })} help={`${t("fed.createdHelp")} ${t("fed.onceOnly")}`} sense="modify">
                        <Rows>
                            <CopyField id="fd-created-link" label={t("fed.linkLabel")} help={t("fed.linkHelp")} value={origin} />
                            <CopyField id="fd-created-token" label={t("fed.tokenLabel")} help={t("fed.tokenOnceHelp")} value={created.token || ""} />
                        </Rows>
                    </Section>
                    {/* « J'ai copié » referme la page : une ligne de « Plus », comme « Terminé » d'une invitation (47 des modèles). */}
                    <Section title={t("more")} help={t("fed.createdMoreHelp")} sense="optional">
                        <Rows>
                            <NavRow id="fd-created-done" icon="bi-check2" label={t("fed.done")} opens="action" onOpen={done} />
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
                    <Section title={t("fed.joinMethodTitle")} help={t("fed.shareMethodHelp")} sense="modify">
                        <Rows>
                            <ChoiceRow id="fd-share" label={t("fed.shareAs")} help={t("fed.shareAsHelp")} value={values.share} onChange={(share) => set({ share })}
                                options={[["code", t("pairing.code")], ["qr", t("fed.shareQr")], ["token", t("fed.shareToken")]]} />
                        </Rows>
                    </Section>
                    <AccessForWhoSection form={form} />
                    <RemoteRightsSection values={values} set={set}>
                        <FormButton id="fd-create" label={t({ code: "pairing.create", qr: "invitations.create", token: "fed.createToken" }[values.share])}
                            isReplaced={Boolean(label)} pending={pending} />
                    </RemoteRightsSection>
                </Form>
            )}
        </SettingsPage>
    );
}
