import React, { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { isOwnSession, useAuth, useData } from "../../libs/data.jsx";
import { useNames } from "../../libs/display-names.js";
import { peerOrigin, useFederationSession } from "../../libs/federation.js";
import { InfoRow } from "../../bricks/InfoRow.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { dateTime, day } from "../../libs/format.js";

// D'OÙ VIENT UNE CONSOLE REMOTE PLAY : « Ce serveur », ou le serveur fédéré qui la prête — sur son écran, la petite ligne
// au-dessus de son nom, comme la provenance d'un jeu sur sa fiche (le porteur, 2026-11-16 : « pour Remoteplay, rajoute
// la source de la console comme pour les jeux » ; Library.jsx, Sheet), et la ligne « Provenance » de ses détails.
export const deviceOrigin = (device, servers, t) => {
    if (!device?.serverId) {
        return t("rp.sourceHere");
    }
    const server = (servers || []).find((entry) => String(entry.id) === String(device.serverId));

    return server?.hostname || server?.link || device.source || "";
};

// LE LOGICIEL SYSTÈME tel que la console l'annonce à la découverte, huit chiffres (« 14400005 ») : la console l'écrit
// par paires, « 14.40.00.05 ». Autre chose passe tel quel.
const systemVersionOf = (raw) => (/^\d{8}$/.test(raw || "") ? raw.match(/\d{2}/g).join(".") : raw || "");

// LES DÉTAILS D'UNE CONSOLE REMOTE PLAY : son type, son adresse, son état, qui y joue (« En jeu », le nom que le service
// des comptes donne), d'où elle vient — ce que le service remote-play en sert, rien d'autre. Dans son engrenage
// (Platforms.jsx, RemotePanel) et dans le panneau Informations du menu d'une partie Remote Play (`#924`, Menu.jsx ; le
// porteur, 2026-12-09 : « la section doit devenir section console et les information ce seraient l'info de la
// console »). Puis son logiciel système, la date de son appairage et sa dernière partie (le porteur, 2026-12-09 : « avoir
// le plus d'informations c'est toujours mieux ») : pour une console d'ici seulement, un ami n'en prête que les sept
// champs de `#757`. `session` : la partie qui l'occupe, ou null.
export function RemoteDetails({ device, session }) {
    const { t, i18n } = useTranslation();
    const { user } = useAuth();
    const { servers } = useData();
    const busy = Boolean(session);
    // Qui y joue : son nom affiché, que le service des comptes donne ; son identifiant sinon. Celui d'une console d'un
    // serveur fédéré se demande à ce serveur, dont c'est le compte (#876) — pas au nôtre, avant que sa session soit là.
    const peerSession = useFederationSession(device.serverId || null).session;
    const peerServer = (servers || []).find((entry) => String(entry.id) === String(device.serverId));
    const peer = useMemo(() => (peerSession && peerServer ? { origin: peerOrigin(peerServer, peerSession), token: peerSession.token } : null),
        [peerSession, peerServer]);
    const owner = session?.owner || "";
    const askable = Boolean(owner) && (!device.serverId || Boolean(peer));
    const names = useNames(askable ? [owner] : [], peer);
    const player = askable ? names[owner] || owner : owner;
    const status = busy ? t("rp.status.busy") : t(`rp.status.${device.status}`, { defaultValue: device.status || "" });

    return (
        <Section title={t("details")} help={t("remoteplay.device.detailsHelp")} sense="info">
            <Rows>
                <InfoRow icon="bi-playstation" label={t("remoteplay.device.type")} value={device.hostType} />
                <InfoRow icon="bi-router" label={t("remoteplay.device.ip")} value={device.ipAddress} />
                <InfoRow icon={busy ? "bi-people" : "bi-power"} label={t("remoteplay.device.status")} value={status} />
                {busy && <InfoRow icon="bi-person" label={t("rp.playing")} value={isOwnSession(session, user?.username) ? t("rp.playingYou") : player} />}
                <InfoRow icon="bi-cpu" label={t("remoteplay.device.systemVersion")} value={systemVersionOf(device.systemVersion)} />
                <InfoRow icon="bi-link-45deg" label={t("remoteplay.device.paired")} value={day(device.createdAt, i18n.language, "")} />
                <InfoRow icon="bi-clock-history" label={t("remoteplay.device.lastSeen")} value={dateTime(device.lastSeenAt, i18n.language, "")} />
                <InfoRow icon="bi-hdd-network" label={t("game.origin")} value={deviceOrigin(device, servers, t)} />
            </Rows>
        </Section>
    );
}
