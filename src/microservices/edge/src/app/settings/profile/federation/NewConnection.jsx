// Route : /settings/profile/federation/connections/new — délivrer une nouvelle connexion fédérée vers mon compte, par le
// mode appairage (chantier 106). Ses modes alternatifs : …/connections/new/qr et …/connections/new/token.
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { CopyField } from "../../../bricks/CopyField.jsx";
import NavRow from "../../../bricks/NavRow.jsx";
import { Rows } from "../../../bricks/Rows.jsx";
import { Section } from "../../../bricks/Section.jsx";
import { SelectRow } from "../../../bricks/SelectRow.jsx";
import { ButtonSection, useFormReply } from "../../../bricks/ButtonSection.jsx";
import { useConfirm } from "../../../bricks/use-confirm.jsx";
import { cancelPairingCode, createInvitation, createMyConnection, createPairingCode } from "../../../libs/api.js";
import { invitationLink, InvitationReveal, useShareOrigin } from "../../../screens/access/Invitation.jsx";
import { AlternativesSection, PairingReveal, usePairing } from "../../../screens/access/Pairing.jsx";
import { toast } from "../../../shell/Shell.jsx";
import { Form, FormButton, formContext } from "../../../ui/Forms.jsx";
import SettingsPage, { useSettingsNavigation } from "../../SettingsPage.jsx";
import { AccessForWhoSection } from "../../Federation.jsx";
import { CONNECTIONS, durationOptions, NEW_CONNECTION, TOKEN_GUIDES, useLevels } from "../Federation.jsx";

// LES AIDES DE « POUR QUI ? » pour une connexion (le groupe est celui d'un nouvel accès, Federation.jsx).
const FOR_WHO = { section: "myFed.forWhoSectionHelp", name: "myFed.forWhoHelp" };

// La durée d'une connexion, demandée par chacun des trois modes.
function DurationSection({ values, set }) {
    const { t } = useTranslation();

    return (
        <Section title={t("myFed.durationTitle")} help={t("myFed.durationHelp")} sense="modify">
            <Rows>
                <SelectRow id="mf-duration" label={t("members.tokenDuration")} help={t("members.tokenDurationHelp")} value={values.duration}
                    onChange={(duration) => set({ duration: duration || "" })} options={durationOptions(t)} />
            </Rows>
        </Section>
    );
}

// UNE CONNEXION VERS MON COMPTE, PAR LE MODE APPAIRAGE D'ABORD (chantier 106 ; le porteur, 2026-12-10 : « Les pages
// federation mettent en avant la section pairing mode. Puis dans la section "mode alternatives" on retrouve par QR code
// et par Token ») — la page de « Délivrer un nouvel accès au serveur », pour mon compte : la durée au-dessus du bouton,
// qui active le mode appairage de mon compte après confirmation. La connexion prend le nom du serveur ou de l'appareil
// qui tape le code, modifiable ensuite sur sa page.
//
// Le code prend la page (PairingReveal) ; servi, expiré ou annulé, retour à la liste des connexions.
export default function NewConnection() {
    const { t } = useTranslation();
    const levels = useLevels();
    const pairing = usePairing();
    const confirm = useConfirm();
    const { back, open } = useSettingsNavigation();
    const [values, setValues] = useState({ duration: "" });
    const reply = useFormReply(values);
    const [pending, setPending] = useState(false);
    const [code, setCode] = useState(null);
    const set = (patch) => setValues((previous) => ({ ...previous, ...patch }));
    const ready = values.duration !== "";
    const done = () => back(CONNECTIONS);

    const start = async () => {
        reply.clear();
        setPending(true);
        const answer = await createPairingCode({ kind: "account", duration: values.duration });
        setPending(false);

        if (!answer.ok || !answer.item) {
            reply.failed(answer.detail || t("settings.actionFailed"));

            return;
        }
        setCode(answer.item);
    };

    return (
        <SettingsPage title={t("myFed.newConnection")} parent={CONNECTIONS} levels={levels} guides={TOKEN_GUIDES}>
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

                        if (ready && !pending) {
                            confirm({ title: t("pairing.activateTitle"), message: t("pairing.activateAccount"), confirmLabel: t("pairing.activate"), onConfirm: start });
                        }
                    } }}>
                        <DurationSection values={values} set={set} />
                        <ButtonSection state={pending ? t("submit.state.pending") : ready ? t("submit.pairingMode.ready") : t("submit.pairingMode.idleDuration")} reply={reply.view}>
                            <FormButton id="mf-pair" label={t("pairing.activate")} isReplaced={ready} pending={pending} />
                        </ButtonSection>
                    </Form>
                    <AlternativesSection prefix="mf" helps={{ qr: t("myFed.byQrHelp"), token: t("myFed.byTokenHelp") }}
                        onQr={() => open(`${NEW_CONNECTION}/qr`, "mf-alt-qr")} onToken={() => open(`${NEW_CONNECTION}/token`, "mf-alt-token")} />
                </>
            )}
        </SettingsPage>
    );
}

// UN MODE ALTERNATIF, À USAGE UNIQUE : l'invitation (`qr`, sans « Partager » : c'est mon compte), ou le lien et le jeton
// (`token`), qui restent sur la page de la connexion. « Pour qui ? » et la durée ; un bouton, dont le libellé dit ce
// qu'on obtiendra.
function NewConnectionAlternative({ method }) {
    const { t } = useTranslation();
    const levels = useLevels();
    const origin = useShareOrigin();
    const { back } = useSettingsNavigation();
    const [values, setValues] = useState({ label: "", duration: "" });
    const reply = useFormReply(values);
    const [pending, setPending] = useState(false);
    const [created, setCreated] = useState(null);
    const form = formContext(values, setValues);
    const set = (patch) => setValues((previous) => ({ ...previous, ...patch }));
    const label = (values.label || "").trim();
    const ready = Boolean(label) && values.duration !== "";
    const done = () => back(CONNECTIONS);

    const create = async () => {
        reply.clear();
        setPending(true);
        const request = { kind: "account", label, duration: values.duration };
        const answer = method === "qr" ? await createInvitation(request) : await createMyConnection(request);
        setPending(false);

        if (!answer.ok || !answer.item) {
            reply.failed(answer.detail || t("settings.actionFailed"));

            return;
        }
        setCreated(answer.item);
    };

    return (
        <SettingsPage title={t(method === "qr" ? "myFed.newConnectionQr" : "myFed.newConnectionToken")} parent={NEW_CONNECTION} levels={levels} guides={TOKEN_GUIDES}>
            {created && method === "qr" ? (
                <InvitationReveal link={invitationLink(origin, created.code)} expiresAt={created.expires_at} title={t("myFed.invitationTitle", { label: created.label })}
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
                    <AccessForWhoSection form={form} texts={FOR_WHO} />
                    <DurationSection values={values} set={set} />
                    <ButtonSection state={pending ? t("submit.state.pending") : ready ? t("submit.myFedCreate.ready") : t("submit.myFedCreate.idle")} reply={reply.view}>
                        <FormButton id="mf-create" label={t(method === "qr" ? "invitations.create" : "fed.createToken")} isReplaced={ready} pending={pending} />
                    </ButtonSection>
                </Form>
            )}
        </SettingsPage>
    );
}

export const NewConnectionQr = () => <NewConnectionAlternative method="qr" />;
export const NewConnectionToken = () => <NewConnectionAlternative method="token" />;
