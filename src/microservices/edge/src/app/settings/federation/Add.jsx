// Route : /settings/federation/add — rejoindre un serveur, par son code d'appairage (chantier 106).
// Ses modes alternatifs : /settings/federation/add/qr et /settings/federation/add/token.
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { ButtonSection, useFormReply } from "../../bricks/ButtonSection.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { TextRow } from "../../bricks/TextRow.jsx";
import { addServerRegistry, checkFederationServer, redeemServerCode, redeemServerInvitation, rescanServer } from "../../libs/api.js";
import { SHELL } from "../../libs/client.js";
import { can, useData } from "../../libs/data.jsx";
import { focusElement } from "../../libs/input.js";
import { InvitationField } from "../../screens/access/Invitation.jsx";
import { AlternativesSection, LocalServersSection, pairingRefusal } from "../../screens/access/Pairing.jsx";
import { Form, FormButton, formContext } from "../../ui/Forms.jsx";
import SettingsPage, { useSettingsNavigation } from "../SettingsPage.jsx";
import { FEDERATION_GUIDES } from "../profile/Federation.jsx";
import { at, JOINED, useLevels } from "../Federation.jsx";
import { toast } from "../../shell/Shell.jsx";

const ADD = at("add");

// LE FORMULAIRE COMMUN AUX TROIS MODES : `serverOf(reply)` désigne le serveur (son lien, le jeton qu'il délivre, ce qu'il
// dit de lui) ou dit son refus ; le serveur rejoint prend LE NOM QU'IL SE DONNE (chantier 106 ; le porteur, 2026-12-10 :
// « Si chaque serveur à un nom […] il n'y a plus besoin d'entrer le nom quand on fait l'appairage. On récupère le nom
// directement mais on garde toujours la possibilité de le changer si on veut ») — sa ligne Nom, sur sa fiche, le change.
// Rien de tapé, rien de changé (CODE_CONVENTIONS.md, `isReplaced`).
function JoinForm({ values, ready, waiting, serverOf, children }) {
    const { t } = useTranslation();
    const { refreshServers } = useData();
    const { back } = useSettingsNavigation();
    const reply = useFormReply(values);
    const [pending, setPending] = useState(false);
    const isReplaced = Object.values(values).some((value) => (value || "").trim());

    const save = async () => {
        reply.clear();
        setPending(true);
        const found = await serverOf(reply);

        if (!found) {
            setPending(false);

            return;
        }
        const answer = await addServerRegistry({ link: found.link, serverToken: found.serverToken, hostname: found.seen.hostname || found.link, identity: found.seen.identity || "" });

        if (!answer.ok) {
            setPending(false);
            reply.failed(answer.detail || t("settings.actionFailed"));

            return;
        }

        if (answer.item?.id) {
            await rescanServer(answer.item.id);
        }
        await refreshServers();
        setPending(false);
        toast(t("fed.added"), "success");
        back(JOINED);
    };

    return (
        <Form props={{ onSubmit: (event) => {
            event.preventDefault();

            if (ready && !pending) {
                save();
            }
        } }}>
            {children}
            <ButtonSection state={pending ? t("submit.state.pending") : ready ? t("submit.serverJoin.ready") : waiting} reply={reply.view}>
                <FormButton id="fd-save" label={t("settings.save")} isReplaced={isReplaced} pending={pending} disabled={!ready} />
            </ButtonSection>
        </Form>
    );
}

