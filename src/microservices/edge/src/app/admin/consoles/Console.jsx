// Route : /admin/consoles/<console> — une console, sous sa liste (Rétro gaming ou Streamex).
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { CountRow } from "../../bricks/CountRow.jsx";
import { Loading } from "../../bricks/Loading.jsx";
import { MultiSelectRow } from "../../bricks/MultiSelectRow.jsx";
import { SaveSection } from "../../bricks/SaveSection.jsx";
import { Section } from "../../bricks/Section.jsx";
import { SwitchRow } from "../../bricks/SwitchRow.jsx";
import { setConsoleSwitch } from "../../libs/api.js";
import { can, useData } from "../../libs/data.jsx";
import { useRemoteAdmin } from "../../libs/remote-admin.js";
import SettingsPage, { familyListOf, NotFound, openPath } from "../../settings/SettingsPage.jsx";
import { loadCores, useEmulated } from "../Consoles.jsx";
import { MAX_PER_CONSOLE, seatsOf, useServerConfig } from "../Settings.jsx";
import { resolutionLabel, STREAM_SCALE } from "../../screens/library/GameSettings.jsx";
import { InstallConsole } from "./InstallConsole.jsx";

// SES RÉGLAGES SUR CE SERVEUR : si elle se lance, combien de joueurs et de parties, quelles résolutions du flux. Ses jeux, ses émulateurs, ses
// BIOS, ses images sont des liens, sous sa ligne dans sa liste (Consoles.jsx, ConsoleLinks ; le porteur, 2026-12-29). Une console récente
// qui n'est pas sur ce serveur dit d'abord comment l'y mettre (`#1053`) : le lancement d'un de ses jeux mène ici.
export default function Console() {
    const { t } = useTranslation();
    const { consoleId } = useParams();
    const { consoles, markConsoleDisabled } = useData();
    const [absent, setAbsent] = useState(false);
    const entry = useEmulated().find((item) => item.id === consoleId);
    const registered = (consoles || []).find((item) => item.id === consoleId);
    // COUPER LA CONSOLE POUR TOUT LE SERVEUR (chantier 66) : personne ne la lance plus, ni d'ici ni par la fédération.
    const switchConsole = async ({ enabled }) => {
        const answer = await setConsoleSwitch(consoleId, enabled);

        if (answer.ok) {
            markConsoleDisabled(consoleId, !enabled);
        }

        return answer;
    };

    useEffect(() => {
        let cancelled = false;
        loadCores(consoleId).then((answer) => !cancelled && setAbsent(answer.absent));

        return () => {
            cancelled = true;
        };
    }, [consoleId]);

    return (
        <SettingsPage title={entry?.name || consoleId} parent={openPath(familyListOf(entry), consoleId)} guides={[["consoles"], ["library", "3-get-the-emulators"]]}>
            {consoles && !entry ? <NotFound /> : !entry ? <Section><Loading /></Section> : (
                <>
                    {absent && <InstallConsole entry={entry} />}
                    {/* « UN INTERRUPTEUR POUR COUPER LA CONSOLE DIRECTEMENT » (le porteur, 2026-11-19, chantier 66) : pour tout le
                        serveur — ses joueurs, administrateur compris, et ceux de la fédération. Son bouton Jouer se grise
                        partout (« Console désactivée »). */}
                    <SaveSection id={`cs-switch-${consoleId}`} title={t("consoles.switchTitle")} help={t("consoles.switchSectionHelp")}
                        saved={{ enabled: !registered?.disabled }} disabled={!registered}
                        onSave={switchConsole} success={({ enabled }) => t(enabled ? "consoles.switchedOn" : "consoles.switchedOff", { name: entry?.name || consoleId })}>
                        {(values, set) => (
                            <SwitchRow id={`cs-switch-${consoleId}-on`} label={t("consoles.switchLabel")} help={t("consoles.switchHelp")}
                                checked={values.enabled} disabled={!registered} onChange={(enabled) => set({ enabled })} />
                        )}
                    </SaveSection>
                    {registered && <SessionsSection console={registered} />}
                </>
            )}
        </SettingsPage>
    );
}

// SES PARTIES, À CÔTÉ DE SA DISPONIBILITÉ (chantier 107 ; le porteur, 2026-12-21 : les glissières de la configuration du
// serveur viennent à la console) : ses manettes par partie — de 1 à 8 pour une console Streamex, de 1 à ses ports pour une
// console rétro, sans ligne pour une console à un seul port — et ses parties en même temps, de 0 (« Sans limite ») à 8,
// le rétro compris. Gardées par la configuration du serveur (admin/Settings.jsx, `useServerConfig`), au changement
// (`#845`) : une valeur égale au défaut ne s'enregistre pas. Une ligne que la réponse ne porte pas n'existe pas (le
// téléphone et le PC n'ont que les manettes). Chez un serveur exploré, rien : elles restent à son administrateur.
// PUIS SES RÉSOLUTIONS DU FLUX (chantier 108), dans leur section. Les deux formulaires partagent UNE lecture de la
// configuration : chacun envoie la configuration entière, et une copie à part écraserait le réglage de l'autre.
function SessionsSection({ console: entry }) {
    const { capabilities } = useData();
    const remote = useRemoteAdmin();
    const allowed = !remote && can(capabilities, "serverConfig");

    return allowed ? <ServerConfigForms entry={entry} /> : null;
}

