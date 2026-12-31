import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { ButtonSection } from "../../bricks/ButtonSection.jsx";
import { CodeField } from "../../bricks/CodeField.jsx";
import { loginMfa } from "../../libs/api.js";
import { Form, formContext, FormButton, FormButtons } from "../../ui/Forms.jsx";
import { MfaEnrollment, RecoveryCodes } from "../../ui/Mfa.jsx";

// LE SECOND TEMPS DE LA CONNEXION (chantier 80, `#809`) : après le bon mot de passe (Login.jsx) ou le lien d'un compte
// (Join.jsx), quand le service des comptes demande un code plutôt que d'ouvrir la session. `challenge` : sa réponse —
// `mfa: "code"` (le code de l'application, ou un code de secours), ou `mfa: "enroll"` (la double authentification est
// imposée et pas encore activée : le code QR, la clé, puis un premier code). Une activation finie montre les codes de
// secours UNE fois, avant d'entrer. `onSession` : la session ouverte ; `onCancel` : revenir au mot de passe ; `onNext` :
// un temps de plus, la réactivation d'un compte que son membre a désactivé (`#853`, ReactivateStep.jsx).
//
// LE CODE DE L'APPLICATION A SES SIX CASES, et le dernier chiffre l'envoie ; UN CODE DE SECOURS, des lettres et des chiffres, a son
// champ et son bouton : un lien passe de l'un à l'autre, comme à la connexion (Login.jsx).
export default function MfaStep({ challenge, onSession, onNext, onCancel }) {
    const { t } = useTranslation();
    const [values, setValues] = useState({ code: "" });
    const form = formContext(values, setValues);
    const [error, setError] = useState("");
    const [pending, setPending] = useState(false);
    const [opened, setOpened] = useState(null);
    const enroll = challenge.mfa === "enroll";
    const [recovery, setRecovery] = useState(false);

    const send = async (code) => {
        if (pending || !code) {
            return;
        }
        setPending(true);
        setError("");
        const result = await loginMfa(challenge.mfa_token, code);
        setPending(false);

        if (result.ok && result.item?.reactivate) {
            onNext(result.item);

            return;
        }
        if (result.ok && result.item?.access_token) {
            if (result.item.recovery_codes?.length) {
                setOpened(result.item);
            } else {
                onSession(result.item);
            }

            return;
        }
        if (result.status === 0) {
            setError(t("login.unreachable"));
        } else if (result.status === 429) {
            setError(t("mfa.tooMany"));
        } else if (result.refusal === "mfa_expired") {
            onCancel(t("mfa.expired"));
        } else {
            setError(t("mfa.refused"));
            setValues({ code: "" });
        }
    };

    if (opened) {
        return (
            <form onSubmit={(event) => event.preventDefault()}>
                <h1>{t("mfa.codesTitle")}</h1>
                <p>{t("mfa.codesHelp")}</p>
                <RecoveryCodes codes={opened.recovery_codes} onDone={() => onSession(opened)} />
            </form>
        );
    }

    return (
        <form onSubmit={(event) => {
            event.preventDefault();
            send(values.code.trim());
        }}>
            <h1>{t(enroll ? "mfa.enrollTitle" : "mfa.title")}</h1>
            <p>{t(enroll ? "mfa.enrollHelp" : recovery ? "mfa.recoveryHelp" : "mfa.appHelp")}</p>
            {enroll && <MfaEnrollment uri={challenge.uri} secret={challenge.secret} />}
            {recovery ? (
                <Form.Text name="code" context={form} props={{ "data-nav": true, "data-key": "mfa-recovery-code", autoComplete: "off", autoCapitalize: "none", spellCheck: false,
                    placeholder: t("mfa.recoveryCode"), "aria-label": t("mfa.recoveryCode") }} />
            ) : (
                <CodeField id="mfa-code" eager={!enroll} label={t(enroll ? "mfa.firstCode" : "mfa.code")} value={values.code} refused={Boolean(error) && !values.code} busy={pending}
                    onChange={(code) => setValues({ code })} onDone={send} />
            )}
            {!enroll && (
                <button type="button" className="gf-link" data-nav data-key="mfa-mode" onClick={() => {
                    setRecovery(!recovery);
                    setValues({ code: "" });
                    setError("");
                }}>{t(recovery ? "mfa.withApp" : "mfa.withRecovery")}</button>
            )}
            <ButtonSection state={pending ? t("submit.state.pending") : !recovery ? t("submit.code.digits") : values.code.trim() ? t("submit.code.ready") : t("submit.code.idle")}
                reply={error ? { tone: "failed", text: error } : null}>
                {recovery ? (
                    <FormButtons split="25/75">
                        <FormButton id="mfa-back" type="button" kind="other" label={t("mfa.back")} isReplaced onClick={() => onCancel("")} />
                        <FormButton id="mfa-submit" label={t("mfa.verify")} isReplaced={Boolean(values.code.trim())} pending={pending} disabled={!values.code.trim()} />
                    </FormButtons>
                ) : <FormButton id="mfa-back" type="button" kind="other" label={t("mfa.back")} isReplaced onClick={() => onCancel("")} />}
            </ButtonSection>
        </form>
    );
}
