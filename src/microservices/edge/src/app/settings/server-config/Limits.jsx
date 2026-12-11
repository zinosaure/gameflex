// Route : /settings/server-config/limits — les parties en même temps, une glissière par console Streamex, enregistrées
// au changement (`#845`). 0 : « Sans limite », dit dans le libellé (la valeur de la glissière ne montre qu'un nombre) ;
// une console sans limite n'a pas de réglage.
import React from "react";
import { useTranslation } from "react-i18next";
import { useData } from "../../libs/data.jsx";
import { RangeRow } from "../../bricks/RangeRow.jsx";
import { SaveSection } from "../../bricks/SaveSection.jsx";
import { MAX_PER_CONSOLE, ServerConfigPage, streamexOf, within } from "../ServerConfig.jsx";

export default function ServerLimits() {
    const { t } = useTranslation();
    const { consoles } = useData();
    const streamex = streamexOf(consoles);

    return (
        <ServerConfigPage title={t("settings.serverConfig.consoleLimits")}>
            {(stored, save) => (
                <SaveSection id="server-config-limits" title={t("settings.serverConfig.consoleLimits")} help={t("settings.serverConfig.consoleLimitsHelp")}
                    saved={Object.fromEntries(streamex.map((console) => [console.id, stored.consoleLimits?.[console.id] || 0]))}
                    success={t("settings.serverConfig.saved")}
                    onSave={(values) => save({ consoleLimits: Object.fromEntries(streamex.filter((console) => values[console.id] > 0)
                        .map((console) => [console.id, values[console.id]])) })}>
                    {(values, set) => streamex.map((console) => (
                        <RangeRow key={console.id} id={`limit-${console.id}`} min={0} max={MAX_PER_CONSOLE} value={values[console.id] || 0}
                            label={values[console.id] ? console.name : `${console.name} — ${t("settings.serverConfig.noLimit")}`}
                            onChange={(raw) => set({ [console.id]: within(raw, 0, MAX_PER_CONSOLE) })} />
                    ))}
                </SaveSection>
            )}
        </ServerConfigPage>
    );
}
