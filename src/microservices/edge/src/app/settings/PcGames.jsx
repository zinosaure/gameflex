import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import NavRow from "../bricks/NavRow.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { Section } from "../bricks/Section.jsx";
import { fetchInstalls, fetchPendingInstalls, fetchSteamAccount } from "../libs/api.js";
import { counted } from "../libs/format.js";
import SettingsPage, { useSettingsNavigation } from "./SettingsPage.jsx";

// PC (chantier 99), dans Contenu. Le porteur, 2026-12-06 : « pour un jeu pc non installé, il ne faut pas qu'on
// puisse le voir dans le front […] C'est l'admin qui doit décider ou pas de l'installer » ; puis « tu as la page jeux à
// installer qui liste les jeux qui se trouvent dans gameflex/roms/pc de chaque disque […] puis dans la page jeux
// installés, on aura la liste des jeux de chaque provenance qui sont installés » :
//   - Jeux à installer : chaque source de roms/pc, de ce serveur et de chaque disque (pc-games/Pending.jsx) ; elle
//     s'ouvre sur sa pré-installation (l'emplacement, les paramètres, les informations), d'où elle s'installe ;
//   - Jeux installés : chaque installation, à son emplacement (pc-games/Installed.jsx) ; elle ouvre la fiche du jeu ;
//   - Steam, après les jeux installés (le porteur, 2026-12-06 : « retire Steam dans settings/contenus pour le rajouter
//     dans PC […] Il y aura donc une section "Steam" dans "PC" après la section "Jeux installés" ») : son compte, son
//     emplacement, s'y connecter (pc-games/Steam.jsx).
export const PC_GAMES = "/settings/pc-games";
export const PC_PENDING = `${PC_GAMES}/pending`;
export const PC_INSTALLED = `${PC_GAMES}/installed`;
export const PC_STEAM = `${PC_GAMES}/steam`;

// Les installations achevées (`kind` game) parmi celles de la console PC.
export const installedGames = (entries) => (entries || []).filter((entry) => entry.kind === "game");

export default function PcGames() {
    const { t } = useTranslation();
    const { open } = useSettingsNavigation();
    const [pending, setPending] = useState(null);
    const [installed, setInstalled] = useState(null);
    const [steamAccount, setSteamAccount] = useState(undefined);

    useEffect(() => {
        let cancelled = false;
        fetchPendingInstalls().then((answer) => !cancelled && setPending(answer.ok ? answer.data?.entries || [] : null));
        fetchInstalls("pc").then((answer) => !cancelled && setInstalled(answer.ok ? installedGames(answer.data?.entries) : null));
        fetchSteamAccount().then((answer) => !cancelled && setSteamAccount(answer.ok ? answer.data?.account || "" : null));

        return () => {
            cancelled = true;
        };
    }, []);

    return (
        <SettingsPage title={t("settings.items.pcGames.label")} guides={[["consoles"]]}>
            <Section title={t("pcGames.pending")} help={t("pcGames.pendingHelp")} sense="play">
                <Rows>
                    <NavRow id="pg-pending" icon="bi-box-arrow-in-down" label={t("pcGames.pending")} value={counted(t, "games", pending?.length)}
                        onOpen={() => open(PC_PENDING, "pg-pending")} />
                </Rows>
            </Section>
            <Section title={t("pcGames.installed")} help={t("pcGames.installedHelp")} sense="modify">
                <Rows>
                    <NavRow id="pg-installed" icon="bi-hdd" label={t("pcGames.installed")} value={counted(t, "games", installed?.length)}
                        onOpen={() => open(PC_INSTALLED, "pg-installed")} />
                </Rows>
            </Section>
            <Section title={t("settings.items.steam.label")} help={t("settings.items.steam.help")} sense="modify">
                <Rows>
                    <NavRow id="pg-steam" icon="bi-steam" label={t("steam.accountName")}
                        value={steamAccount === undefined || steamAccount === null ? undefined : steamAccount || t("steam.notConnected")}
                        onOpen={() => open(PC_STEAM, "pg-steam")} />
                </Rows>
            </Section>
        </SettingsPage>
    );
}
