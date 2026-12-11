// Route : /settings/profile/federation/connections/<id>/name — le nom d'une connexion vers mon compte (chantier 106) :
// celui du serveur ou de l'appareil qui a échangé le code d'appairage, ou celui tapé pour un QR code ou un jeton.
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { Loading } from "../../../../bricks/Loading.jsx";
import { Section } from "../../../../bricks/Section.jsx";
import { fetchMyConnection, renameMyConnection } from "../../../../libs/api.js";
import SettingsPage, { NotFound } from "../../../SettingsPage.jsx";
import { NamePage } from "../../../Federation.jsx";
import { CONNECTIONS, TOKEN_GUIDES, useLevels } from "../../Federation.jsx";

export default function ConnectionName() {
    const { t } = useTranslation();
    const { id } = useParams();
    const [connection, setConnection] = useState(undefined);
    const parent = `${CONNECTIONS}/${encodeURIComponent(id)}`;
    const levels = { ...useLevels(), [parent]: connection ? connection.label : "…" };

    useEffect(() => {
        let cancelled = false;
        fetchMyConnection(id).then((answer) => !cancelled && setConnection(answer.ok ? answer.item : null));

        return () => {
            cancelled = true;
        };
    }, [id]);

    if (!connection) {
        return (
            <SettingsPage title={t("fed.nameLabel")} parent={parent} levels={levels} guides={TOKEN_GUIDES}>
                {connection === null ? <NotFound /> : <Section><Loading /></Section>}
            </SettingsPage>
        );
    }

    return <NamePage title={t("fed.nameLabel")} help={t("myFed.connectionNameHelp")} value={connection.label} parent={parent} levels={levels} guides={TOKEN_GUIDES}
        apply={(name) => renameMyConnection(connection.id, name)} />;
}
