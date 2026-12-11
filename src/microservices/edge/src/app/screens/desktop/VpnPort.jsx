// Route : /desktop/vpn-port — le port du VPN intégré de ce PC ; le changer redémarre le serveur (`#898` ; le porteur,
// 2026-12-09 : « la partie vpn passe à config d'accueil […] C'est donc un préréglages avant de lancer le serveur »). Le
// même réglage que le port de la page (Port.jsx) ; Réglages › VPN le montre, et dit qu'il se change ici.
import React from "react";
import { useTranslation } from "react-i18next";
import { SettingForm, useDesktopState } from "./Shared.jsx";

export default function VpnPort() {
    const { t } = useTranslation();
    const { save } = useDesktopState();

    return <SettingForm field="vpnPort" kind="number" title={t("desktop.vpnPort")} help={t("desktop.vpnPortHelp")} guides={[["remoteAccess"]]}
        apply={(value, refused) => save({ vpnPort: Number(value) }, refused)} />;
}
