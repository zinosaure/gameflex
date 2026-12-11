// Route : /settings/federation/access — les accès délivrés.
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { GuideSection } from "../../bricks/GuideSection.jsx";
import { Listing } from "../../bricks/Listing.jsx";
import NavRow from "../../bricks/NavRow.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { fact } from "../../libs/format.js";
import SettingsPage, { useSettingsNavigation } from "../SettingsPage.jsx";
import { callerKindName, FEDERATION_GUIDES } from "../profile/Federation.jsx";
import { FEDERATION, lastUseOf, loadTokens } from "../Federation.jsx";

// /settings/federation/access : LES ACCÈS DÉLIVRÉS — les jetons émis ici —, puis « Plus » : en créer un (par code
// d'appairage, QR code ou jeton) ; puis le guide. Les partages en attente sont sur l'accueil de la Fédération, et
// seulement là (le porteur, 2026-11-30 : « Enlève le lien "partage en attente" dans federation/accès délivrés »).
export default function Accesses() {
    const { t, i18n } = useTranslation();
    const { open } = useSettingsNavigation();
    const [items, setItems] = useState([]);
    const [loading, setLoading] = useState(true);
    const [search, setSearch] = useState("");

    useEffect(() => {
        loadTokens().then((tokens) => {
            setItems(tokens);
            setLoading(false);
        });
    }, []);

    const needle = search.trim().toLowerCase();
    const filtered = needle ? items.filter((item) => String(item.label || "").toLowerCase().includes(needle)) : items;

    return (
        <SettingsPage title={t("fed.accessesTitle")} parent={FEDERATION}>
            <Section title={t("fed.tokensTitle")} help={t("fed.tokensHelp")} sense="modify">
                <Listing items={filtered} loading={loading} search={search} onSearch={setSearch} placeholder={t("fed.search")} searchKey="fd-tok-search"
                    found={t("fed.found", { count: filtered.length })} empty={t("fed.empty")}
                    render={(item) => (
                        // Le sous-titre dit qui l'a échangé (chantier 100, S2) — un serveur, un téléphone, GameFlex FE —, puis sa
                        // dernière utilisation : un listing ne montre pas d'icône.
                        <NavRow key={item.id} id={`fd-tok-${item.id}`} icon="bi-key" label={item.label}
                            help={[callerKindName(t, item.kind), fact(t("fed.lastUseLabel"), lastUseOf(item, t, i18n.language))]}
                            onOpen={() => open(`${FEDERATION}/tokens/${item.id}`, `fd-tok-${item.id}`, { token: item })} />
                    )} />
            </Section>
            <Section title={t("more")} help={t("fed.accessMoreHelp")} sense="add">
                <Rows>
                    <NavRow id="fd-generate" icon="bi-key" label={t("fed.newAccess")} help={t("fed.newAccessHelp")} onOpen={() => open(`${FEDERATION}/new-token`, "fd-generate")} />
                </Rows>
            </Section>
            <GuideSection guides={FEDERATION_GUIDES} />
        </SettingsPage>
    );
}
