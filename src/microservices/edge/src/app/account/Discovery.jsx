// Route : /account/discovery — « FÉDÉRER MON COMPTE » (chantier 107 ; le porteur, 2026-12-23), une ligne de Mon compte :
// délivrer une nouvelle connexion vers mon compte, par un code à 6 chiffres que le serveur ou l'appareil tape avec mon nom
// d'utilisateur. Le QR code, le jeton unique (le porteur, 2026-12-17) et l'OTP (2026-12-23) sont partis.
import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { Rows } from "../bricks/Rows.jsx";
import { Section } from "../bricks/Section.jsx";
import { SwitchRow } from "../bricks/SwitchRow.jsx";
import { ButtonSection, useFormReply } from "../bricks/ButtonSection.jsx";
import { useConfirm } from "../bricks/use-confirm.jsx";
import { cancelPairingCode, createPairingCode } from "../libs/api.js";
import { useAuth } from "../libs/data.jsx";
import { PairingReveal, usePairing } from "../screens/access/Pairing.jsx";
import { toast } from "../shell/Toasts.jsx";
import { Form, FormButton } from "../ui/Forms.jsx";
import SettingsPage, { ACCOUNT, useSettingsNavigation } from "../settings/SettingsPage.jsx";
import { administeredFromAfar } from "../globals/accounts.js";
import { TOKEN_GUIDES } from "./GameflexFe.jsx";

// UNE CONNEXION VERS MON COMPTE, PAR UN CODE À 6 CHIFFRES — UNE section, ses deux interrupteurs : « Exiger mon code PIN
// de fédération pour lancer les jeux », allumé par défaut (le porteur, 2026-12-23 : « Le code PIN FE, s'il est exigé,
// alors avant chaque lancement il faut le taper. Pas d'exception ») ; « Ce serveur peut m'administrer », coupé par
// défaut, grisé pour un compte qui n'est pas administrateur (le porteur, 2026-12-25 : « là au moins on saura qui fait
// des modifications sur le serveur et si le joueur n'est pas admin de base alors le switch sera grissé ») ; puis le
// bouton, qui affiche le code après confirmation. Sans durée : la connexion dure jusqu'à sa révocation. Elle prend le nom
// du serveur ou de l'appareil qui tape le code ; ses interrupteurs se changent ensuite sur sa page
// (connections/Connection.jsx).
//
// Le code prend la page (PairingReveal) ; servi, expiré ou annulé, retour à Mon compte.
export default function NewConnection() {
    const { t } = useTranslation();
    const pairing = usePairing();
    const confirm = useConfirm();
    const { back } = useSettingsNavigation();
    const { user } = useAuth();
    const mayAdminister = administeredFromAfar(user?.role_level);
    const [pinRequired, setPinRequired] = useState(true);
    const [remoteAdmin, setRemoteAdmin] = useState(false);
    const reply = useFormReply({ pinRequired, remoteAdmin });
    const [pending, setPending] = useState(false);
    const [code, setCode] = useState(null);
    const done = () => back(ACCOUNT);

    const start = async () => {
        reply.clear();
        setPending(true);
        const answer = await createPairingCode({ kind: "account", pinRequired, remoteAdmin: remoteAdmin && mayAdminister });
        setPending(false);

        if (!answer.ok || !answer.item) {
            reply.failed(answer.detail || t("settings.actionFailed"));

            return;
        }
        setCode(answer.item);
    };

    return (
        <SettingsPage title={t("settings.items.discovery.label")} parent={ACCOUNT} guides={TOKEN_GUIDES}>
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
                        confirm({ title: t("pairing.federateAccountTitle"), message: t("pairing.activateAccount"), confirmLabel: t("pairing.federateAccount"), onConfirm: start });
                    }
                } }}>
                    <Section title={t("myFed.newConnectionTitle")} help={t("myFed.newConnectionHelp")} sense="modify">
                        <Rows>
                            <SwitchRow id="mf-pin-required" label={t("myFed.pinRequired")} help={t("myFed.pinRequiredHelp")} checked={pinRequired}
                                onChange={setPinRequired} />
                            <SwitchRow id="mf-remote-admin" label={t("myFed.remoteAdmin")} help={t("myFed.remoteAdminHelp")} checked={remoteAdmin && mayAdminister}
                                disabled={!mayAdminister} note={mayAdminister ? null : t("myFed.remoteAdminAdminsOnly")} onChange={setRemoteAdmin} />
                        </Rows>
                    </Section>
                    <ButtonSection state={pending ? t("submit.state.pending") : t("submit.pairingMode.ready")} reply={reply.view}>
                        <FormButton id="mf-pair" label={t("pairing.federateAccount")} isReplaced pending={pending} />
                    </ButtonSection>
                </Form>
            )}
        </SettingsPage>
    );
}
