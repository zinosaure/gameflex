// Route : /admin/usage/settings : CE QUE CE SERVEUR RETIENT DE SES JOUEURS (`#930` ; le porteur, 2026-12-09 : « dans l'admin,
// on pourra choisir quelle information récupérer des joueurs ou pas »), plusieurs à la fois, toutes cochées au départ : les
// parties qu'on lance, celles qu'on rejoint, celles qu'on regarde, et les données reçues. Ce qui est décoché ne s'écrit pas
// (usage.go du service des comptes) ; ce qui l'était déjà reste, et s'efface à part. Au changement (`#845`), comme les
// réglages des Journaux.
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { MultiSelectRow } from "../../bricks/MultiSelectRow.jsx";
import { Note } from "../../bricks/Note.jsx";
import { SaveSection } from "../../bricks/SaveSection.jsx";
import { Section } from "../../bricks/Section.jsx";
import { fetchUsageSettings, saveUsageSettings } from "../../libs/api.js";
import SettingsPage from "../../settings/SettingsPage.jsx";
import { SERVER_USAGE } from "../Usage.jsx";

const KEPT = ["played", "joined", "watched", "received"];

export default function UsageSettings() {
    const { t } = useTranslation();
    const [settings, setSettings] = useState(undefined);

    useEffect(() => {
        let cancelled = false;
        fetchUsageSettings().then((answer) => !cancelled && setSettings(answer.ok ? answer.item : null));

        return () => {
            cancelled = true;
        };
    }, []);

    const known = Boolean(settings);

    return (
        <SettingsPage title={t("usage.settingsTitle")} parent={SERVER_USAGE}>
            {settings === null ? <Section title={t("usage.keptTitle")} help={t("usage.keptHelp")} sense="modify"><Note>{t("settings.loadFailed")}</Note></Section> : (
                <SaveSection id="usage-keep" title={t("usage.keptTitle")} help={t("usage.keptHelp")} saved={settings || {}} disabled={!known} onSave={saveUsageSettings}>
                    {(values, set) => (
                        <MultiSelectRow id="usage-keep" label={t("usage.keptLabel")} disabled={!known} value={KEPT.filter((name) => values[name])}
                            options={KEPT.map((name) => ({ value: name, label: t(`usage.keep.${name}`), help: t(`usage.keep.${name}Help`) }))}
                            onChange={(next) => set(Object.fromEntries(KEPT.map((name) => [name, next.includes(name)])))} />
                    )}
                </SaveSection>
            )}
        </SettingsPage>
    );
}
