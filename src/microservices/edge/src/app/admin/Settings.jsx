// Route : /admin/settings (l'index, `ServerConfig`) ; ce fichier tient aussi ce que les pages de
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
//   /admin/settings            « Détails », ce que le compose fixe, en lecture seule et sans secret ; puis
//                                      « Mises à jour », un interrupteur (`#1041`) ; puis ce qui ouvre une page (le porteur,
//                                      2026-12-30) : « Réglages », ce qui est réglé en valeur, et « Plus » ;
//   /admin/settings/identity   le nom du serveur et le GPU des parties : deux champs, leur bouton.
// LES MANETTES ET LES PARTIES EN MÊME TEMPS SONT À CHAQUE CONSOLE (chantier 107 ; le porteur, 2026-12-21) : deux petits
// nombres dans sa page (consoles/Console.jsx, `SessionsSection`), qui enregistrent ici, par `useServerConfig`.
import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { fetchServerConfig, saveServerConfig } from "../libs/api.js";
import { spaceText } from "../libs/format.js";
import { useRemoteAdmin } from "../libs/remote-admin.js";
import { forgetServerUpdate } from "../libs/server-update.js";
import SettingsPage, { ADMIN, useSettingsNavigation } from "../settings/SettingsPage.jsx";
import { InfoRow } from "../bricks/InfoRow.jsx";
import { Loading } from "../bricks/Loading.jsx";
import NavRow from "../bricks/NavRow.jsx";
import { Note } from "../bricks/Note.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { SaveSection } from "../bricks/SaveSection.jsx";
import { Section } from "../bricks/Section.jsx";
import { SwitchRow } from "../bricks/SwitchRow.jsx";

export const SERVER_CONFIG = "/admin/settings";
const SERVER_CONFIG_GUIDES = [["install"], ["update"]];

// PAR CONSOLE, DEUX PETITS NOMBRES (CountRow, « − 2 + » ; le porteur, 2026-12-30, à la place de deux glissières ; 2026-11-25 : « Le champ
// "Controllers per game" c'est aussi par console ») : ses manettes, de 1 à 8 pour une console Streamex, de 1 à ses ports pour une
// console rétro (`#968`) — par défaut, les places que le registre lui donne —, et ses parties en même temps, de 0 (« Sans limite ») à 8
// (MaxPlayers, MaxConsoleLimit du kernel), le rétro compris depuis le chantier 107 (le kernel les appliquait déjà).
export const MAX_PER_CONSOLE = 8;
// Les places d'une console, celles du registre (`/api/v1/consoles` est le registre, sans les réglages).
export const seatsOf = (console) => console.maxPlayers || 4;

// Ce qui est enregistré, tel que le kernel le reçoit : une page n'en change que sa part, le reste part tel qu'il est. Les
// seules clés que ce kernel règle : le téléphone et le PC refusent les autres. `streamSizes` : les résolutions du flux
// de chaque console (chantier 108), réglées sur sa page.
const LIVE = { serverName: "", gpu: "", players: {}, consoleLimits: {}, streamSizes: {}, updateCheck: true };
const payloadOf = (stored) => Object.fromEntries(Object.entries(LIVE).filter(([key]) => key in stored).map(([key, empty]) => [key, stored[key] ?? empty]));

// Ce que fixe le compose, dans l'ordre de « Détails » ; aucun sur le téléphone et le PC.
const COMPOSE_FACTS = ["publicHost", "edgePort", "storageDir", "internalDisks", "stack", "staging"];

// UNE CARTE GRAPHIQUE PAR SON NOM (`#1026`), et son adresse, qui distingue deux cartes pareilles ; l'adresse seule quand
// la machine ne l'a plus.
export const gpuName = (stored, address) => {
    const card = (stored.gpus || []).find((entry) => entry.address === address);

    return card ? `${card.name} (${address})` : address;
};

// Le nom quand aucun n'est réglé : l'adresse publique du serveur, le nom de l'appareil ailleurs.
export const defaultNameOf = (stored) => stored.fixed?.publicHost || stored.fixed?.deviceName || "";

