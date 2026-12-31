import React from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router-dom";
import { Listing, useListSearch } from "../bricks/Listing.jsx";
import NavRow from "../bricks/NavRow.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { Section } from "../bricks/Section.jsx";
import { useAlert } from "../bricks/use-confirm.jsx";
import { CLIENT } from "../libs/client.js";
import { useData } from "../libs/data.jsx";
import { serverMarks, unusableNotice, unusableServer } from "../libs/federation.js";
import { goToPath, prefixOf } from "../libs/server-route.js";
import { lastTabPath } from "../libs/tabs.js";
import SettingsPage, { usePageText } from "../settings/SettingsPage.jsx";

// Route : /account/servers — CHANGER DE SERVEUR (le porteur, 2026-12-21 : « la liste des serveurs fédérés qu'on a déjà rajouté
// seulement et à la fin dans une section "Serveur principal" le lien "Retourner vers le serveur principal" » ; un panneau du
// menu flottant avant le chantier 114). Choisir un serveur l'explore, sur le dernier onglet ouvert : ses consoles et ses jeux à
// la place des nôtres, son nom sous « GameFlex » dans la barre du haut (shell/Shell.jsx).
//
// SOUS CHACUN, SON LIEN ; SON ÉTAT, UNE ICÔNE APRÈS SON NOM : le bouclier quand il répond, la croix hors ligne, rien tant que
// le kernel ne l'a pas copié. UN SERVEUR HORS LIGNE NE SE CHOISIT PAS : sa ligne dit pourquoi, et l'on reste où l'on est. RIEN
// NE S'Y AJOUTE (« pour rajouter un serveur fédéré ou même donner l'accès à ce serveur, ça sera dans account ») : les lignes
// voisines de Mon compte › Fédération. GameFlex FE n'a pas de serveur principal : ses serveurs rejoints seuls.
export default function Servers() {
    const { t } = useTranslation();
    const { title } = usePageText("servers");
    const { state } = useLocation();
    const { servers } = useData();
    const alert = useAlert();
    const { search, onSearch, found } = useListSearch(servers, (server) => `${server.hostname || ""} ${server.link}`);
    // CELUI QU'ON EXPLORE, d'après l'écran d'où l'on vient : cette page n'est l'adresse d'aucun serveur.
    const code = prefixOf(String(state?.fromScreen || "").split("?")[0]);
    const explored = servers.find((server) => server.code === code) || null;

    return (
        <SettingsPage title={title}>
            <Section title={t("servers.title")} help={t("servers.help")} sense="play">
                <Listing items={found} overall={servers.length} search={search} onSearch={onSearch} placeholder={t("fed.searchServer")} searchKey="sv-search" empty={t("servers.none")}
                    render={(server) => {
                        const off = unusableServer(server);

                        return (
                            <NavRow key={server.id} id={`sv-${server.id}`} label={server.hostname || server.link} help={[server.link, server === explored ? t("myFed.explored") : null]}
                                {...serverMarks(server)} opens={off ? "info" : "page"}
                                onOpen={() => (off ? alert(unusableNotice(t, server)) : goToPath(server.code, lastTabPath()))} />
                        );
                    }} />
            </Section>
            {!CLIENT && (
                <Section title={t("brand.mainTitle")} help={t("brand.mainHelp")} sense="play">
                    <Rows>
                        <NavRow id="sv-mine" label={t("brand.backToMain")} help={window.location.origin} disabled={!explored} onOpen={() => goToPath("", lastTabPath())} />
                    </Rows>
                </Section>
            )}
        </SettingsPage>
    );
}
