// Route : /settings/server-config (l'index, `ServerConfig`) ; ce fichier tient aussi ce que les pages de
// settings/server-config/ partagent.
// LA CONFIGURATION DU SERVEUR (chantier 81 ; le porteur, 2026-11-25 : « On peut mettre les varenv dans une section
// "Serveur config" dans le settings pour les administrateurs ? ») : ce qui peut changer sans relancer le serveur a quitté
// le compose et se règle ici, gardé par le kernel (api/server_config.go). Le miroir est supprimé (le porteur, 2026-11-25 :
// « on n'utilise plus de mirror »).
//
// LE TÉLÉPHONE ET LE PC AUSSI (chantier 106, `#954` ; le porteur, 2026-12-10 : « dans settings il manque la page Serveur
// config. Pareil pour MB et DK ») : leur kernel n'y sert que le nom et les manettes (server_config.go du kernel mobile,
// `#968`) ; ni compose, ni GPU, ni parties en même temps. La page ne montre que ce que la réponse porte : une clé absente,
// sa section ou sa ligne n'existe pas.
//
// DÉTAILS D'ABORD, PUIS UNE PAGE PAR FORMULAIRE (`#899` ; le porteur, 2026-12-08 : « mettre la section détails en
// premier ; ensuite lien vers les formulaires (faut respecter la règle pas plus d'un formulaire par page) ») :
//   /settings/server-config            « Détails », ce que le compose fixe, en lecture seule et sans secret ; puis
//                                      « Réglages », une ligne par page, ce qui est réglé en valeur ;
//   /settings/server-config/identity   le nom du serveur et le GPU des parties : deux champs, leur bouton ;
//   /settings/server-config/players    les manettes d'une partie, une glissière par console, au changement ;
//   /settings/server-config/limits     les parties en même temps, de même.
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { fetchServerConfig, saveServerConfig } from "../libs/api.js";
import { useData } from "../libs/data.jsx";
import SettingsPage, { useSettingsNavigation } from "./SettingsPage.jsx";
import { InfoRow } from "../bricks/InfoRow.jsx";
import { Loading } from "../bricks/Loading.jsx";
import NavRow from "../bricks/NavRow.jsx";
import { Note } from "../bricks/Note.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { Section } from "../bricks/Section.jsx";

export const SERVER_CONFIG = "/settings/server-config";
const SERVER_CONFIG_GUIDES = [["install"], ["update"]];

// PAR CONSOLE STREAMEX, UNE GLISSIÈRE (le porteur, 2026-11-25 : « Le champ "Controllers per game" c'est aussi par console.
// Les rétro sont toujours 2 » ; `#851`, 2026-12-07 : « mettre les selectbox (des nombres) en SkeletonRange ») : ses
// manettes, de 1 à 8 — par défaut, les places que le registre lui donne —, et ses parties en même temps, de 0 (« Sans
// limite », dit dans le libellé : la valeur de la glissière ne montre qu'un nombre) à 8 (MaxPlayers, MaxConsoleLimit du
// kernel). Une valeur tapée dans le champ de la glissière est ramenée entre ses bornes.
// UNE CONSOLE RÉTRO AUSSI (`#968` ; le porteur, 2026-12-10 : « B ») : de 1 à ses ports manette, ses ports par défaut —
// celles qui en ont plus d'un. Ses parties en même temps ne se règlent pas.
export const MAX_PER_CONSOLE = 8;
export const within = (raw, min, max) => Math.min(max, Math.max(min, Math.round(Number(raw)) || min));
export const streamexOf = (consoles) => (consoles || []).filter((console) => console.method === "streamex");
export const retroOf = (consoles) => (consoles || []).filter((console) => console.method === "retrogaming" && console.maxPlayers > 1);
// Les places d'une console : son réglage, sinon celles du registre.
export const seatsOf = (console) => console.maxPlayers || 4;

// Ce qui est enregistré, tel que le kernel le reçoit : une page n'en change que sa part, le reste part tel qu'il est. Les
// seules clés que ce kernel règle : le téléphone et le PC refusent les autres.
const LIVE = { serverName: "", gpu: "", players: {}, consoleLimits: {} };
const payloadOf = (stored) => Object.fromEntries(Object.entries(LIVE).filter(([key]) => key in stored).map(([key, empty]) => [key, stored[key] || empty]));

// Ce que fixe le compose, dans l'ordre de « Détails » ; aucun sur le téléphone et le PC.
const COMPOSE_FACTS = ["publicHost", "edgePort", "storageDir", "internalDisks", "stack", "staging"];

// Le nom quand aucun n'est réglé : l'adresse publique du serveur, le nom de l'appareil ailleurs.
export const defaultNameOf = (stored) => stored.fixed?.publicHost || stored.fixed?.deviceName || "";

