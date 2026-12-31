// Route : /setup/port — le port du serveur GameFlex de ce PC ; le changer redémarre le serveur.
import React from "react";
import { useTranslation } from "react-i18next";
import { SettingForm, useSetup } from "./Shared.jsx";

export default function Port() {
    const { t } = useTranslation();
    const { save } = useSetup();

    return <SettingForm field="port" kind="number" title={t("setup.port")} help={t("setup.portHelp")} guides={[["remoteAccess"]]}
        apply={(value, refused) => save({ port: Number(value) }, refused)} />;
}
