// Route : /settings/federation/servers/<id>/name — le nom d'un serveur rejoint (chantier 106) : celui qu'il se donnait en
// le rejoignant, à changer. Vide, il reprend son adresse.
import React from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { fetchServer, renameServerRegistry } from "../../../libs/api.js";
import { useData } from "../../../libs/data.jsx";
import { FEDERATION_GUIDES } from "../../profile/Federation.jsx";
import { JOINED, loadServers, NamePage, savedNames, useLevels, usePassed, Waiting, withSavedName } from "../../Federation.jsx";

export default function ServerName() {
    const { t, i18n } = useTranslation();
    const { serverId } = useParams();
    const { refreshServers } = useData();
    const server = withSavedName("server", usePassed("server", serverId, () => loadServers(refreshServers, t, i18n.language)));
    const parent = `${JOINED}/${encodeURIComponent(serverId)}`;
    const levels = { ...useLevels(), [parent]: server ? server.label : "…" };

    if (!server) {
        return <Waiting item={server} title={t("fed.nameLabel")} parent={JOINED} />;
    }

    return (
        <NamePage title={t("fed.nameLabel")} help={t("fed.serverNameHelp")} value={server.label} parent={parent} levels={levels} guides={FEDERATION_GUIDES} keepEmpty
            apply={async (name) => {
                const answer = await renameServerRegistry(server.id, name);

                if (answer.ok) {
                    savedNames.set(`server:${server.id}`, answer.item?.hostname || name || server.link);
                    // Sa fiche relit le registre (le kernel l'oublie à cette lecture), puis la liste des serveurs.
                    await fetchServer(server.id);
                    await refreshServers();
                }

                return answer;
            }} />
    );
}
