// Route : /settings/server-config/players — les manettes d'une partie, une glissière par console, enregistrées au
// changement (`#845`) :
//   « Consoles récentes »  les consoles Streamex, de 1 à 8 ;
//   « Consoles rétro »     (`#968` ; le porteur, 2026-12-10 : « B ») de 1 aux ports de la console, ses ports par défaut —
//                          nombreuses, elles se cherchent (le listing de SaveSection). Une console à un seul port n'a rien à
//                          régler.
// Une section n'envoie que sa part : les réglages de l'autre partent tels qu'ils sont enregistrés. Une valeur égale au
// défaut ne s'enregistre pas.
import React from "react";
import { useTranslation } from "react-i18next";
import { useData } from "../../libs/data.jsx";
import { RangeRow } from "../../bricks/RangeRow.jsx";
import { SaveSection } from "../../bricks/SaveSection.jsx";
import { MAX_PER_CONSOLE, retroOf, seatsOf, ServerConfigPage, streamexOf, within } from "../ServerConfig.jsx";

// Les manettes enregistrées, celles d'un groupe de consoles remplacées par `values`.
const playersWith = (players, group, values) => {
    const ids = new Set(group.map((console) => console.id));
    const others = Object.entries(players || {}).filter(([id]) => !ids.has(id));
    const set = group.filter((console) => values[console.id] !== seatsOf(console)).map((console) => [console.id, values[console.id]]);

    return Object.fromEntries([...others, ...set]);
};

const savedOf = (stored, group) => Object.fromEntries(group.map((console) => [console.id, stored.players?.[console.id] || seatsOf(console)]));

export default function ServerPlayers() {
    const { t } = useTranslation();
    const { consoles } = useData();
    const streamex = streamexOf(consoles);
    const retro = retroOf(consoles);
    const slider = (console, max, values, set) => (
        <RangeRow key={console.id} id={`players-${console.id}`} label={console.name} min={1} max={max}
            value={values[console.id] || seatsOf(console)} onChange={(raw) => set({ [console.id]: within(raw, 1, max) })} />
    );

    return (
        <ServerConfigPage title={t("settings.serverConfig.players")}>
            {(stored, save) => (
                <>
                    {streamex.length > 0 && (
                        <SaveSection id="server-config-players" title={t("settings.serverConfig.playersRecent")} help={t("settings.serverConfig.playersRecentHelp")}
                            saved={savedOf(stored, streamex)} success={t("settings.serverConfig.saved")}
                            onSave={(values) => save({ players: playersWith(stored.players, streamex, values) })}>
                            {(values, set) => streamex.map((console) => slider(console, MAX_PER_CONSOLE, values, set))}
                        </SaveSection>
                    )}
                    {retro.length > 0 && (
                        <SaveSection id="server-config-players-retro" title={t("settings.serverConfig.playersRetro")} help={t("settings.serverConfig.playersRetroHelp")}
                            saved={savedOf(stored, retro)} success={t("settings.serverConfig.saved")}
                            onSave={(values) => save({ players: playersWith(stored.players, retro, values) })}
                            list={{
                                items: retro, textOf: (console) => `${console.name} ${console.id}`, placeholder: t("consoles.search"),
                                render: (console, values, set) => slider(console, seatsOf(console), values, set),
                            }} />
                    )}
                </>
            )}
        </ServerConfigPage>
    );
}
