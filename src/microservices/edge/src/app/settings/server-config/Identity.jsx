// Route : /settings/server-config/identity — le nom du serveur et le GPU des parties : deux champs, leur bouton (`#850` :
// le seul formulaire à bouton de la configuration). Une valeur fausse se dit sous son champ, et le kernel la refuse aussi
// (sa réponse, sous le bouton : `#917`). Le téléphone et le PC n'ont que le nom (chantier 106) : le champ du GPU n'est là
// que si la configuration en porte un.
import React from "react";
import { useTranslation } from "react-i18next";
import { Ruleset } from "../../ui/Forms.jsx";
import { SaveSection } from "../../bricks/SaveSection.jsx";
import { TextRow } from "../../bricks/TextRow.jsx";
import { ServerConfigPage, defaultNameOf } from "../ServerConfig.jsx";

// Les règles des champs sont celles du kernel (config.Live, Normalized).
const PCI_ADDRESS = /^[0-9a-fA-F]{4}:[0-9a-fA-F]{2}:[0-9a-fA-F]{2}\.[0-7]$/;

export default function ServerIdentity() {
    const { t } = useTranslation();

    return (
        <ServerConfigPage title={t("settings.serverConfig.identity")}>
            {(stored, save) => <IdentityForm stored={stored} save={save} />}
        </ServerConfigPage>
    );
}

function IdentityForm({ stored, save }) {
    const { t } = useTranslation();
    const withGpu = "gpu" in stored;
    const invalid = (key) => Ruleset.isInvalid(t(`settings.serverConfig.invalid.${key}`));
    const rules = {
        serverName: (data) => (data.serverName.trim().length > 40 ? invalid("serverName") : null),
        ...(withGpu && {
            gpu: (data) => {
                const raw = data.gpu.trim();

                return raw === "" || PCI_ADDRESS.test(raw) ? null : invalid("gpu");
            },
        }),
    };

    return (
        <SaveSection id="server-config-identity" title={t("settings.serverConfig.identity")} help={t("settings.serverConfig.identityHelp")}
            saved={{ serverName: stored.serverName || "", ...(withGpu && { gpu: stored.gpu || "" }) }} rules={rules} success={t("settings.serverConfig.saved")}
            onSave={(values) => save({ serverName: values.serverName.trim(), ...(withGpu && { gpu: values.gpu.trim() }) })}>
            {(values, set, form) => (
                <>
                    <TextRow id="serverName" context={form} label={t("settings.serverConfig.serverName")} help={t("settings.serverConfig.serverNameHelp")}
                        props={{ maxLength: 40, placeholder: defaultNameOf(stored) }} />
                    {withGpu && (
                        <TextRow id="gpu" context={form} label={t("settings.serverConfig.gpu")} help={t("settings.serverConfig.gpuHelp")}
                            props={{ placeholder: "0000:c4:00.0" }} />
                    )}
                </>
            )}
        </SaveSection>
    );
}
