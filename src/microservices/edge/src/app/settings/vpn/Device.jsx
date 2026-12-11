// Route : /settings/vpn/devices/<id> — un appareil du VPN : son adresse dans le tunnel, sa dernière connexion, ce qui
// est passé, l'accès qui l'a livré (chantier 101, V3 : un serveur fédéré, la connexion d'un compte, ou à la main) ; le
// retirer, et son tunnel se ferme aussitôt.
import React from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useParams } from "react-router-dom";
import { DangerSection } from "../../bricks/DangerSection.jsx";
import { InfoRow } from "../../bricks/InfoRow.jsx";
import { Loading } from "../../bricks/Loading.jsx";
import { Note } from "../../bricks/Note.jsx";
import { Pill } from "../../bricks/Pill.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { deleteVPNDevice } from "../../libs/api.js";
import { dateTime, formatSize } from "../../libs/format.js";
import SettingsPage, { NotFound, useSettingsNavigation } from "../SettingsPage.jsx";
import { lastSeen, useVpn, VPN, VPN_GUIDES } from "../Vpn.jsx";
import { toast } from "../../shell/Shell.jsx";

// CE QUI EST PASSÉ, EN FLÈCHES (le porteur, 2026-12-07 : « Change le texte "vers le serveur" et "vers l'appareil" par
// icône flèche haut et flèche bas ») : ↑ ce que l'appareil a envoyé au serveur, ↓ ce qu'il en a reçu ; le sens se lit
// encore au survol et au lecteur d'écran. Les mêmes couleurs que les valeurs d'une ligne (Pill : primary, puis secondary).
function Traffic({ device }) {
    const { t } = useTranslation();

    return (
        <span className="gf-row-pills">
            {[["bi-arrow-up", "vpn.received", device.received], ["bi-arrow-down", "vpn.sent", device.sent]].map(([icon, key, size], index) => (
                <Pill key={key} index={index}>
                    <span title={t(key)} aria-label={t(key)}><i className={`bi ${icon}`} aria-hidden="true" /> {formatSize(size)}</span>
                </Pill>
            ))}
        </span>
    );
}

function DeviceView({ device }) {
    const { t, i18n } = useTranslation();
    const { back } = useSettingsNavigation();
    const seen = lastSeen(device, t, i18n.language);

    return (
        <SettingsPage title={device.label} parent={VPN} guides={VPN_GUIDES}>
            <Section title={t("details")} help={t("vpn.deviceHelp")} sense="info">
                <Rows>
                    <InfoRow icon="bi-shield-lock" tone={seen.refused ? "rose" : seen.recent ? "green" : "slate"} label={t(seen.refused ? "vpn.refusedTitle" : "vpn.lastSeen")} value={seen.text}
                        pill={seen.refused ? "danger" : seen.recent ? "success" : "secondary"} />
                    <InfoRow icon="bi-diagram-3" label={t("vpn.address")} value={device.address} />
                    <InfoRow icon="bi-arrow-down-up" label={t("vpn.traffic")} value={<Traffic device={device} />} />
                    <InfoRow icon="bi-key" label={t("vpn.access")} help={device.access ? t("vpn.accessHelp") : null} value={!device.access ? t("vpn.manual")
                        : [device.access.label, device.access.kind === "account" ? t("vpn.accessAccount", { account: device.access.account }) : t("vpn.accessServer")]} />
                    <InfoRow icon="bi-calendar" label={t("vpn.added")} value={dateTime(device.created_at, i18n.language)} />
                </Rows>
            </Section>
            <DangerSection id="vpn-remove" label={t("vpn.remove")} help={t("vpn.removeHelp")} question={t("vpn.removeConfirm", { label: device.label })}
                confirmLabel={t("vpn.removeAction")} onConfirm={async () => {
                    const answer = await deleteVPNDevice(device.id);

                    if (answer.ok) {
                        toast(t("vpn.removed", { label: device.label }), "success");
                        back(VPN);
                    } else {
                        toast(t("settings.actionFailed"), "danger");
                    }
                }} />
        </SettingsPage>
    );
}

export default function VpnDevice() {
    const { t } = useTranslation();
    const { deviceId } = useParams();
    const location = useLocation();
    const { view } = useVpn();
    const passed = String(location.state?.device?.id) === deviceId ? location.state.device : null;
    const device = view?.devices ? view.devices.find((entry) => String(entry.id) === deviceId) : passed;

    if (device) {
        return <DeviceView device={device} />;
    }

    return (
        <SettingsPage title={t("settings.items.vpn.label")} parent={VPN} guides={VPN_GUIDES}>
            {view === undefined ? <Loading /> : view === null ? <Note>{t("vpn.loadFailed")}</Note> : <NotFound />}
        </SettingsPage>
    );
}
