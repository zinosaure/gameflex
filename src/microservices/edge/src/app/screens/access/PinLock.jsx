import React, { useContext, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ButtonSection } from "../../bricks/ButtonSection.jsx";
import { CodeField } from "../../bricks/CodeField.jsx";
import { Section } from "../../bricks/Section.jsx";
import { useConfirm } from "../../bricks/use-confirm.jsx";
import { IndexedRoute } from "../../globals/settings-index.js";
import { CLIENT, clientPin, forgetClientAccounts } from "../../libs/client.js";
import SettingsPage from "../../settings/SettingsPage.jsx";
import { FormButton } from "../../ui/Forms.jsx";

// LE CODE PIN DE SÉCURITÉ (chantier 100, B3.7 ; chantier 107, Q2) : au client de la fédération, quatre chiffres
// facultatifs (Mon compte › Code PIN de sécurité) qui GARDENT MON COMPTE › FÉDÉRATION — la liste FE, ses entrées, l'ajout
// d'un compte — et leur propre page, sans quoi on les retirerait pour entrer. PLUS DEMANDÉ À L'OUVERTURE (le porteur,
// 2026-12-23, Q2 → A) : on joue sans lui, chaque connexion ayant son code PIN de fédération. Ouvert, il le reste tant
// qu'on passe d'une de ces pages à l'autre ; quittées, elles se referment.
//
// Les entrées de la table des routes qu'il garde (globals/routes.js, `entry`) ; Settings.jsx pose la porte.
export const GUARDED_ENTRIES = new Set(["gameflexFe", "pairingCode", "pin"]);

let opened = false;

export default function SecurityPinGate({ children }) {
    const [open, setOpen] = useState(() => !CLIENT || !clientPin() || opened);

    useEffect(() => {
        opened = open;

        return () => {
            opened = false;
        };
    }, [open]);

    return open ? children : <PinLock onUnlock={() => setOpen(true)} />;
}

// CE QUI SE FERME PAR UN CODE PIN, dans une page des Réglages : ses quatre cases, dont le dernier chiffre l'ouvre
// (`onDone(code)`) ; dessous, ce que le dernier essai a répondu (`refusal`), puis ce que la page propose d'autre. Cette page, et
// l'administration d'un serveur exploré (admin/Admin.jsx, RemoteAdmin).
export function PinSection({ id, title, help, label, refusal = "", onDone, children = null }) {
    const { t } = useTranslation();
    const [pin, setPin] = useState("");
    const refused = Boolean(refusal) && !pin;

    return (
        <>
            <Section title={title} help={help} sense="modify">
                <CodeField id={id} length={4} secret eager label={label} value={pin} refused={refused} onChange={setPin} onDone={(typed) => {
                    setPin("");
                    onDone(typed);
                }} />
            </Section>
            <ButtonSection state={t("submit.pinUnlock.idle")} reply={refused ? { tone: "failed", text: refusal } : null}>{children}</ButtonSection>
        </>
    );
}

// LA PAGE FERMÉE : son titre et son retour, puis le code ; dessous, « Code oublié », comme « Revenir » au second facteur
// (MfaStep.jsx). Oublié, le code part avec les entrées qu'il gardait (forgetClientAccounts, qui révoque leurs connexions).
function PinLock({ onUnlock }) {
    const { t } = useTranslation();
    const confirm = useConfirm();
    const route = useContext(IndexedRoute);
    const [error, setError] = useState("");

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
        <SettingsPage title={route?.title ? t(route.title) : t("settings.items.pin.label")}>
            <PinSection id="pin-code" title={t("settings.items.pin.label")} help={t("pin.help")} label={t("pin.code")} refusal={error}
                onDone={(typed) => (typed === clientPin() ? onUnlock() : setError(t("pin.refused")))}>
                <FormButton id="pin-forgot" type="button" kind="other" label={t("pin.forgot")} isReplaced onClick={forgot} />
            </PinSection>
        </SettingsPage>
    );
}
