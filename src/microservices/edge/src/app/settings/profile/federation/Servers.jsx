// Route : /settings/profile/federation/servers — CONNEXION AUPRÈS DES SERVEURS FÉDÉRÉS (chantier 90) : les serveurs
// fédérés de ce GameFlex, une ligne chacun. Son sous-titre dit où j'en suis chez lui (le porteur, 2026-11-30 :
// « "connecté • date dernière utilisation" ou "se connecter" ») — la couleur dit l'état (Pill.jsx) ; la ligne ouvre sa
// page : ce qu'on sait de lui et « Se déconnecter », ou de quoi s'y connecter. Après son nom, la marque verte ou rouge
// (serverMark, chantier 100) : il répond et j'y ai un compte, ou il ne répond pas, ou il refuse notre serveur.
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { listMyFederatedAccounts } from "../../../libs/api.js";
import { useData } from "../../../libs/data.jsx";
import { dateTime } from "../../../libs/format.js";
import SettingsPage, { useQueryState, useSettingsNavigation } from "../../SettingsPage.jsx";
import { GuideSection } from "../../../bricks/GuideSection.jsx";
import { Listing } from "../../../bricks/Listing.jsx";
import NavRow from "../../../bricks/NavRow.jsx";
import { pill } from "../../../bricks/Pill.jsx";
import { Section } from "../../../bricks/Section.jsx";
import { serverMark } from "../../Federation.jsx";
import { FEDERATION, FEDERATION_GUIDES, named, SERVERS } from "../Federation.jsx";

export default function Servers() {
    const { t, i18n } = useTranslation();
    const { servers } = useData();
    const { open } = useSettingsNavigation();
    const [read, update] = useQueryState({ page: "1", q: "" });
    const [accounts, setAccounts] = useState(undefined);
    const search = read("q");
    const needle = search.trim().toLowerCase();
    const items = (servers || []).map(named).filter((server) => !needle || [server.name, server.link].some((text) => String(text || "").toLowerCase().includes(needle)));

    // Où je suis connecté, lu une fois à l'ouverture (le service des comptes, jamais les jetons).
    useEffect(() => {
        let cancelled = false;
        listMyFederatedAccounts().then((answer) => {
            if (!cancelled) {
                setAccounts(new Map((answer.ok ? answer.items || [] : []).map((item) => [String(item.server_id), item])));
            }
        });

        return () => {
            cancelled = true;
        };
    }, []);

    const subtitle = (server) => {
        const account = accounts?.get(String(server.id));

        return account
            ? [pill(t("myFed.connected"), "success"), account.last_used_at ? dateTime(account.last_used_at, i18n.language) : t("fed.neverUsed")]
            : pill(t("myFed.signIn"), "warning");
    };

    return (
        <SettingsPage title={t("myFed.servers")} parent={FEDERATION}>
            <Section title={t("myFed.serversTitle")} help={t("myFed.serversListHelp")} sense="modify">
                <Listing items={items} loading={accounts === undefined} empty={t("myFed.serversEmpty")} search={search} onSearch={(q) => update({ q, page: "1" })}
                    placeholder={t("myFed.serversSearch")} page={read("page")} onPage={(page) => update({ page })}
                    render={(server) => (
                        <NavRow key={server.id} id={`mf-srv-${server.id}`} label={server.name} help={subtitle(server)}
                            {...serverMark(server.state, accounts?.has(String(server.id)))}
                            onOpen={() => open(`${SERVERS}/${server.id}`, `mf-srv-${server.id}`)} />
                    )} />
            </Section>
            <GuideSection guides={FEDERATION_GUIDES} />
        </SettingsPage>
    );
}
