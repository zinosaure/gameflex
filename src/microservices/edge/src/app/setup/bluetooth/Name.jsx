// Route : /setup/bluetooth/:address/name — LE NOM D'UNE MANETTE APPAIRÉE (le porteur, 2026-12-10 : « peut on changer le
// nom des appareils bluetooth connecté ? Car par exemple j'ai deux manettes "Pro controller" et j'aimerais les
// différencier ») : le nom que cette machine lui donne (l'alias de BlueZ, cmd/desktop/system.go) ; la manette n'en sait
// rien. Vide, elle reprend le sien. Le formulaire d'un réglage (Shared.jsx, SettingForm) ; enregistré, on revient à sa ligne.
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { Loading } from "../../bricks/Loading.jsx";
import { Section } from "../../bricks/Section.jsx";
import { openPath } from "../../settings/SettingsPage.jsx";
import { call } from "../host.js";
import { SetupPage, SettingForm } from "../Shared.jsx";

export default function Name() {
    const { t } = useTranslation();
    const address = decodeURIComponent(useParams().address || "");
    const parent = openPath("/bluetooth", address);
    const [name, setName] = useState(null);

    // Lu une fois : la liste des appareils, sans ouvrir la recherche (elle ne tourne que flux ouvert, useSystemEvents).
    useEffect(() => {
        (async () => {
            const answer = await call("/system/bluetooth");
            setName((answer.devices || []).find((device) => device.address === address)?.name || "");
        })();
    }, [address]);

    if (name === null) {
        return <SetupPage title={t("setup.btName")} parent={parent}><Section><Loading /></Section></SetupPage>;
    }

    return <SettingForm field="name" title={t("setup.btName")} help={t("setup.btNameHelp")} value={name} parent={parent} guides={[["controllers"]]}
        apply={async (value, refused) => {
            const answer = await call("/system/bluetooth/rename", "POST", { address, name: value });

            if (!answer.ok) {
                refused(t(answer.code === "bluetooth_name_invalid" ? "setup.btNameInvalid" : "settings.actionFailed"));
            }

            return answer.ok;
        }} />;
}
