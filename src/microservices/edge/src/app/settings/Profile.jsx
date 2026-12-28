// Route : /settings/profile — mon compte, d'après la mise en forme du porteur (branche ui/porteur-2026-11-24) : mes
// informations, mes jeux, ce qui protège mon compte. Chaque ligne ouvre sa page sous /settings/profile/ (PROFILE), que
// Retour et le fil d'Ariane ramènent ici.
import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { deactivateMe } from "../libs/api.js";
import { can, useAuth, useData } from "../libs/data.jsx";
import SettingsPage, { PROFILE, useSettingsNavigation } from "./SettingsPage.jsx";
import { atUsername } from "../globals/accounts.js";
import { AccountName } from "../bricks/AccountName.jsx";
import { DangerSection } from "../bricks/DangerSection.jsx";
import { GuideSection } from "../bricks/GuideSection.jsx";
import NavRow from "../bricks/NavRow.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { Section } from "../bricks/Section.jsx";
import { TextRow } from "../bricks/TextRow.jsx";
import { toast } from "../shell/Shell.jsx";

// Les lignes de « Jeux » et de « Sessions et sécurité » : leur page, leur entrée (settings.items), leur icône.
const GAMES = [["saves", "mySaves", "bi-shield-check"], ["favorites", "myFavorites", "bi-star"]];
const SECURITY = [["federation", "myFederation", "bi-arrow-left-right"], ["password", "password", "bi-lock"], ["mfa", "mfa", "bi-shield-lock"]];

// LA FENÊTRE QUI DÉSACTIVE MON COMPTE (`#853` ; le porteur, 2026-12-08 : confirmée par la fenêtre de Skeleton, avec le
// mot de passe redemandé) : la question, puis mon mot de passe, gardé dans `holder` jusqu'à « Désactiver ».
function DeactivateConfirm({ holder }) {
    const { t } = useTranslation();
    const [password, setPassword] = useState("");

    useEffect(() => {
        holder.current = "";
    }, [holder]);

    return (
        <div className="text-start">
            <p className="small text-body-secondary">{t("profile.deactivateConfirm")}</p>
            <Rows>
                <TextRow id="pr-deactivate-password" kind="password" label={t("settings.currentPassword")} help={t("profile.deactivatePasswordHelp")} value={password}
                    onChange={(value) => {
                        setPassword(value || "");
                        holder.current = value || "";
                    }} props={{ autoComplete: "current-password", "data-key": "pr-deactivate-password" }} />
            </Rows>
        </div>
    );
}

export default function Profile() {
    const { t } = useTranslation();
    const { open } = useSettingsNavigation();
    const { user, isAdmin, logout } = useAuth();
    const { capabilities } = useData();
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
    const rows = (lines) => lines.map(([path, key, icon]) => (
        <NavRow key={path} id={`pr-${path}`} icon={icon} label={t(`settings.items.${key}.label`)} help={t(`settings.items.${key}.help`)}
            onOpen={() => open(`${PROFILE}/${path}`, `pr-${path}`)} />
    ));

    // « Informations personnelles » : mon nom, l'insigne de l'administration à côté (AccountName, comme la liste des
    // membres), mon identifiant dessous.
    return (
        <SettingsPage title={t("settings.items.profile.label")}>
            <Section title={t("profile.personal")} help={t("profile.personalHelp")} sense="info">
                <Rows>
                    <NavRow id="pr-account" icon="bi-person" label={<AccountName name={user?.display_name || user?.username || ""} admin={isAdmin} />}
                        help={atUsername(user?.username || "")} onOpen={() => open(`${PROFILE}/account`, "pr-account")} />
                </Rows>
            </Section>
            <Section title={t("profile.games")} help={t("profile.gamesHelp")} sense="play">
                <Rows>{rows(GAMES)}</Rows>
            </Section>
            <Section title={t("profile.security")} help={t("profile.securityHelp")} sense="modify">
                <Rows>{rows(SECURITY)}</Rows>
            </Section>
            {can(capabilities, "deactivateSelf") && (
                <DangerSection id="pr-deactivate" icon="bi-person-x" label={t("profile.deactivateTitle")} help={t("profile.deactivateRowHelp")}
                    body={<DeactivateConfirm holder={password} />} confirmLabel={t("profile.deactivate")} onConfirm={deactivate} />
            )}
            <GuideSection guides={[["library", "browse-the-catalog-and-keep-favorites"], ["remoteAccess", "keep-it-safe"]]} />
        </SettingsPage>
    );
}
