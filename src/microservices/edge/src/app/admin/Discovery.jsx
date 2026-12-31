// Route : /admin/discovery — passer en mode découverte (chantiers 106 et 107) : le code que l'autre
// serveur tape pour se jumeler au nôtre, ou qu'un appareil tape pour avoir son accès.
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { ButtonSection, useFormReply } from "../bricks/ButtonSection.jsx";
import { useConfirm } from "../bricks/use-confirm.jsx";
import { cancelPairingCode, createPairingCode } from "../libs/api.js";
import { PairingReveal, usePairing } from "../screens/access/Pairing.jsx";
import { toast } from "../shell/Toasts.jsx";
import { Form, FormButton } from "../ui/Forms.jsx";
import SettingsPage, { useSettingsNavigation } from "../settings/SettingsPage.jsx";
import { FEDERATION_GUIDES } from "../account/GameflexFe.jsx";
import { LIST, RemoteRightsSection, scopesFor } from "./Federation.jsx";

const NO_RIGHTS = { providers: false, relayAllowed: false };
const rightsOf = (values) => ({ scopes: scopesFor(values), relayAllowed: values.relayAllowed });

// LE MODE APPAIRAGE, SEUL (chantier 107 : le jumelage ne se fait que par code, ni QR code ni jeton ; chantier 106 : « Sur
// un serveur qui délivre le pairing mode, affiche un bouton dans FormButton pour activer le mode avec confirmation et
// quand c'est confirmé, il affiche le code à 6 chiffres avec le délai. Et en dessous […] le rappel du lien du
// serveur »). Au-dessus du bouton, ce que l'autre utilisera chez nous (sa réponse du 2026-12-10, issue #141 : « Oui
// c'est ça. ») : le jumelage prend le nom du serveur qui tape le code, modifiable ensuite sur sa page, où ces réglages
// se changent aussi. Le code ouvre lui-même le mode découverte du serveur, cinq minutes ou jusqu'à ce qu'il serve.
//
// Le code prend la page (PairingReveal) ; servi, expiré ou annulé, retour aux Réglages avancés, d'où il s'ouvre.
export default function NewToken() {
    const { t } = useTranslation();
    const pairing = usePairing();
    const confirm = useConfirm();
    const { back } = useSettingsNavigation();
    const [values, setValues] = useState(NO_RIGHTS);
    const reply = useFormReply(values);
    const [pending, setPending] = useState(false);
    const [code, setCode] = useState(null);
    const set = (patch) => setValues((previous) => ({ ...previous, ...patch }));
    const done = () => back(LIST);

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
        <SettingsPage title={t("settings.items.fedDiscovery.label")} parent={LIST} guides={FEDERATION_GUIDES}>
            {code ? (
                <PairingReveal created={code} pairing={pairing} onCancel={() => cancelPairingCode(code.id)} onDone={(text, tone) => {
                    toast(text, tone);
                    setCode(null);
                    done();
                }} />
            ) : (
                <Form props={{ onSubmit: (event) => {
                    event.preventDefault();

                    if (!pending) {
                        confirm({ title: t("pairing.federateContentTitle"), message: t("pairing.activateServer"), confirmLabel: t("pairing.federateContent"), onConfirm: start });
                    }
                } }}>
                    <RemoteRightsSection values={values} set={set} />
                    <ButtonSection state={pending ? t("submit.state.pending") : t("submit.pairingMode.ready")} reply={reply.view}>
                        <FormButton id="fd-pair" label={t("pairing.federateContent")} isReplaced pending={pending} />
                    </ButtonSection>
                </Form>
            )}
        </SettingsPage>
    );
}
