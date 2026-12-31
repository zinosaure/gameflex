// Route : /admin/vpn (l'index, `Vpn`) ; ce fichier tient aussi ce que les pages de settings/vpn/ partagent.
// LE VPN INTÉGRÉ (chantier 101 ; le porteur, 2026-12-07 : « chaque serveur GameFlex intègre aussi le serveur VPN (basé
// sur Wireguard). Par contre on garde toujours l'option qu'un utilisateur puisse utiliser son propre VPN ») : le
// serveur WireGuard du service des comptes (vpn.go, `/api/v1/vpn`), sur un serveur comme sur le téléphone, le PC ou
// GameFlex OS. DEUX CHOIX (`#898` ; le porteur, 2026-12-08 : « mettre que 2 options : off ou vpn intégré ») : son
// propre VPN reste possible, VPN intégré éteint — la note d'« Éteint » le dit.
//
//   /admin/vpn                 « Éteint » (le défaut) ou « VPN intégré » (appliqué au changement, `#845`) ; l'état,
//                              le port à ouvrir sur la box (choisi à l'accueil ou dans le `.env` : `#898`),
//                              l'adresse publique ; les appareils, une ligne chacun, qui s'ouvre sur place (`?open=`) ;
//                              « Ajouter un appareil » — grisés hors du VPN intégré ;
//   /admin/vpn/endpoint        l'adresse publique, que tape l'administrateur — GameFlex ne la demande à aucun site ;
//   /admin/vpn/new             un appareil sans GameFlex (l'application WireGuard d'un téléphone, d'un PC) : son nom,
//                              puis son QR et son fichier `.conf`, montrés une seule fois ;
//
// L'ÉTAT EN DIRECT, SANS SONDAGE (useVpn) : lu en ouvrant la page, relu quand le canal de présence dit `vpn` — un geste
// d'un administrateur, ou un appareil qui se sert du tunnel.