// LA CONFIGURATION, LUE EN OUVRANT LA PAGE : `undefined` le temps de la lecture, `null` si elle a échoué. `save(patch)`
// envoie la configuration enregistrée avec ce changement, et garde la réponse du kernel.
function useServerConfig() {
    const [stored, setStored] = useState(undefined);

    useEffect(() => {
        let cancelled = false;
        fetchServerConfig().then((answer) => !cancelled && setStored(answer.ok ? answer.data : null));

        return () => {
            cancelled = true;
        };
    }, []);

    const save = async (patch) => {
        const answer = await saveServerConfig({ ...payloadOf(stored), ...patch });

        if (answer.ok) {
            setStored(answer.data);
        }

        return answer;
    };

    return { stored, save };
}

// UNE PAGE DE LA CONFIGURATION : son titre, son guide, et ce qu'elle montre une fois la configuration lue
// (`children(stored, save)`).
export function ServerConfigPage({ title, parent = SERVER_CONFIG, children }) {
    const { t } = useTranslation();
    const { stored, save } = useServerConfig();

    return (
        <SettingsPage title={title} parent={parent} guides={SERVER_CONFIG_GUIDES}>
            {stored === undefined ? <Section><Loading /></Section> : stored === null ? <Note>{t("settings.loadFailed")}</Note> : children(stored, save)}
        </SettingsPage>
    );
}

// Route : /settings/server-config — « Détails », puis une ligne par page de réglages. Une valeur réglée se lit sous son
// libellé : le nom et le GPU, ou ce qui n'est pas le défaut, console par console — au-delà de deux consoles, leur nombre
// (dix consoles réglées tiendraient quatre lignes, une valeur coupée entre deux : elles sont sur la page de la ligne).
export default function ServerConfig() {
    const { t } = useTranslation();
    const { consoles } = useData();
    const { open } = useSettingsNavigation();
    const namesOf = (group) => Object.fromEntries(group.map((console) => [console.id, console.name]));
    const streamexNames = namesOf(streamexOf(consoles));
    const playerNames = { ...streamexNames, ...namesOf(retroOf(consoles)) };
    const perConsole = (values, names, counted, none) => {
        const set = Object.entries(values || {}).filter(([id]) => names[id]);

        return !set.length ? t(`settings.serverConfig.${none}`) : set.length > 2 ? t(`settings.serverConfig.${counted}`, { count: set.length })
            : set.map(([id, count]) => t("settings.serverConfig.perConsole", { name: names[id], count }));
    };
    const row = (path, icon, key, value) => (
        <NavRow id={`sc-${path}`} icon={icon} label={t(`settings.serverConfig.${key}`)} help={t(`settings.serverConfig.${key}Help`)} value={value}
            onOpen={() => open(`${SERVER_CONFIG}/${path}`, `sc-${path}`)} />
    );

    const fact = (fixed, key) => {
        if (!(key in fixed)) {
            return null;
        }
        const value = fixed[key];

        return key === "staging" ? <InfoRow key={key} label={t(`settings.serverConfig.${key}`)} value={t(value ? "switches.on" : "switches.off")} pill={value ? "info" : "secondary"} />
            : <InfoRow key={key} label={t(`settings.serverConfig.${key}`)} value={key === "internalDisks" ? String(value ?? 0) : value || "-"} />;
    };

    return (
        <ServerConfigPage title={t("settings.items.serverConfig.label")} parent="/settings">
            {(stored) => {
                const fixed = stored.fixed || {};

                return (
                    <>
                        {COMPOSE_FACTS.some((key) => key in fixed) && (
                            <Section title={t("settings.serverConfig.details")} help={t("settings.serverConfig.detailsHelp")} sense="info">
                                <Rows>{COMPOSE_FACTS.map((key) => fact(fixed, key))}</Rows>
                            </Section>
                        )}
                        <Section title={t("settings.serverConfig.settings")} help={t("settings.serverConfig.settingsHelp")} sense="modify">
                            <Rows>
                                {row("identity", "bi-tag", "identity", [stored.serverName || defaultNameOf(stored) || "-",
                                    ...("gpu" in stored ? [stored.gpu || t("settings.serverConfig.firstGpu")] : [])])}
                                {"players" in stored && row("players", "bi-controller", "players", perConsole(stored.players, playerNames, "playersSet", "byDefault"))}
                                {"consoleLimits" in stored && row("limits", "bi-layers", "consoleLimits", perConsole(stored.consoleLimits, streamexNames, "limitsSet", "noLimit"))}
                            </Rows>
                        </Section>
                    </>
                );
            }}
        </ServerConfigPage>
    );
}
