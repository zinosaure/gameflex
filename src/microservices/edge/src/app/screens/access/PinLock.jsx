import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { ButtonSection } from "../../bricks/ButtonSection.jsx";
import { CLIENT, clientPin, forgetClientAccounts } from "../../libs/client.js";
import { useScreenInput } from "../../libs/input.js";
import { useConfirm } from "../../bricks/use-confirm.jsx";
import { Form, formContext, FormButton, FormButtons } from "../../ui/Forms.jsx";

// LE VERROU DE L'APPAREIL (chantier 100, B3.7) : au client de la fédération, un code PIN de quatre chiffres, facultatif
// (Réglages › Code PIN), demandé à l'ouverture de la page — avant tout écran. Le dessin de l'écran de connexion
// (Login.jsx), et ses deux boutons côte à côte comme le second facteur (MfaStep.jsx) : « Code oublié » et
// « Déverrouiller ». Oublié, le code part avec les comptes qu'il gardait (forgetClientAccounts) ; les serveurs restent.
export default function PinGate({ children }) {
    const [locked, setLocked] = useState(() => CLIENT && Boolean(clientPin()));

    return locked ? <PinLock onUnlock={() => setLocked(false)} /> : children;
}

function PinLock({ onUnlock }) {
    const { t } = useTranslation();
    const confirm = useConfirm();
    const [values, setValues] = useState({ pin: "" });
    const form = formContext(values, setValues);
    const [error, setError] = useState("");

    useScreenInput({});

    const submit = (event) => {
        event.preventDefault();

        if (values.pin === clientPin()) {
            onUnlock();

            return;
        }
        setError(t("pin.refused"));
        setValues({ pin: "" });
    };

    const forgot = () => confirm({
        title: t("pin.forgotTitle"),
        message: t("pin.forgotMessage"),
        confirmLabel: t("pin.forgotConfirm"),
        onConfirm: async () => {
            await forgetClientAccounts();
            // La page repart de zéro, sans compte ni code.
            window.location.reload();
        },
    });

    return (
        <main className="login">
            <form className="d-flex flex-column gap-3" onSubmit={submit}>
                <h1 className="mb-0 fw-bold">GameFlex</h1>
                <p className="text-body-secondary mb-2">{t("pin.help")}</p>
                <Form.Password name="pin" context={form} props={{ "data-nav": true, "data-key": "pin-code", inputMode: "numeric", maxLength: 4, autoComplete: "off",
                    placeholder: t("pin.code"), "aria-label": t("pin.code") }} />
                {/* Le refus dans le texte du bouton, comme à la connexion (`#917`). */}
                <ButtonSection state={values.pin.length === 4 ? t("submit.code.ready") : t("submit.pinUnlock.idle")} reply={error ? { tone: "failed", text: error } : null}>
                    <FormButtons split="25/75">
                        <FormButton bare id="pin-forgot" type="button" kind="other" label={t("pin.forgot")} isReplaced onClick={forgot} />
                        <FormButton bare id="pin-unlock" label={t("pin.unlock")} isReplaced={Boolean(values.pin)} disabled={values.pin.length !== 4} />
                    </FormButtons>
                </ButtonSection>
            </form>
        </main>
    );
}
