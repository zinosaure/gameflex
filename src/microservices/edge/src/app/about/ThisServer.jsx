// Route : /<code>/about — INFORMATIONS (chantier 107 ; le porteur, 2026-12-16 : « dans "Federation" rajouter
// "Informations" qui va lister les informations du serveur ») : ce que le serveur exploré dit de lui, dans les sections
// de la page d'un serveur rejoint (ServerInfoSections, Federation.jsx) — son adresse, sa version, la date de son listing,
// ses jeux, sa machine. Ouverte du menu, « Ce serveur : … ».
//   - Un serveur fédéré (et le serveur de GameFlex FE) : la copie de son listing (`server.listing`), aucune requête.
//   - le serveur principal : l'en-tête de son propre listing (`GET /retrogaming/listing`), ses jeux comptés comme ceux d'un ami
//     (la section `roms`, federation.KnownListing au kernel), à l'adresse qu'il partage (useShareOrigin : sur le
//     téléphone, son adresse sur le réseau local).
// Route : /about/this-server — À PROPOS › CE SERVEUR (`ThisServer` ; le porteur, 2026-12-17 : « les informations sur
// le serveur local on va les rajouter dans "A propos" / "Ce serveur". On listera les infos comme en a déjà sans le lien
// vers lui-même ») : le serveur principal toujours, quel que soit le serveur exploré, sans la ligne de son adresse. Le menu ouvre
// Informations pour le serveur fédéré seul.
//   UNE NOUVELLE VERSION, À UN ADMINISTRATEUR (chantier 111, `#1041`) : en tête, son numéro, la commande qui la met, et ce qui change.
//   SANS COMPTE (le porteur, 2026-12-21 : « Rien de privé comme l'adresse IP ou chemin du dossier ») : la page lit
// `GET /retrogaming/listing/public` — son nom, sa version, ses consoles et leurs jeux, sa machine —, les mêmes lignes
// sauf la date du listing, qu'il ne dit pas. Connecté, la page reste la même.
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { CopyField } from "../bricks/CopyField.jsx";
import { Loading } from "../bricks/Loading.jsx";
import NavRow from "../bricks/NavRow.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { Section } from "../bricks/Section.jsx";
import { fetchListing, fetchPublicListing } from "../libs/api.js";
import { federatedId, useAuth, useData } from "../libs/data.jsx";
import { serverOnly } from "../libs/format.js";
import { openExternal } from "../libs/links.js";
import { useServerUpdate } from "../libs/server-update.js";
import { useShareOrigin } from "../screens/access/Invitation.jsx";
import SettingsPage, { NotFound } from "../settings/SettingsPage.jsx";
import { SERVER_BAND } from "./About.jsx";
import { ServerInfoSections } from "../admin/Federation.jsx";
import { FEDERATION_GUIDES } from "../account/GameflexFe.jsx";

const RELEASE_NOTES = "https://github.com/zinosaure/gameflex/releases/latest";

function NewVersion({ version }) {
    const { t } = useTranslation();

    return (
        <Section title={t("serverUpdate.title", { version })} help={t("serverUpdate.help")} sense="modify">
            <Rows>
                <CopyField id="ts-update" label={t("serverUpdate.command")} help={t("serverUpdate.commandHelp")} value="./launch.sh update" />
                <NavRow id="ts-notes" label={t("serverUpdate.notes")} help={t("serverUpdate.notesHelp")} opens="link" onOpen={() => openExternal(RELEASE_NOTES)} />
            </Rows>
        </Section>
    );
}

export default function ServerInfo({ local = false }) {
    const { t } = useTranslation();
    const { chosenServer, servers } = useData();
    const id = local ? "" : federatedId(chosenServer);
    const server = id ? (servers || []).find((entry) => String(entry.id) === id) || null : null;
    const origin = useShareOrigin();
    const signedIn = useAuth().status === "in";
    const newVersion = useServerUpdate();
    // L'en-tête du listing du serveur principal : undefined tant qu'il se lit, null s'il n'est pas encore fait.
    const [own, setOwn] = useState(undefined);

    useEffect(() => {
        if (id) {
            return undefined;
        }
        let cancelled = false;
        (signedIn ? fetchListing() : fetchPublicListing()).then((answer) => {
            const header = answer.ok ? answer.data : null;
            const consoles = signedIn ? header?.sections?.roms?.consoles : header?.consoles;

            if (!cancelled) {
                setOwn(header ? { updatedAt: header.updatedAt, server: header.server, machine: header.machine, consoles: consoles || {} } : null);
            }
        });

        return () => {
            cancelled = true;
        };
    }, [id, signedIn]);

    // Chez un serveur exploré, cette page est tout « À propos » (`/<code>/about`) : aucune liste au-dessus d'elle, son retour quitte les réglages (il menait à elle-même),
    // et sa bande est celle de ce serveur.
    return (
        <SettingsPage title={t(local ? "settings.items.thisServer.label" : "settings.items.serverInfo.label")} parent={local ? undefined : null}
            band={server ? { ...SERVER_BAND, name: serverOnly(server), facts: [server.listing?.server?.version] } : null}
            guides={id ? FEDERATION_GUIDES : [["install"], ["update"], ["remoteAccess"]]}>
            {!id && newVersion && <NewVersion version={newVersion} />}
            {id && !server ? <NotFound />
                : !id && own === undefined ? <Section title={t("fed.serverTitle")} help={t("fed.serverHelp")} sense="info"><Loading /></Section>
                    : <ServerInfoSections link={server ? server.link : local ? null : origin} facts={server ? server.listing || null : own} dated={signedIn} />}
        </SettingsPage>
    );
}

export const ThisServer = () => <ServerInfo local />;