// REJOINDRE UN SERVEUR, PAR LE MODE APPAIRAGE D'ABORD (chantier 106 ; le porteur, 2026-12-10 : « Le pairing mode c'est
// direct. Si on doit se connecter sur un serveur fédéré. Il demande le lien du serveur […] et le code d'appairage ») —
// LE LISTING D'ABORD, les serveurs du réseau local en mode appairage (chantier 60), puis l'adresse, toujours tapable, et
// le code. Puis « Modes alternatifs » : l'invitation (QR code) et le jeton, chacun sa page.
export default function AddServer() {
    const { t } = useTranslation();
    const levels = useLevels();
    const { capabilities } = useData();
    const { open } = useSettingsNavigation();
    // LES SERVEURS DU RÉSEAU LOCAL : le kernel les découvre (sujet `discovery`). Le client de la fédération n'en a pas : il
    // ne les voit que dans la coquille Android, qui cherche à sa place (chantier 100, B4.3) ; dans un navigateur,
    // l'adresse se tape.
    const discovers = !can(capabilities, "federationClient") || SHELL !== null;
    const [values, setValues] = useState({ address: "", code: "" });
    const form = formContext(values, setValues);
    const set = (patch) => setValues((previous) => ({ ...previous, ...patch }));
    const ready = Boolean(values.address.trim()) && /^\d{3} ?\d{3}$/.test(values.code.trim());

    const serverOf = async (reply) => {
        const redeemed = await redeemServerCode(values.address, values.code);

        if (!redeemed.ok) {
            reply.failed(pairingRefusal(t, redeemed.errorCode));

            return null;
        }

        return { link: redeemed.data.link, serverToken: redeemed.data.token, seen: redeemed.data };
    };

    return (
        <SettingsPage title={t("fed.join")} parent={JOINED} levels={levels} guides={FEDERATION_GUIDES}>
            {/* La liste du sujet `discovery` : choisir un serveur remplit l'adresse, puis met le curseur dans le champ du
                code (le porteur, 2026-11-26). */}
            {discovers && (
                <LocalServersSection onChoose={(server) => {
                    set({ address: server.link });
                    requestAnimationFrame(() => focusElement(document.querySelector("[data-key=\"fd-code\"]")));
                }} />
            )}
            <JoinForm values={values} ready={ready} waiting={t("submit.serverJoin.idleCode")} serverOf={serverOf}>
                <Section title={t("pairing.modeTitle")} help={t("pairing.joinHelp")} sense="modify">
                    <Rows>
                        <TextRow id="address" context={form} label={t("pairing.urlLabel")} help={t("pairing.urlHelp")}
                            props={{ placeholder: "http://192.168.1.10:10200", "data-key": "fd-address", inputMode: "url", autoComplete: "off" }} />
                        <TextRow id="code" context={form} label={t("pairing.codeLabel")} help={t("pairing.codeHelp")}
                            props={{ placeholder: "000000", "data-key": "fd-code", inputMode: "numeric", autoComplete: "one-time-code", maxLength: 7 }} />
                    </Rows>
                </Section>
            </JoinForm>
            <AlternativesSection prefix="fd-join" helps={{ qr: t("fed.joinByQrHelp"), token: t("fed.joinByTokenHelp") }}
                onQr={() => open(`${ADD}/qr`, "fd-join-alt-qr")} onToken={() => open(`${ADD}/token`, "fd-join-alt-token")} />
        </SettingsPage>
    );
}

// REJOINDRE PAR QR CODE : l'invitation que l'autre serveur a délivrée (son champ, qui scanne ou prend le lien collé).
export function AddServerQr() {
    const { t } = useTranslation();
    const levels = useLevels();
    const [values, setValues] = useState({ invitation: "" });

    const serverOf = async (reply) => {
        const redeemed = await redeemServerInvitation(values.invitation);

        if (!redeemed.ok) {
            reply.failed(t(`invitations.errors.${redeemed.errorCode || "serverUnreachable"}`, { server: "", defaultValue: redeemed.errorMessage || t("fed.unreachable") }));

            return null;
        }

        return { link: redeemed.data.link, serverToken: redeemed.data.token, seen: redeemed.data };
    };

    return (
        <SettingsPage title={t("fed.joinQr")} parent={ADD} levels={levels} guides={FEDERATION_GUIDES}>
            <JoinForm values={values} ready={Boolean(values.invitation.trim())} waiting={t("submit.serverJoin.idleInvitation")} serverOf={serverOf}>
                <Section title={t("invitations.detailTitle")} help={t("fed.invitationDetailHelp")} sense="info">
                    <InvitationField id="fd-invitation" label={t("invitations.fieldLabel")} help={t("invitations.serverFieldHelp")} value={values.invitation}
                        onChange={(invitation) => setValues({ invitation })} />
                </Section>
            </JoinForm>
        </SettingsPage>
    );
}

// REJOINDRE PAR JETON : le lien du serveur et le jeton qu'il a délivré, vérifiés avant d'enregistrer.
export function AddServerToken() {
    const { t } = useTranslation();
    const levels = useLevels();
    const [values, setValues] = useState({ url: "", token: "" });
    const form = formContext(values, setValues);

    const serverOf = async (reply) => {
        const probe = await checkFederationServer(values.url.trim(), values.token.trim());

        if (!probe.ok) {
            reply.failed(probe.errorMessage || t("fed.unreachable"));

            return null;
        }

        return { link: values.url.trim(), serverToken: values.token.trim(), seen: probe.data || {} };
    };

    return (
        <SettingsPage title={t("fed.joinToken")} parent={ADD} levels={levels} guides={FEDERATION_GUIDES}>
            <JoinForm values={values} ready={Boolean(values.url.trim() && values.token.trim())} waiting={t("submit.serverJoin.idleToken")} serverOf={serverOf}>
                <Section title={t("fed.serverTitle")} help={t("fed.serverCheckHelp")} sense="info">
                    <Rows>
                        <TextRow id="url" context={form} label={t("fed.urlLabel")} help={t("fed.gameflexUrlHelp")} props={{ placeholder: "https://gameflex.com", "data-key": "fd-url" }} />
                        <TextRow id="token" context={form} label={t("fed.tokenLabel")} help={t("fed.tokenHelp")} props={{ placeholder: t("fed.tokenLabel"), "data-key": "fd-token" }} />
                    </Rows>
                </Section>
            </JoinForm>
        </SettingsPage>
    );
}
