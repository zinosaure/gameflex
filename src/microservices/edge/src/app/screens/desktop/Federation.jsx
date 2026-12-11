// Route : /desktop/federation — LES SERVEURS FÉDÉRÉS DE LA MACHINE (chantier 106, `#956` ; le porteur, 2026-12-10 : « sur
// MB dans gameflex os config, on doit pouvoir rajouter des serveurs fédérés pour lui directement depuis le téléphone […]
// permet l'authentification aussi ») : ceux qu'elle a rejoints, puis « Plus » : en rejoindre un. Comme Réglages ›
// Fédération › Serveurs rejoints (settings/federation/Servers.jsx), servi par la console sous le compte du propriétaire
// de la machine (cmd/desktop/federation.go) : le téléphone n'ouvre plus GameFlex (`#952`).
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { Listing, useListSearch } from "../../bricks/Listing.jsx";
import NavRow from "../../bricks/NavRow.jsx";
import { Note } from "../../bricks/Note.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { fact } from "../../libs/format.js";
import { pairingRefusal } from "../access/Pairing.jsx";
import { serverMark } from "../../settings/Federation.jsx";
import { FEDERATION_GUIDES } from "../../settings/profile/Federation.jsx";
import { call, DesktopPage } from "./Shared.jsx";

export const FEDERATION = "/desktop/federation";

// LE REFUS DE LA CONSOLE : avant l'administrateur, la machine n'a que root, qui ne fait que le créer (le service des
// comptes, `root_setup_only`) ; le reste, comme Réglages › Fédération.
export const federationRefusal = (t, code, server = "") => (code === "root_setup_only" ? t("desktop.federationNeedsAdmin") : pairingRefusal(t, code, server));

export default function Federation() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const [listed, setListed] = useState(null);
    const servers = listed?.servers || [];
    const { search, onSearch, found } = useListSearch(servers, (server) => `${server.hostname} ${server.link}`);

    // Lue à l'ouverture, une fois — jamais en boucle.
    useEffect(() => {
        call("/federation").then(setListed);
    }, []);

    return (
        <DesktopPage title={t("desktop.federation")} guides={FEDERATION_GUIDES}>
            <Section title={t("fed.serversTitle")} help={t("desktop.federationServersHelp")} sense="modify">
                {listed && !listed.ok ? <Note className="mt-0">{federationRefusal(t, listed.errorCode)}</Note> : (
                    <Listing items={found} loading={listed === null} search={search} onSearch={onSearch} placeholder={t("fed.serversSearch")} searchKey="dc-fed-search"
                        found={t("fed.serversFound", { count: found.length })} empty={t("fed.serversEmpty")}
                        render={(server) => (
                            <NavRow key={server.id} id={`dc-fed-${server.id}`} icon="bi-lightning-charge" label={server.hostname} help={fact(t("fed.urlLabel"), server.link)}
                                {...serverMark(server.state)} onOpen={() => navigate(`${FEDERATION}/${server.id}`)} />
                        )} />
                )}
            </Section>
            <Section title={t("more")} help={t("fed.serversMoreHelp")} sense="add">
                <Rows>
                    <NavRow id="dc-fed-add" icon="bi-box-arrow-in-right" label={t("fed.join")} help={t("desktop.federationJoinHelp")} disabled={listed !== null && !listed.ok}
                        onOpen={() => navigate(`${FEDERATION}/add`)} />
                </Rows>
            </Section>
        </DesktopPage>
    );
}