import React, { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { BandRow } from "../bricks/BandRow.jsx";
import { DangerRow } from "../bricks/DangerRow.jsx";
import { EmptyRow } from "../bricks/EmptyRow.jsx";
import { InfoRow } from "../bricks/InfoRow.jsx";
import { Loading } from "../bricks/Loading.jsx";
import NavRow from "../bricks/NavRow.jsx";
import { Note } from "../bricks/Note.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { Section } from "../bricks/Section.jsx";
import { SelectRow } from "../bricks/SelectRow.jsx";
import { useAutoSave } from "../bricks/use-auto-save.js";
import { deleteVPNDevice, fetchVPN, onPresenceMessage, saveVPN } from "../libs/api.js";
import { dateTime, formatSize, since } from "../libs/format.js";
import SettingsPage, { useOpenRow, useSettingsNavigation } from "../settings/SettingsPage.jsx";
import { toast } from "../shell/Toasts.jsx";

export const VPN = "/admin/vpn";
export const VPN_GUIDES = [["remoteAccess"]];

// Une connexion de moins de trois minutes : l'appareil est là (WireGuard refait sa poignée de main toutes les deux
// minutes tant qu'il s'en sert).
const RECENT = 3 * 60 * 1000;

// L'ÉTAT DU VPN : `undefined` le temps de la lecture, `null` si elle a échoué, puis ce que rend `/api/v1/vpn` ; relu à
// chaque `vpn` du canal de présence. `replace` : une réponse de l'API qui le porte déjà (un geste de cette page).
export function useVpn() {
    const [view, setView] = useState(undefined);
    const reload = useCallback(() => fetchVPN().then((answer) => setView(answer.ok ? answer.item : null)), []);

    useEffect(() => {
        reload();

        return onPresenceMessage("vpn", reload);
    }, [reload]);

    return { view, reload, replace: setView };
}

// La dernière connexion d'un appareil, et si elle est récente. Un appareil refusé (son compte désactivé, sa connexion
// échue : chantier 101, V3) le dit à la place, en rouge.
function lastSeen(device, t, language) {
    if (device?.refused) {
        return { text: t(`vpn.refused.${device.refused}`), recent: false, refused: true };
    }
    if (!device?.last_handshake) {
        return { text: t("vpn.neverConnected"), recent: false };
    }

    return { text: since(device.last_handshake, language), recent: Date.now() - new Date(device.last_handshake).getTime() < RECENT };
}

// La panne du dernier démarrage, en clair.
const problemText = (problem, t) => t(`vpn.problems.${problem}`, { defaultValue: t("vpn.problems.vpn_failed") });

// Route : /admin/vpn — le VPN intégré.
export default function Vpn() {
    const { t } = useTranslation();
    const { view, replace } = useVpn();

    return (
        <SettingsPage title={t("settings.items.vpn.label")} parent="/admin" guides={VPN_GUIDES}>
            {view === undefined ? <Section><Loading /></Section> : view === null ? <Note>{t("vpn.loadFailed")}</Note> : <VpnView view={view} replace={replace} />}
        </SettingsPage>
    );
}

// Ce que dit chaque mode quand il est retenu.
const MODE_SAVED = { off: "vpn.turnedOff", builtin: "vpn.turnedOn" };

// L'état du serveur : éteint hors du VPN intégré ; EN ATTENTE tant que l'adresse publique manque (le porteur,
// 2026-12-08 : « l'état ne doit pas être en marche si l'adresse n'est pas indiqué ») — le serveur n'écoute pas encore ;
// en marche, ou la panne en clair.
function vpnState(view, t) {
    if (view.mode !== "builtin") {
        return { text: t("vpn.stopped"), tone: "secondary", chip: "slate" };
    }
    if (!view.endpoint) {
        return { text: t("vpn.waiting"), tone: "warning", chip: "amber" };
    }

    if (view.running) {
        return { text: t("vpn.running"), tone: "success", chip: "green" };
    }

    // Sans panne, le mode vient d'être choisi : la réponse du service arrive.
    return view.problem ? { text: problemText(view.problem, t), tone: "danger", chip: "rose" } : { text: t("vpn.starting"), tone: "secondary", chip: "slate" };
}

// CE QUI EST PASSÉ, EN FLÈCHES (le porteur, 2026-12-07 : « Change le texte "vers le serveur" et "vers l'appareil" par
// icône flèche haut et flèche bas ») : ↑ ce que l'appareil a envoyé au serveur, ↓ ce qu'il en a reçu ; le sens se lit
// encore au survol et au lecteur d'écran.
const TRAFFIC = [["bi-arrow-up", "vpn.received", "received"], ["bi-arrow-down", "vpn.sent", "sent"]];

// UN APPAREIL DU VPN, SOUS SA LIGNE (BandRow ; le porteur, 2026-12-29), qui dit déjà son adresse dans le tunnel et sa dernière
// connexion : ce qui est passé, l'accès qui l'a livré (chantier 101, V3 : un serveur fédéré, la connexion d'un compte, ou à la main) ;
// le retirer, et son tunnel se ferme aussitôt.
function DeviceFacts({ device, onRemoved }) {
    const { t, i18n } = useTranslation();
    const access = device.access;

    const remove = async () => {
        const answer = await deleteVPNDevice(device.id);

        toast(answer.ok ? t("vpn.removed", { label: device.label }) : t("settings.actionFailed"), answer.ok ? "success" : "danger");
        if (answer.ok) {
            onRemoved();
        }
    };

    return (
        <>
            <InfoRow label={t("vpn.traffic")} value={TRAFFIC.map(([icon, name, field]) => (
                <span key={field} title={t(name)} aria-label={t(name)}><i className={`bi ${icon}`} aria-hidden="true" /> {formatSize(device[field])}</span>
            ))} />
            <InfoRow label={t("vpn.access")} help={access ? t("vpn.accessHelp") : null}
                value={!access ? t("vpn.manual") : [access.label, access.kind === "account" ? t("vpn.accessAccount", { account: access.account }) : t("vpn.accessServer")]} />
            <InfoRow label={t("vpn.added")} value={dateTime(device.created_at, i18n.language)} />
            <DangerRow id="vpn-remove" label={t("vpn.remove")} help={t("vpn.removeHelp")} question={t("vpn.removeConfirm", { label: device.label })} confirmLabel={t("vpn.removeAction")}
                onConfirm={remove} />
        </>
    );
}

function VpnView({ view, replace }) {
    const { t, i18n } = useTranslation();
    const { open } = useSettingsNavigation();
    const { row, close } = useOpenRow();
    const mode = useAutoSave({
        saved: { mode: view.mode },
        success: (next) => t(MODE_SAVED[next.mode]),
        onSave: async (next) => {
            const answer = await saveVPN({ mode: next.mode });

            if (answer.ok && answer.item) {
                replace(answer.item);
            }

            return answer.ok ? answer : { ok: false, detail: t("settings.saveFailed") };
        },
    });
    const chosen = mode.values.mode;
    // GRISÉ HORS DU VPN INTÉGRÉ (le porteur, 2026-12-08 : « La section Hors de la maison doit être grisé quand mon propre
    // vpn ou off est activé ») : ses réglages restent à l'écran, et ses appareils, pour le jour où il revient.
    const inactive = chosen !== "builtin";
    const state = vpnState({ ...view, mode: chosen }, t);

    return (
        <>
            <Section title={t("vpn.modeTitle")} help={t("vpn.modeHelp")} sense="modify">
                <Rows auto>
                    {/* UN À LA FOIS (chantier 101, V4) : le client VPN de cet appareil allumé, la note dit que le VPN intégré
                        l'éteindra (VpnClient.jsx). */}
                    <SelectRow id="vpn-mode" label={t("vpn.mode")} help={t("vpn.modeRowHelp")} value={chosen} onChange={(next) => mode.set({ mode: next })}
                        note={view.client_on && chosen !== "builtin" ? t("vpn.clientOnNote") : null}
                        options={["off", "builtin"].map((option) => ({ value: option, label: t(`vpn.${option}`), help: t(`vpn.${option}Help`) }))} />
                </Rows>
            </Section>
            <Section title={t("vpn.outsideTitle")} help={t("vpn.outsideHelp")} sense="modify" disabled={inactive}>
                <Rows>
                    <InfoRow label={t("vpn.state")} value={state.text} state={state.tone} />
                    {/* LE PORT SE CHOISIT AVANT LE SERVEUR (`#898` ; le porteur, 2026-12-09 : « la partie vpn passe à config
                        d'accueil […] C'est donc un préréglages avant de lancer le serveur ») : ici en lecture seule, son
                        aide dit où le changer — l'accueil de l'application (téléphone, PC, GameFlex OS), ou le `.env` du
                        serveur. */}
                    <InfoRow label={t("vpn.port")} value={`UDP ${view.port}`} help={t(view.port_at_home ? "vpn.portHelpHome" : "vpn.portHelpServer")} />
                    <NavRow id="vpn-endpoint" label={t("vpn.endpoint")} help={t("vpn.endpointHelp")}
                        value={view.endpoint || t("settings.notConfigured")} state={view.endpoint ? "primary" : "danger"} onOpen={() => open(`${VPN}/endpoint`, "vpn-endpoint")} />
                </Rows>
            </Section>
            <Section title={t("vpn.devicesTitle")} help={t("vpn.devicesHelp")} sense="modify" disabled={inactive}>
                <Rows>
                    {view.devices.length === 0 ? <EmptyRow icon="bi-phone" text={t("vpn.noDevice")} /> : view.devices.map((device) => {
                        const seen = lastSeen(device, t, i18n.language);

                        return (
                            <BandRow key={device.id} id={`vpn-device-${device.id}`} label={device.label} value={[device.address, seen.text]}
                                state={seen.refused ? "danger" : seen.recent ? "success" : "secondary"} {...row(device.id)}>
                                <DeviceFacts device={device} onRemoved={() => {
                                    close();
                                    replace({ ...view, devices: view.devices.filter((entry) => entry.id !== device.id) });
                                }} />
                            </BandRow>
                        );
                    })}
                </Rows>
            </Section>
            <Section title={t("more")} help={t("vpn.moreHelp")} sense="optional" disabled={inactive}>
                <Rows>
                    <NavRow id="vpn-new" label={t("vpn.newDevice")} help={t(view.endpoint ? "vpn.newDeviceHelp" : "vpn.endpointFirst")}
                        disabled={!view.endpoint} onOpen={() => open(`${VPN}/new`, "vpn-new")} />
                </Rows>
            </Section>
        </>
    );
}
