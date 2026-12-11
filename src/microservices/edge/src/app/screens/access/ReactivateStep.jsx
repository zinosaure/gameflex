import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ButtonSection } from "../../bricks/ButtonSection.jsx";
import { loginReactivate } from "../../libs/api.js";
import { focusElement } from "../../libs/input.js";
import { FormButton, FormButtons } from "../../ui/Forms.jsx";
import { RecoveryCodes } from "../../ui/Mfa.jsx";

// LE DERNIER TEMPS DE LA CONNEXION D'UN COMPTE QUE SON MEMBRE A DÉSACTIVÉ (`#853` ; le porteur, 2026-12-07 : « reactiver
// leur compte (apres relogin) ») : après le bon mot de passe (Login.jsx) ou le lien d'un compte (Join.jsx), et le code
// de la double authentification s'il l'a (MfaStep.jsx), le service des comptes demande s'il le réactive au lieu d'ouvrir
// la session. `challenge` : sa réponse, `{reactivate, reactivate_token}`. « Réactiver mon compte » le réactive et rend la
// session ; les codes de secours d'une activation faite à cette connexion se montrent UNE fois d'abord, comme dans
// MfaStep. « Revenir » ramène au mot de passe : le compte reste désactivé. Un compte suspendu par un administrateur
// n'arrive jamais ici : sa connexion est refusée.
export default function ReactivateStep({ challenge, onSession, onCancel }) {
    const { t } = useTranslation();
    const [error, setError] = useState("");
    const [pending, setPending] = useState(false);
    const [opened, setOpened] = useState(null);

    useEffect(() => {
        focusElement(document.querySelector('[data-key="reactivate-submit"]'), true);
    }, []);

    const submit = async (event) => {
        event.preventDefault();
        setPending(true);
        setError("");
        const result = await loginReactivate(challenge.reactivate_token);
        setPending(false);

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
        } else if (result.refusal === "mfa_expired") {
            onCancel(t("mfa.expired"));
        } else {
            // Suspendu entre-temps : la connexion le refuse, avec sa raison.
            onCancel(result.detail || t("login.refused"));
        }
    };

    if (opened) {
        return (
            <div className="d-flex flex-column gap-3">
                <h1 className="mb-0 fw-bold">{t("mfa.codesTitle")}</h1>
                <p className="text-body-secondary mb-2">{t("mfa.codesHelp")}</p>
                <RecoveryCodes codes={opened.recovery_codes} onDone={() => onSession(opened)} />
            </div>
        );
    }

    return (
        <form className="d-flex flex-column gap-3" onSubmit={submit}>
            <h1 className="mb-0 fw-bold">{t("login.reactivateTitle")}</h1>
            <p className="text-body-secondary mb-2">{t("login.reactivateHelp")}</p>
            <ButtonSection state={pending ? t("submit.state.pending") : t("submit.reactivate.ready")} reply={error ? { tone: "failed", text: error } : null}>
                <FormButtons split="25/75">
                    <FormButton bare id="reactivate-back" type="button" kind="other" label={t("login.reactivateBack")} isReplaced onClick={() => onCancel("")} />
                    <FormButton bare id="reactivate-submit" label={t("login.reactivate")} isReplaced pending={pending} />
                </FormButtons>
            </ButtonSection>
        </form>
    );
}