function ServerConfigForms({ entry }) {
    const config = useServerConfig();

    return config.stored ? (
        <>
            <SessionsForm entry={entry} config={config} />
            <StreamSizesForm entry={entry} config={config} />
        </>
    ) : null;
}

// Une table de la configuration, la valeur de cette console posée (ou retirée : le défaut).
const withValue = (table, id, value) => {
    const { [id]: _dropped, ...others } = table || {};

    return value === null ? others : { ...others, [id]: value };
};

function SessionsForm({ entry, config: { stored, save } }) {
    const { t } = useTranslation();
    const seats = seatsOf(entry);
    const retro = entry.method === "retrogaming";
    const maximum = retro ? seats : MAX_PER_CONSOLE;
    const playersHelp = retro ? "consoles.sessions.playersHelpRetro" : "consoles.sessions.playersHelpRecent";
    const players = "players" in stored && maximum > 1;
    const limits = "consoleLimits" in stored;

    if (!players && !limits) {
        return null;
    }
    const saved = {
        ...(players ? { players: stored.players?.[entry.id] || seats } : {}),
        ...(limits ? { limit: stored.consoleLimits?.[entry.id] || 0 } : {}),
    };
    const onSave = (values) => save({
        ...(players ? { players: withValue(stored.players, entry.id, values.players === seats ? null : values.players) } : {}),
        ...(limits ? { consoleLimits: withValue(stored.consoleLimits, entry.id, values.limit || null) } : {}),
    });

    return (
        <SaveSection id={`cs-sessions-${entry.id}`} title={t("consoles.sessions.title")} help={t("consoles.sessions.help")} saved={saved}
            onSave={onSave} success={t("consoles.sessions.saved", { name: entry.name })}>
            {(values, set) => (
                <>
                    {players && <CountRow id={`cs-players-${entry.id}`} label={t("consoles.sessions.players")} help={t(playersHelp)} min={1} max={maximum} value={values.players}
                        onChange={(count) => set({ players: count })} />}
                    {limits && <CountRow id={`cs-limit-${entry.id}`} label={t("consoles.sessions.limit")} help={t("consoles.sessions.limitHelp")} max={MAX_PER_CONSOLE} value={values.limit}
                        text={values.limit ? null : t("consoles.sessions.noLimit")} onChange={(count) => set({ limit: count })} />}
                </>
            )}
        </SaveSection>
    );
}

// SES RÉSOLUTIONS DU FLUX (chantier 108, `#972` ; le porteur, 2026-12-25 : « On laisse le champ libre. L'admin rajoutera
// lui-même les résolutions qu'il a envie. Parce que peut être sur RPi 4 la Playstation 1 ne joue pas en 720p ou 1080p
// mais peut-être pour la NES jouer en 1440p il n'y a pas de problème ») : les tailles de l'échelle (STREAM_SCALE), plusieurs à la fois,
// « Résolution de la console » pour le rétro seul, au changement (`#845`). Ce qui est coché est ce que l'engrenage d'un jeu de cette
// console propose, ici et chez ses serveurs amis ; par défaut, 540p à 1440p, et la taille de la console au rétro. Une liste égale au
// défaut ne se garde pas (le kernel la retire). La dernière cochée ne se décoche pas : sa raison sous elle.
function StreamSizesForm({ entry, config: { stored, save } }) {
    const { t } = useTranslation();
    const { markStreamSizes } = useData();

    if (!("streamSizes" in stored) || !entry.streamSizes) {
        return null;
    }
    const scale = STREAM_SCALE.filter((size) => size !== "console" || entry.method === "retrogaming");
    const onSave = async ({ sizes }) => {
        const answer = await save({ streamSizes: withValue(stored.streamSizes, entry.id, sizes) });

        if (answer.ok) {
            markStreamSizes(entry.id, sizes);
        }

        return answer;
    };

    return (
        <SaveSection id={`cs-sizes-${entry.id}`} title={t("consoles.streamSizes.title")} help={t("consoles.streamSizes.help")}
            saved={{ sizes: scale.filter((size) => entry.streamSizes.includes(size)) }}
            onSave={onSave} success={t("consoles.streamSizes.saved", { name: entry.name })}>
            {({ sizes }, set) => (
                <MultiSelectRow id={`cs-size-${entry.id}`} label={t("consoles.streamSizes.label")} all={false} value={sizes} onChange={(next) => set({ sizes: next })}
                    options={scale.map((size) => {
                        const last = sizes.length === 1 && sizes[0] === size;

                        return { value: size, label: resolutionLabel(t, size), help: last ? t("consoles.streamSizes.last") : size === "console" ? t("consoles.streamSizes.consoleHelp") : null,
                            disabled: last };
                    })} />
            )}
        </SaveSection>
    );
}
