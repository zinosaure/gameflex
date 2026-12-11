// Route : /settings/profile/federation/connections — MON COMPTE VERS UN SERVEUR FÉDÉRÉ (chantier 90 ; le porteur,
// 2026-11-30 : « on aura la liste des serveurs dont on aura créé les connexions à notre compte avec sous titres la date de
// dernière utilisation. Plus bas aura la section "commencer la connexion" avec le lien "créer une nouvelle connexion".
// Après ça dans la section "Plus", on aura "Connexions en attente" ») — une ligne par connexion, son nom (« Pour qui ? »)
// et sa dernière utilisation ; une connexion échue le dit, en rouge. La ligne ouvre sa page.
// QUI ET OÙ EN SOUS-TITRE (chantier 100, idée 2) : « Gino chez gameflex-dev • il y a 2 h », deux informations au plus ;
// le détail (ce qu'est chaque appelant, son adresse) reste sur la page de la connexion.
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { counted, fact, since } from "../../../libs/format.js";
import SettingsPage, { useQueryState, useSettingsNavigation } from "../../SettingsPage.jsx";
import { GuideSection } from "../../../bricks/GuideSection.jsx";
import { Listing } from "../../../bricks/Listing.jsx";
import NavRow from "../../../bricks/NavRow.jsx";
import { pill } from "../../../bricks/Pill.jsx";
import { Rows } from "../../../bricks/Rows.jsx";
import { Section } from "../../../bricks/Section.jsx";
import { CONNECTIONS, connectionLive, FEDERATION, loadMyConnections, loadMyPending, NEW_CONNECTION, PENDING_CONNECTIONS, TOKEN_GUIDES, whoAndWhere } from "../Federation.jsx";

export default function Connections() {
    const { t, i18n } = useTranslation();
    const { open } = useSettingsNavigation();
    const [items, setItems] = useState(undefined);
    const [pending, setPending] = useState(null);
    const [read, update] = useQueryState({ page: "1", q: "" });
    const search = read("q");
    const needle = search.trim().toLowerCase();
    const found = (items || []).filter((row) => !needle || String(row.label || "").toLowerCase().includes(needle));

    useEffect(() => {
        let cancelled = false;
        Promise.all([loadMyConnections(), loadMyPending()]).then(([connections, invitations]) => {
            if (!cancelled) {
                setItems(connections);
                setPending(invitations.length);
            }
        });

        return () => {
            cancelled = true;
        };
    }, []);

    return (
        <SettingsPage title={t("myFed.connections")} parent={FEDERATION}>
            <Section title={t("myFed.connectionsTitle")} help={t("myFed.connectionsListHelp")} sense="modify">
                <Listing items={found} loading={items === undefined} empty={t("myFed.connectionsEmpty")} search={search} onSearch={(q) => update({ q, page: "1" })}
                    placeholder={t("myFed.connectionsSearch")} page={read("page")} onPage={(page) => update({ page })}
                    render={(row) => (
                        <NavRow key={row.id} id={`mf-con-${row.id}`} icon="bi-plug" label={row.label}
                            help={row.last_connection
                                ? [whoAndWhere(t, row.last_connection), connectionLive(row) ? since(row.last_connection.last_used_at, i18n.language) : pill(t("myFed.expired"), "danger")]
                                : [connectionLive(row) ? null : pill(t("myFed.expired"), "danger"), t("fed.neverUsed")]}
                            onOpen={() => open(`${CONNECTIONS}/${row.id}`, `mf-con-${row.id}`, { connection: row })} />
                    )} />
            </Section>
            <Section title={t("myFed.startTitle")} help={t("myFed.startHelp")} sense="add">
                <Rows>
                    <NavRow id="mf-new" icon="bi-plus-circle" label={t("myFed.newConnection")} help={t("myFed.newConnectionHelp")} onOpen={() => open(NEW_CONNECTION, "mf-new")} />
                </Rows>
            </Section>
            <Section title={t("more")} help={t("myFed.pendingMoreHelp")} sense="add">
                <Rows>
                    <NavRow id="mf-pending" icon="bi-qr-code" label={t("myFed.pendingTitle")} help={t("myFed.pendingHelp")}
                        value={fact(t("myFed.connectionsFact"), counted(t, "connections", pending))} onOpen={() => open(PENDING_CONNECTIONS, "mf-pending")} />
                </Rows>
            </Section>
            <GuideSection guides={TOKEN_GUIDES} />
        </SettingsPage>
    );
}
