// Route : /account/mfa — ma double authentification (chantier 80, `#809` ; le porteur, 2026-11-24 : « Le joueur décide
// s'il active le MFA ou pas mais l'admin dans membres il peut aussi l'imposer »).
//   - Détails : activée ou non, imposée (par ce serveur, par un administrateur) ou non, les codes de secours restants ;
//   - désactivée : l'activer — le mot de passe, puis le code QR et la clé, puis un premier code ; les codes de secours,
//     montrés une fois ;
//   - activée : UNE SECTION DE DEUX LIENS (`#849` ; le porteur, 2026-12-07 : « mettre une section avec des liens vers les
//     2 formulaire. Car ca porte confusion ») — les deux formulaires avaient les mêmes champs, l'un sous l'autre :
//       …/mfa/codes    refaire les codes de secours (mfa/Codes.jsx) ;
//       …/mfa/disable  la désactiver, le mot de passe et un code (mfa/Disable.jsx). Imposée, sa ligne reste visible et
//                      grisée, sa raison à la place de son aide ; sa page le dit aussi, à qui y arrive par un lien.
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { enableMfa, fetchMfa, startMfa } from "../libs/api.js";
import { Form, formContext, FormButton } from "../ui/Forms.jsx";
import { GuideSection } from "../bricks/GuideSection.jsx";
import { InfoRow } from "../bricks/InfoRow.jsx";
import { Loading } from "../bricks/Loading.jsx";
import NavRow from "../bricks/NavRow.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { Section } from "../bricks/Section.jsx";
import { ButtonSection, useFormReply } from "../bricks/ButtonSection.jsx";
import { CodeRow } from "../bricks/CodeField.jsx";
import { TextRow } from "../bricks/TextRow.jsx";
import { MfaEnrollment, RecoveryCodes } from "../ui/Mfa.jsx";
import SettingsPage, { usePageText, useSettingsNavigation } from "../settings/SettingsPage.jsx";
import { toast } from "../shell/Toasts.jsx";

// La racine en toutes lettres, comme FEDERATION (admin/Federation.jsx) : `${ACCOUNT}/…` se calcule au chargement du
// module, que l'import circulaire SettingsPage → routes → ici atteint avant qu'ACCOUNT n'existe. Il valait `undefined`,
// et chaque lien menait à `/account/undefined/…`, renvoyé à Mon compte (Mes sauvegardes l'a montré le 2026-12-25).
export const MFA = "/account/mfa";
export const MFA_CODES = `${MFA}/codes`;
export const MFA_DISABLE = `${MFA}/disable`;
export const MFA_GUIDES = [["remoteAccess", "keep-it-safe"]];

// L'état de ma double authentification, relu à l'ouverture : `null` en lecture, `false` si le service ne répond pas.
export function useMfa() {
    const [state, setState] = useState(null);
    const reload = async () => {
        const result = await fetchMfa();
        setState(result.ok ? result.item : false);
    };

    useEffect(() => {
        reload();
    }, []);

    return { state, reload };
}

// Qui l'impose : ce serveur, un administrateur, ou personne.
export const requiredByText = (t, state) => (state?.required_by === "server" ? t("mfa.byServer") : state?.required_by === "member" ? t("mfa.byAdmin") : t("mfa.notRequired"));

// Un formulaire envoyé par Entrée comme par son bouton.
export const submitOn = (handler) => ({ onSubmit: (event) => {
    event.preventDefault();
    handler();
} });

// Les champs de l'activation.
const EMPTY = { password: "", code: "" };

