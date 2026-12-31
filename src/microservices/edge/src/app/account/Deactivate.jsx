// Route : /account/deactivate — DÉSACTIVER MON COMPTE (`#853` ; le porteur, 2026-12-21 : « Sécurité > Désactiver le compte
// c'est pour le compte, sécurité > MFA > Désactiver le MFA ») : une ligne de la section Sécurité de Mon compte, sa page à
// elle — autrefois la zone dangereuse de la page Profil.
import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { deactivateMe } from "../libs/api.js";
import { useAuth } from "../libs/data.jsx";
import SettingsPage from "../settings/SettingsPage.jsx";
import { DangerSection } from "../bricks/DangerSection.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { TextRow } from "../bricks/TextRow.jsx";
import { toast } from "../shell/Toasts.jsx";

// LA FENÊTRE QUI DÉSACTIVE MON COMPTE (`#853` ; le porteur, 2026-12-08 : confirmée par la fenêtre de Skeleton, avec le
// mot de passe redemandé) : la question, puis mon mot de passe, gardé dans `holder` jusqu'à « Désactiver ».
function DeactivateConfirm({ holder }) {
    const { t } = useTranslation();
    const [password, setPassword] = useState("");

    useEffect(() => {
        holder.current = "";
    }, [holder]);

    return (
        <>
            <p className="gf-sheet-text">{t("profile.deactivateConfirm")}</p>
            <Rows>
                <TextRow id="pr-deactivate-password" kind="password" label={t("settings.currentPassword")} help={t("profile.deactivatePasswordHelp")} value={password}
                    onChange={(value) => {
                        setPassword(value || "");
                        holder.current = value || "";
                    }} props={{ autoComplete: "current-password", "data-key": "pr-deactivate-password" }} />
            </Rows>
        </>
    );
}

export default function Deactivate() {
    const { t } = useTranslation();
    const { logout } = useAuth();
    const password = useRef("");
    // DÉSACTIVÉ, toutes mes sessions sont tombées, celle-ci comprise : la page revient à la connexion, et la fenêtre le
    // dit. Je le réactive en me reconnectant (Login.jsx). Refusé (le mot de passe, le dernier administrateur actif, le
    // propriétaire du téléphone) : la fenêtre dit pourquoi, et rien ne change.
    const deactivate = async () => {
        const answer = await deactivateMe(password.current);

        if (!answer.ok) {
            toast(answer.detail || t("settings.actionFailed"), "danger");

            return;
        }
        logout();
        toast(t("profile.deactivated"), "success");
    };

    return (
        <SettingsPage title={t("profile.deactivateTitle")} guides={[["remoteAccess", "keep-it-safe"]]}>
            <DangerSection id="pr-deactivate" opens="confirm" label={t("profile.deactivateTitle")} help={t("profile.deactivateRowHelp")}
                body={<DeactivateConfirm holder={password} />} confirmLabel={t("profile.deactivate")} onConfirm={deactivate} />
        </SettingsPage>
    );
}
