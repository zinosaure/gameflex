import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { GameFacts } from "../../../bricks/GameFacts.jsx";
import { GameImages } from "../../../bricks/GameImages.jsx";
import { InfoRow } from "../../../bricks/InfoRow.jsx";
import { Rows } from "../../../bricks/Rows.jsx";
import { romSource } from "../../../libs/api.js";
import { useData } from "../../../libs/data.jsx";
import { originOf, statusOf } from "../../../libs/format.js";
import { sourcesOf, useGameMetadata } from "../../../libs/metadata.js";
import { RemoteDetails } from "../../library/RemoteDetails.jsx";
import { usePlayMenu } from "./shared.js";

// LES INFORMATIONS DE LA PARTIE SONT CELLES DE LA FICHE DU JEU (le porteur, 2026-12-09 : « Le panneau Informations doit
// être là même que game Info. C'est ça le but de l'information. Et non pas mettre de choses qu'on sait déjà ») : les
// mêmes faits — la console, la provenance, le moteur d'un jeu PC, le statut, la taille — et la même fiche (GameFacts). Le jeu
// se trouve parmi les jeux d'ici de la bibliothèque (loadHere : la bibliothèque et chaque disque, chaque copie sous son disque), à
// sa référence. Un jeu qu'on n'y trouve pas (celui d'un serveur fédéré) a pour provenance le serveur qui tient la partie
// (`hostName`). EN REMOTE PLAY, CE SONT CELLES DE LA CONSOLE (`#924`) : le jeu tourne sur la vraie, GameFlex n'en sait rien.
export function InfoPage() {
    const { session } = usePlayMenu();

    return session.platform === "remoteplay" ? <ConsoleInfo /> : <GameInfo />;
}

function GameInfo() {
    const { t } = useTranslation();
    const { session, consoleName, hostName } = usePlayMenu();
    const { loadHere, servers } = useData();
    const [rom, setRom] = useState(null);

    useEffect(() => {
        let cancelled = false;

        loadHere(session.consoleId).then((answer) => {
            if (!cancelled) {
                setRom((answer.copies || []).find((entry) => entry.reference === session.reference) || null);
            }
        });

        return () => {
            cancelled = true;
        };
    }, [loadHere, session.consoleId, session.reference]);
    const metadata = useGameMetadata(session.consoleId, session.reference, romSource(rom));
    const facts = rom
        ? {
            console: consoleName,
            origin: originOf(rom, servers, t),
            engine: rom.engine ? t(`gear.engines.${rom.engine}`, { defaultValue: rom.engine }) : "",
            status: statusOf(rom) || "untested", statusNote: rom.status?.note || "", sizeBytes: rom.sizeBytes,
        }
        : { console: consoleName, origin: hostName };

    return (
        <>
            {/* SES IMAGES EN TÊTE, comme sur la page du jeu des Réglages (le porteur, 2026-12-09 : « il faut rajouter aussi le carousel
                [d'images] dans menu/information du jeu »). */}
            <GameImages consoleId={session.consoleId} reference={session.reference} game={romSource(rom)} />
            <GameFacts facts={facts} metadata={metadata} sources={sourcesOf(metadata)} />
        </>
    );
}

// La console se retrouve parmi celles que la page connaît (les siennes, puis celles des serveurs fédérés), à son identifiant de
// console : le kernel le pose en référence de la partie (`Reference` = `hostId`). Une console qu'on n'y trouve pas montre ce que la
// partie en dit : son type, et le serveur qui la tient (`hostName`).
function ConsoleInfo() {
    const { t } = useTranslation();
    const { session, hostName } = usePlayMenu();
    const { devices } = useData();
    const device = (devices || []).find((entry) => entry.hostId === session.reference || entry.id === session.id);

    return device ? <RemoteDetails device={device} session={session} /> : (
        <Rows>
            <InfoRow label={t("remoteplay.device.type")} value={String(session.consoleId || "").toUpperCase()} />
            <InfoRow label={t("game.origin")} value={hostName || t("rp.sourceHere")} />
        </Rows>
    );
}
