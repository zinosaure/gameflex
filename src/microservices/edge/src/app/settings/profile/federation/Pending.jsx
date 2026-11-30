// Route : /settings/profile/federation/connections/pending — MES CONNEXIONS EN ATTENTE (chantier 90) : les invitations
// de mon compte (QR code) que personne n'a encore échangées — valables 12 heures, une seule fois ; une ligne ouvre sa page,
// où elle se révoque. Les codes d'appairage n'y sont pas : ils vivent deux minutes, dans leur fenêtre.
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { dateTime, fact } from "../../../libs/format.js";
import SettingsPage, { useQueryState, useSettingsNavigation } from "../../SettingsPage.jsx";
import { GuideSection } from "../../../bricks/GuideSection.jsx";
import { Listing } from "../../../bricks/Listing.jsx";
import NavRow from "../../../bricks/NavRow.jsx";
import { Section } from "../../../bricks/Section.jsx";
import { CONNECTIONS, loadMyPending, PENDING_CONNECTIONS, TOKEN_GUIDES, useLevels } from "../Federation.jsx";

export default function Pending() {
    const { t, i18n } = useTranslation();
    const { open } = useSettingsNavigation();
    const levels = useLevels();
    const [read, update] = useQueryState({ page: "1", q: "" });
    const [items, setItems] = useState(undefined);
    const search = read("q") || "";
    const needle = search.trim().toLowerCase();
    const found = (items || []).filter((item) => !needle || String(item.label || "").toLowerCase().includes(needle));

    useEffect(() => {
        let cancelled = false;
        loadMyPending().then((invitations) => !cancelled && setItems(invitations));

        return () => {
            cancelled = true;
        };
    }, []);

    return (
        <SettingsPage title={t("myFed.pendingTitle")} parent={CONNECTIONS} levels={levels}>
            <Section title={t("invitations.pendingTitle")} help={t("myFed.pendingListHelp")} sense="modify">
                <Listing items={found} loading={items === undefined} empty={t("myFed.pendingEmpty")} search={search} onSearch={(q) => update({ q, page: "1" })}
                    placeholder={t("myFed.connectionsSearch")} searchKey="mf-inv-search" page={read("page")} onPage={(page) => update({ page })}
                    render={(item) => (
                        <NavRow key={item.id} id={`mf-inv-${item.id}`} icon="bi-qr-code" label={item.label}
                            help={fact(t("invitations.expiresLabel"), dateTime(item.expires_at, i18n.language))}
                            onOpen={() => open(`${PENDING_CONNECTIONS}/${item.id}`, `mf-inv-${item.id}`, { invitation: item })} />
                    )} />
            </Section>
            <GuideSection guides={TOKEN_GUIDES} />
        </SettingsPage>
    );
}
