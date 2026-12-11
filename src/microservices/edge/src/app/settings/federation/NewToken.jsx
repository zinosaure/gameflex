// Route : /settings/federation/new-token — délivrer un nouvel accès au serveur, par le mode appairage (chantier 106).
// Ses modes alternatifs : /settings/federation/new-token/qr et /settings/federation/new-token/token.
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { ButtonSection, useFormReply } from "../../bricks/ButtonSection.jsx";
import { CopyField } from "../../bricks/CopyField.jsx";
import NavRow from "../../bricks/NavRow.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { useConfirm } from "../../bricks/use-confirm.jsx";
import { cancelPairingCode, createCatalogToken, createInvitation, createPairingCode } from "../../libs/api.js";
import { invitationLink, InvitationReveal, useShareOrigin } from "../../screens/access/Invitation.jsx";
import { AlternativesSection, PairingReveal, usePairing } from "../../screens/access/Pairing.jsx";
import { toast } from "../../shell/Shell.jsx";
import { Form, FormButton, formContext } from "../../ui/Forms.jsx";
import SettingsPage, { useSettingsNavigation } from "../SettingsPage.jsx";
import { FEDERATION_GUIDES } from "../profile/Federation.jsx";
import { ACCESSES, AccessForWhoSection, at, RemoteRightsSection, scopesFor, useLevels } from "../Federation.jsx";

export const NEW_TOKEN = at("new-token");
const NO_RIGHTS = { providers: false, remoteAdmin: false, relayAllowed: false };
const rightsOf = (values) => ({ scopes: scopesFor(values), remoteAdmin: values.remoteAdmin, relayAllowed: values.relayAllowed });

// LE MODE APPAIRAGE D'ABORD (chantier 106 ; le porteur, 2026-12-10 : « Les pages federation mettent en avant la section
// pairing mode. Puis dans la section "mode alternatives" on retrouve par QR code et par Token », et « Sur un serveur qui
// délivre le pairing mode, affiche un bouton dans FormButton pour activer le mode avec confirmation et quand c'est
// confirmé, il affiche le code à 6 chiffres avec le délai. Et en dessous […] le rappel du lien du serveur »). Au-dessus du
// bouton, les droits à distance seuls (sa réponse du 2026-12-10, issue #141 : « Oui c'est ça. ») : l'accès prend le nom
// du serveur qui tape le code, modifiable ensuite sur sa page. Le code ouvre lui-même le mode découverte du serveur, cinq
// minutes ou jusqu'à ce qu'il serve.
//
// Le code prend la page (PairingReveal) ; servi, expiré ou annulé, retour à la liste des accès.
export default function NewToken() {
    const { t } = useTranslation();
    const levels = useLevels();
    const pairing = usePairing();
    const confirm = useConfirm();
    const { back, open } = useSettingsNavigation();
    const [values, setValues] = useState(NO_RIGHTS);
    const reply = useFormReply(values);
    const [pending, setPending] = useState(false);
    const [code, setCode] = useState(null);
    const set = (patch) => setValues((previous) => ({ ...previous, ...patch }));
    const done = () => back(ACCESSES);

    const start = async () => {
        reply.clear();
        setPending(true);
        const answer = await createPairingCode({ kind: "federation", ...rightsOf(values) });
        setPending(false);

        if (!answer.ok || !answer.item) {
            reply.failed(answer.detail || t("settings.actionFailed"));

            return;
        }
        setCode(answer.item);
    };

    return (
        <SettingsPage title={t("fed.newAccess")} parent={ACCESSES} levels={levels} guides={FEDERATION_GUIDES}>
            {code ? (
                <PairingReveal created={code} pairing={pairing} onCancel={() => cancelPairingCode(code.id)} onDone={(text, tone) => {
                    toast(text, tone);
                    setCode(null);
                    done();
                }} />
            ) : (
                <>
                    <Form props={{ onSubmit: (event) => {
                        event.preventDefault();

                        if (!pending) {
                            confirm({ title: t("pairing.activateTitle"), message: t("pairing.activateServer"), confirmLabel: t("pairing.activate"), onConfirm: start });
                        }
                    } }}>
                        <RemoteRightsSection values={values} set={set} />
                        <ButtonSection state={pending ? t("submit.state.pending") : t("submit.pairingMode.ready")} reply={reply.view}>
                            <FormButton id="fd-pair" label={t("pairing.activate")} isReplaced pending={pending} />
                        </ButtonSection>
                    </Form>
                    <AlternativesSection prefix="fd" helps={{ qr: t("fed.byQrHelp"), token: t("fed.byTokenHelp") }}
                        onQr={() => open(`${NEW_TOKEN}/qr`, "fd-alt-qr")} onToken={() => open(`${NEW_TOKEN}/token`, "fd-alt-token")} />
                </>
            )}
        </SettingsPage>
    );
}

// UN MODE ALTERNATIF, À USAGE UNIQUE : l'invitation à scanner ou à envoyer (`qr`), ou le jeton et l'adresse à copier,
// montrés une seule fois (`token`). « Pour qui ? » — le nom de l'accès, que personne ne dit ici à sa place — puis les
// droits ; un bouton, dont le libellé dit ce qu'on obtiendra.
function NewTokenAlternative({ method }) {
    const { t } = useTranslation();
    const levels = useLevels();
    const origin = useShareOrigin();
    const { back } = useSettingsNavigation();
    const [values, setValues] = useState({ label: "", ...NO_RIGHTS });
    const reply = useFormReply(values);
    const [pending, setPending] = useState(false);
    const [created, setCreated] = useState(null);
    const form = formContext(values, setValues);
    const set = (patch) => setValues((previous) => ({ ...previous, ...patch }));
    const label = (values.label || "").trim();
    const done = () => back(ACCESSES);

    const create = async () => {
        reply.clear();
        setPending(true);
        const rights = rightsOf(values);
        const answer = method === "qr" ? await createInvitation({ kind: "federation", label, ...rights })
            : await createCatalogToken(label, rights.scopes, rights.remoteAdmin, rights.relayAllowed);
        setPending(false);

        if (!answer.ok || !answer.item) {
            reply.failed(answer.detail || t("settings.actionFailed"));

            return;
        }
        setCreated(answer.item);
    };

    return (
        <SettingsPage title={t(method === "qr" ? "fed.newAccessQr" : "fed.newAccessToken")} parent={NEW_TOKEN} levels={levels} guides={FEDERATION_GUIDES}>
            {created && method === "qr" ? (
                <InvitationReveal link={invitationLink(origin, created.code)} expiresAt={created.expires_at} title={t("invitations.federationTitle", { label: created.label })} onDone={done} />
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

                    if (label && !pending) {
                        create();
                    }
                } }}>
                    <AccessForWhoSection form={form} />
                    <RemoteRightsSection values={values} set={set} />
                    <ButtonSection state={pending ? t("submit.state.pending") : label ? t("submit.accessCreate.ready") : t("submit.accessCreate.idle")} reply={reply.view}>
                        <FormButton id="fd-create" label={t(method === "qr" ? "invitations.create" : "fed.createToken")} isReplaced={Boolean(label)} pending={pending} />
                    </ButtonSection>
                </Form>
            )}
        </SettingsPage>
    );
}

export const NewTokenQr = () => <NewTokenAlternative method="qr" />;
export const NewTokenToken = () => <NewTokenAlternative method="token" />;