// LA CONFIGURATION, LUE EN OUVRANT LA PAGE : `undefined` le temps de la lecture, `null` si elle a échoué. `save(patch)`
// envoie la configuration enregistrée avec ce changement, et garde la réponse du kernel. DEUX SECTIONS D'UNE PAGE ENREGISTRENT À LA SUITE (`#1093`) : la
// seconde part de ce que la première vient d'envoyer (`live`), sans attendre que la page se redessine.
export function useServerConfig() {
    const [stored, setStored] = useState(undefined);
    const live = useRef(null);
    const keep = (config) => {
        live.current = config;
        setStored(config);
    };

    useEffect(() => {
        let cancelled = false;
        fetchServerConfig().then((answer) => !cancelled && keep(answer.ok ? answer.data : null));

        return () => {
            cancelled = true;
        };
    }, []);

    const save = async (patch) => {
        const before = live.current;
        live.current = { ...before, ...patch };
        const answer = await saveServerConfig(payloadOf(live.current));

        if (answer.ok) {
            keep(answer.data);
        } else {
            live.current = before;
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

// Route : /admin/settings — « Détails », puis une ligne par page de réglages, sa valeur sous son libellé (le nom et le
// GPU).
// TOUT RESCANNER EST ICI (le porteur, 2026-12-21 : « Tout rescanner dans Serveur/Réglages ») : une ligne de « Plus », sa
// page dessous. Chez un serveur exploré (libs/remote-admin.js), la page ne montre qu'elle : son nom et ses manettes restent
// à son administrateur.
function RescanSection() {
    const { t } = useTranslation();
    const { open } = useSettingsNavigation();

    return (
        <Section title={t("more")} help={t("settings.serverConfig.moreHelp")} sense="modify">
            <Rows>
                <NavRow id="sc-rescan-page" label={t("settings.items.rescan.label")} help={t("settings.items.rescan.help")}
                    onOpen={() => open(`${SERVER_CONFIG}/rescan`, "sc-rescan-page")} />
            </Rows>
        </Section>
    );
}

export default function ServerConfig() {
    const { t } = useTranslation();
    const remote = useRemoteAdmin();

    if (remote) {
        return (
            <SettingsPage title={t("settings.items.serverConfig.label")} guides={SERVER_CONFIG_GUIDES}>
                <RescanSection />
            </SettingsPage>
        );
    }

    return <LocalServerConfig />;
}

function LocalServerConfig() {
    const { t } = useTranslation();
    const { open } = useSettingsNavigation();
    const row = (path, icon, key, value) => (
        <NavRow id={`sc-${path}`} label={t(`settings.serverConfig.${key}`)} help={t(`settings.serverConfig.${key}Help`)} value={value}
            onOpen={() => open(`${SERVER_CONFIG}/${path}`, `sc-${path}`)} />
    );

    const fact = (fixed, key) => {
        if (!(key in fixed)) {
            return null;
        }
        const value = fixed[key];

        return key === "staging" ? <InfoRow key={key} label={t(`settings.serverConfig.${key}`)} value={t(value ? "switches.on" : "switches.off")} state={value ? "info" : "secondary"} />
            : <InfoRow key={key} label={t(`settings.serverConfig.${key}`)} value={key === "internalDisks" ? String(value ?? 0) : value || "-"}
                help={key === "storageDir" ? spaceText(t, fixed.storage) : null} />;
    };

    return (
        <ServerConfigPage title={t("settings.items.serverConfig.label")} parent={ADMIN}>
            {(stored, save) => {
                const fixed = stored.fixed || {};

                return (
                    <>
                        {COMPOSE_FACTS.some((key) => key in fixed) && (
                            <Section title={t("settings.serverConfig.details")} help={t("settings.serverConfig.detailsHelp")} sense="info">
                                <Rows>{COMPOSE_FACTS.map((key) => fact(fixed, key))}</Rows>
                            </Section>
                        )}
                        {/* DIRE QU'UNE NOUVELLE VERSION EXISTE (chantier 111, `#1041`) : éteint, ce serveur ne demande plus rien à GitHub. */}
                        {"updateCheck" in stored && (
                            <SaveSection id="sc-updates" title={t("serverUpdate.checkTitle")} help={t("serverUpdate.checkSectionHelp")} saved={{ updateCheck: stored.updateCheck }}
                                onSave={async (values) => {
                                    const answer = await save(values);
                                    forgetServerUpdate();

                                    return answer;
                                }}>
                                {(values, set) => <SwitchRow id="sc-update-check" label={t("serverUpdate.check")} help={t("serverUpdate.checkHelp")} checked={Boolean(values.updateCheck)}
                                    onChange={(updateCheck) => set({ updateCheck })} />}
                            </SaveSection>
                        )}
                        <Section title={t("settings.serverConfig.settings")} help={t("settings.serverConfig.settingsHelp")} sense="modify">
                            <Rows>
                                {row("identity", "bi-tag", "identity", [stored.serverName || defaultNameOf(stored) || "-",
                                    ...("gpu" in stored ? [stored.gpu ? gpuName(stored, stored.gpu) : t("settings.serverConfig.firstGpu")] : [])])}
                            </Rows>
                        </Section>
                        <RescanSection />
                    </>
                );
            }}
        </ServerConfigPage>
    );
}
