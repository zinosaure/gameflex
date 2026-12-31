// Route : /admin/federation/servers/<id> — un jumelage (chantier 107, GameFlex EX).
import React, { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { Rows } from "../../../bricks/Rows.jsx";
import { Section } from "../../../bricks/Section.jsx";
import { fetchExchangeServer, isOutdated, updateCatalogTokenRelayAllowed, updateCatalogTokenRelayed, updateCatalogTokenScopes } from "../../../libs/api.js";
import { useData } from "../../../libs/data.jsx";
import SettingsPage, { openPath, useSettingsNavigation } from "../../../settings/SettingsPage.jsx";
import { FEDERATION_GUIDES } from "../../../account/GameflexFe.jsx";
import { AccessGrantRows, FEDERATION, IssuedTokenSections, JOINED, relayedThrough, loadServers, ServerInfoSections, usePassed, Waiting, withSavedName } from "../../Federation.jsx";

// UN SERVEUR FÉDÉRÉ, EN SECTIONS D'INFORMATIONS COMME L'ENGRENAGE D'UN JEU (le porteur, 2026-11-16, 2.8 : « Le listing des
// informations du serveur fédéré en section comme les fiches des jeux ») : ce que la copie de son listing dit de lui —
// le serveur (son lien, sa version, la date de son listing, les jeux qu'il prête), sa machine (système, processeur,
// mémoire, cartes graphiques), ce que son jeton nous ouvre (les jeux, ses fournisseurs de métadonnées, le relais). Pas de
// ligne par console : jouer demande toujours un compte chez lui, l'affaire de chaque compte, dans sa liste FE (Réglages
// › Profil › Fédération). PUIS CE QUE NOUS PARTAGEONS AVEC LUI (chantier 107) : la moitié du jumelage que nous lui
// délivrons (`issued`) — ses fournisseurs de métadonnées, le relais, et « Ce serveur peut m'administrer » (chantier 107) —,
// réglée ici. Son nom et le retirer sont sous sa ligne, dans la liste (Federation.jsx, ServerLinks).
export default function Server() {
    const { t, i18n } = useTranslation();
    const { serverId } = useParams();
    const { refreshExchanges, exchanges } = useData();
    const { open } = useSettingsNavigation();
    const server = withSavedName("server", usePassed("server", serverId, () => loadServers(refreshExchanges, t, i18n.language)));

    // CE QUE SON ACCÈS NOUS OUVRE, RELU À L'OUVERTURE (chantier 83) : il le règle chez lui, et notre copie de son listing ne
    // le sait qu'à sa prochaine lecture. Une fois — jamais en boucle.
    useEffect(() => {
        fetchExchangeServer(serverId).then(() => refreshExchanges());
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [serverId]);

    if (!server) {
        return <Waiting item={server} title={t("fed.joinedTitle")} parent={FEDERATION} />;
    }
    const facts = server.facts || {};
    const scopes = facts.scopes || [];
    const relayedToUs = relayedThrough(exchanges, server.id);

    return (
        <SettingsPage title={server.label} parent={openPath(FEDERATION, `srv-${server.id}`)} guides={FEDERATION_GUIDES}>
            <ServerInfoSections link={server.link} facts={server.facts} />
            {/* UNE AUTRE VERSION DE LA FÉDÉRATION (chantier 107) : ce qu'il partage ne se lit plus, et lequel mettre à jour. */}
            {isOutdated(server.state) && (
                <Section title={t("federation.outdatedTitle")} help={t(`federation.errors.${server.state}`, { server: server.label })} />
            )}
            {server.facts && (
                <Section title={t("fed.grantsTitle")} help={t("fed.grantsHelp")} sense="modify">
                    {/* LA FICHE COMMUNE (AccessGrantRows), du point de vue de celui qui reçoit l'accès. */}
                    <Rows>
                        <AccessGrantRows side="received" grants={{ scopes, relayAllowed: facts.relayAllowed, relayed: relayedToUs }}
                            onRelayed={() => open(`${JOINED}/${encodeURIComponent(server.id)}/relayed`, "fd-grant-relayed", { server })} />
                    </Rows>
                </Section>
            )}
            {server.issued && (
                <IssuedTokenSections token={server.issued} title={t("fed.issuedTitle")}
                    onScopes={(scopes) => updateCatalogTokenScopes(server.issued.id, scopes)}
                    onRelayAllowed={(allowed) => updateCatalogTokenRelayAllowed(server.issued.id, allowed)}
                    onRelayed={(ids) => updateCatalogTokenRelayed(server.issued.id, ids)} />
            )}
        </SettingsPage>
    );
}
