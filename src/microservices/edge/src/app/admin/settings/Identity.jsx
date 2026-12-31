// Route : /admin/settings/identity — le nom du serveur et le GPU des parties : deux champs, leur bouton (`#850` :
// le seul formulaire à bouton de la configuration). Une valeur fausse se dit sous son champ, et le kernel la refuse aussi
// (sa réponse, sous le bouton : `#917`). Le téléphone et le PC n'ont que le nom (chantier 106) : le champ du GPU n'est là
// que si la configuration en porte un. LE GPU SE CHOISIT PAR SON NOM (`#1026`), parmi les cartes de la machine (`gpus`) ;
// une carte enregistrée qui n'y est plus reste proposée, sous son adresse.
import React from "react";
import { useTranslation } from "react-i18next";
import { Ruleset } from "../../ui/Forms.jsx";
import { SaveSection } from "../../bricks/SaveSection.jsx";
import { SelectRow } from "../../bricks/SelectRow.jsx";
import { TextRow } from "../../bricks/TextRow.jsx";
import { ServerConfigPage, defaultNameOf, gpuName } from "../Settings.jsx";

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
    // La règle du champ est celle du kernel (config.Live, Normalized).
    const rules = { serverName: (data) => (data.serverName.trim().length > 40 ? Ruleset.isInvalid(t("settings.serverConfig.invalid.serverName")) : null) };
    const cards = (stored.gpus || []).map((card) => card.address);
    const choices = [...cards, ...(stored.gpu && !cards.includes(stored.gpu) ? [stored.gpu] : [])];

    return (
        <SaveSection id="server-config-identity" title={t("settings.serverConfig.identity")} help={t("settings.serverConfig.identityHelp")}
            saved={{ serverName: stored.serverName || "", ...(withGpu && { gpu: stored.gpu || "" }) }} rules={rules} success={t("settings.serverConfig.saved")}
            onSave={(values) => save({ serverName: values.serverName.trim(), ...(withGpu && { gpu: values.gpu }) })}>
            {(values, set, form) => (
                <>
                    <TextRow id="serverName" context={form} label={t("settings.serverConfig.serverName")} help={t("settings.serverConfig.serverNameHelp")}
                        props={{ maxLength: 40, placeholder: defaultNameOf(stored) }} />
                    {withGpu && (
                        <SelectRow id="gpu" label={t("settings.serverConfig.gpu")} help={t("settings.serverConfig.gpuHelp")} value={values.gpu} onChange={(gpu) => set({ gpu })}
                            options={[{ value: "", label: t("settings.serverConfig.firstGpu") }, ...choices.map((address) => ({ value: address, label: gpuName(stored, address) }))]} />
                    )}
                </>
            )}
        </SaveSection>
    );
}
