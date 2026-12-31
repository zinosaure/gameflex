import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { fetchMyPin, setMyPin } from "../libs/api.js";
import { Form, formContext, FormButton, Ruleset } from "../ui/Forms.jsx";
import SettingsPage, { usePageText } from "../settings/SettingsPage.jsx";
import { Loading } from "../bricks/Loading.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { Section } from "../bricks/Section.jsx";
import { ButtonSection, saveState, useFormReply } from "../bricks/ButtonSection.jsx";
import { CodeRow, CodeShown } from "../bricks/CodeField.jsx";
import { Note } from "../bricks/Note.jsx";

// /account/federation-pin — « MON CODE PIN DE FÉDÉRATION » (chantier 107 ; le porteur, 2026-12-23), une ligne de Mon compte
// › Sécurité, avant Mot de passe : quatre chiffres tirés au hasard la première fois, demandés avant CHAQUE partie lancée
// par une connexion qui l'exige (« Fédérer mon compte », puis la page de la connexion) — jamais par console. Le code
// actuel, masqué et révélé d'un geste (CodeShown) ; puis le formulaire pour le changer, celui du code PIN
// de l'appareil (Pin.jsx) : le code, sa confirmation, Enregistrer. Le changer lève l'attente d'une connexion qui a reçu
// cinq codes faux. Le service des comptes ne le montre ni ne le change pour une connexion : le kiosque ne retire pas ce
// qui le garde.
const isPin = (value) => /^\d{4}$/.test(value || "");

export default function FederationPin() {
    const { t } = useTranslation();
    const page = usePageText("federationPin");
    const [current, setCurrent] = useState(undefined);
    const [values, setValues] = useState({ pin: "", confirm: "" });
    const [pending, setPending] = useState(false);
    const reply = useFormReply(values);
    const form = formContext(values, setValues, {
        confirm: (data) => (data.confirm.length === 4 && data.confirm !== data.pin ? Ruleset.isInvalid(t("pin.mismatch")) : null),
    });
    const ready = isPin(values.pin) && values.confirm === values.pin && values.pin !== current;

    useEffect(() => {
        let cancelled = false;
        fetchMyPin().then((answer) => !cancelled && setCurrent(answer.ok ? answer.item?.pin || "" : null));

        return () => {
            cancelled = true;
        };
    }, []);

    const save = async () => {
        reply.clear();
        setPending(true);
        const answer = await setMyPin(values.pin);
        setPending(false);

        if (!answer.ok) {
            reply.failed(answer.detail || t("settings.saveFailed"));

            return;
        }
        reply.success(t("federationPin.changed"));
        setCurrent(answer.item?.pin || values.pin);
        setValues({ pin: "", confirm: "" });
    };

    return (
        <SettingsPage title={page.title}>
            <Section title={t("federationPin.currentTitle")} help={t("federationPin.currentHelp")} sense="info">
                {current === undefined ? <Loading /> : current === null ? <Note>{t("settings.loadFailed")}</Note>
                    : <Rows><CodeShown id="fp-current" label={t("federationPin.current")} value={current} /></Rows>}
            </Section>
            <Form props={{ onSubmit: (event) => {
                event.preventDefault();

                if (ready && !pending) {
                    save();
                }
            } }}>
                <Section title={t("federationPin.changeTitle")} help={t("federationPin.changeHelp")} sense="modify">
                    <Rows>
                        <CodeRow id="fp-new" name="pin" length={4} secret label={t("pin.new")} help={t("pin.newHelp")} context={form} />
                        <CodeRow id="fp-confirm" name="confirm" length={4} secret label={t("pin.confirm")} help={t("pin.confirmHelp")} context={form} />
                    </Rows>
                </Section>
                <ButtonSection state={pending ? t("submit.state.pending")
                    : saveState(t, { changed: Boolean(values.pin || values.confirm), broken: Boolean(values.pin || values.confirm) && !ready })} reply={reply.view}>
                    <FormButton id="fp-save" label={t("settings.save")} isReplaced={Boolean(values.pin || values.confirm)} disabled={!ready} pending={pending} />
                </ButtonSection>
            </Form>
        </SettingsPage>
    );
}