export default function Mfa() {
    const { t } = useTranslation();
    const page = usePageText("mfa");
    const { open } = useSettingsNavigation();
    const { state, reload } = useMfa();
    const [setup, setSetup] = useState(null);
    const [codes, setCodes] = useState(null);
    const [values, setValues] = useState(EMPTY);
    const [pending, setPending] = useState("");
    const reply = useFormReply(values);

    // Un geste du formulaire : le champ vidé, l'état relu ; le refus dit tel que le service le traduit.
    const act = async (name, call, onDone) => {
        reply.clear();
        setPending(name);
        const result = await call();
        setPending("");

        if (!result.ok) {
            reply.failed(result.detail || t("settings.saveFailed"));

            return;
        }
        setValues(EMPTY);
        onDone(result.item);
        reload();
    };
    const requiredBy = requiredByText(t, state);
    const form = formContext(values, setValues);

    return (
        <SettingsPage title={page.title}>
            {state === null ? <Section title={t("details")} help={t("mfa.detailsHelp")} sense="info"><Loading /></Section> : (
                <Section title={t("details")} help={t("mfa.detailsHelp")} sense="info">
                    <Rows>
                        <InfoRow label={t("mfa.state")} value={t(state?.enabled ? "mfa.on" : "mfa.off")} />
                        <InfoRow label={t("mfa.required")} value={requiredBy} />
                        <InfoRow label={t("mfa.recoveryLeft")} value={state?.enabled ? String(state.recovery_left) : "-"} />
                    </Rows>
                </Section>
            )}

            {codes && (
                <RecoveryCodes codes={codes} title={t("mfa.codesTitle")} help={t("mfa.codesHelp")} onDone={() => setCodes(null)} />
            )}

            {state && !state.enabled && !codes && (setup ? (
                <Form props={submitOn(() => act("enable", () => enableMfa(values.code), (item) => {
                    setSetup(null);
                    setCodes(item.recovery_codes);
                    toast(t("mfa.enabled"), "success");
                }))}>
                    <Section title={t("mfa.enrollTitle")} help={t("mfa.enrollSettingsHelp")} sense="add">
                        <MfaEnrollment uri={setup.uri} secret={setup.secret} />
                        <Rows className="mt-3">
                            <CodeRow id="mfa-first-code" name="code" label={t("mfa.firstCode")} help={t("mfa.firstCodeHelp")} context={form} />
                        </Rows>
                    </Section>
                    <ButtonSection state={pending === "enable" ? t("submit.state.pending") : values.code.length === 6 ? t("submit.mfaEnable.ready") : t("submit.mfaEnable.idle")} reply={reply.view}>
                        <FormButton id="mfa-enable" label={t("mfa.enable")} isReplaced={values.code.length === 6} pending={pending === "enable"} />
                    </ButtonSection>
                </Form>
            ) : (
                <Form props={submitOn(() => act("setup", () => startMfa(values.password), setSetup))}>
                    <Section title={t("mfa.enrollTitle")} help={t("mfa.startHelp")} sense="add">
                        <Rows>
                            <TextRow id="password" kind="password" label={t("settings.currentPassword")} help={t("mfa.passwordHelp")} context={form}
                                props={{ autoComplete: "current-password", "data-key": "mfa-password" }} />
                        </Rows>
                    </Section>
                    <ButtonSection state={pending === "setup" ? t("submit.state.pending") : values.password ? t("submit.mfaStart.ready") : t("submit.mfaStart.idle")} reply={reply.view}>
                        <FormButton id="mfa-start" label={t("mfa.start")} isReplaced={Boolean(values.password)} pending={pending === "setup"} />
                    </ButtonSection>
                </Form>
            ))}

            {state?.enabled && !codes && (
                <Section title={t("mfa.manageTitle")} help={t("mfa.manageHelp")} sense="modify">
                    <Rows>
                        <NavRow id="mfa-codes" label={t("mfa.renewTitle")} help={t("mfa.renewHelp")} onOpen={() => open(MFA_CODES, "mfa-codes")} />
                        <NavRow id="mfa-disable" danger label={t("mfa.disableTitle")} disabled={state.required}
                            help={state.required ? t("mfa.cannotDisable", { by: requiredBy }) : t("mfa.disableHelp")} onOpen={() => open(MFA_DISABLE, "mfa-disable")} />
                    </Rows>
                </Section>
            )}
            <GuideSection guides={MFA_GUIDES} />
        </SettingsPage>
    );
}
