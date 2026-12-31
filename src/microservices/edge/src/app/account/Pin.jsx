import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { clientPin, isPin, setClientPin } from "../libs/client.js";
import { Form, formContext, FormButton, Ruleset } from "../ui/Forms.jsx";
import SettingsPage, { usePageText } from "../settings/SettingsPage.jsx";
import { DangerSection } from "../bricks/DangerSection.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { Section } from "../bricks/Section.jsx";
import { ButtonSection, saveState, useFormReply } from "../bricks/ButtonSection.jsx";
import { CodeRow } from "../bricks/CodeField.jsx";
import { toast } from "../shell/Toasts.jsx";

// /account/pin — LE CODE PIN DE SÉCURITÉ (chantier 100, B3.7), au client de la fédération seulement : quatre chiffres,
// facultatifs, qui gardent Mon compte › Fédération et cette page (screens/access/PinLock.jsx ; chantier 107, Q2). Le
// formulaire du mot de passe (profile/Password.jsx) : le code, sa confirmation, Enregistrer ; puis, s'il y en a un, le
// retirer dans la zone dangereuse.
export default function Pin() {
    const { t } = useTranslation();
    const page = usePageText("pin");
    const [current, setCurrent] = useState(clientPin);
    const [values, setValues] = useState({ pin: "", confirm: "" });
    const reply = useFormReply(values);
    const form = formContext(values, setValues, {
        confirm: (data) => (data.confirm.length === 4 && data.confirm !== data.pin ? Ruleset.isInvalid(t("pin.mismatch")) : null),
    });
    const ready = isPin(values.pin) && values.confirm === values.pin;

    const save = () => {
        if (!setClientPin(values.pin)) {
            reply.failed(t("kernelErrors.device_storage_failed"));

            return;
        }
        reply.success(t(current ? "pin.changed" : "pin.set"));
        setCurrent(values.pin);
        setValues({ pin: "", confirm: "" });
    };

    return (
        <SettingsPage title={page.title}>
            <Form props={{ onSubmit: (event) => {
                event.preventDefault();

                if (ready) {
                    save();
                }
            } }}>
                <Section title={t(current ? "pin.changeTitle" : "pin.setTitle")} help={t(current ? "pin.onHelp" : "pin.offHelp")} sense="modify">
                    <Rows>
                        <CodeRow id="pin-new" name="pin" length={4} secret label={t("pin.new")} help={t("pin.newHelp")} context={form} />
                        <CodeRow id="pin-confirm" name="confirm" length={4} secret label={t("pin.confirm")} help={t("pin.confirmHelp")} context={form} />
                    </Rows>
                </Section>
                <ButtonSection state={saveState(t, { changed: Boolean(values.pin || values.confirm), broken: Boolean(values.pin || values.confirm) && !ready })} reply={reply.view}>
                    <FormButton id="pin-save" label={t("settings.save")} isReplaced={Boolean(values.pin || values.confirm)} disabled={!ready} />
                </ButtonSection>
            </Form>
            {current && (
                <DangerSection id="pin-remove" label={t("pin.remove")} help={t("pin.removeHelp")} question={t("pin.removeConfirm")}
                    onConfirm={() => {
                        if (setClientPin("")) {
                            setCurrent("");
                            toast(t("pin.removed"), "success");
                        } else {
                            toast(t("kernelErrors.device_storage_failed"), "danger");
                        }
                    }} />
            )}
        </SettingsPage>
    );
}
