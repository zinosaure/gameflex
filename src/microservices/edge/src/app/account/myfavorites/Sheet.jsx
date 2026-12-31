// LA FICHE D'UN JEU DE MES FAVORIS (account/MyFavorites.jsx ; le porteur, 2026-11-16 : « quand on clique sur le jeu on voit la fiche du jeu
// (même si c'est un jeu fédéré) ») : ses images, ses informations, « Téléchargement » (ce qui arrive dans le NAVIGATEUR). Jouer, ses
// sauvegardes et le retirer sont sous sa ligne, dans la liste.
//
// Le Catalogue (Réglages › Le catalogue › Jeux), qui la montrait aussi, est supprimé avec le menu du chantier 107 (le
// porteur, 2026-12-16 : « Jeux et inviter ne sera plus dans le menu », puis « Les supprimer ») : un favori s'ajoute
// depuis l'engrenage d'un jeu de la bibliothèque. Ce qui en reste ici : la fiche, la lecture des jeux d'une source
// (Mes favoris) et le lien vers ses sauvegardes (useSavesLink, que la page d'un jeu de Réglages › Consoles prend aussi).

import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { GameFacts } from "../../bricks/GameFacts.jsx";
import { GameImages } from "../../bricks/GameImages.jsx";
import { GuideSection } from "../../bricks/GuideSection.jsx";
import NavRow from "../../bricks/NavRow.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { downloadTicket, listRoms, listStreamexSaves, listUserStates, metadataArchiveTicket, metadataArchiveUrl, romSource, ticketDownloadUrl } from "../../libs/api.js";
import { CLIENT } from "../../libs/client.js";
import { homeOf } from "../../libs/consoles.js";
import { can, useData } from "../../libs/data.jsx";
import { browserDownload } from "../../libs/downloads.js";
import { favoriteKey } from "../../libs/favorites.js";
import { peerOrigin, useFederationSession } from "../../libs/federation.js";
import { formatSize, originOf, serverName, sheetRefusalOf, statusOf } from "../../libs/format.js";
import { gameMetadataStatus, sourcesOf, useGameMetadata } from "../../libs/metadata.js";
import { ownSaveOf } from "../../libs/saves.js";
import { refusalText } from "../../screens/access/FederatedAccount.jsx";
import { toast } from "../../shell/Toasts.jsx";
import { savesPathOf } from "../MySaves.jsx";

// LA CONSOLE D'UN JEU DE LA FICHE : une console émulée (jamais une console Remote Play), ou null.
export const sheetConsole = (consoles, consoleId) => (consoles || []).find((entry) => entry.id === consoleId && entry.method !== "remoteplay") || null;

// LA RÉFÉRENCE D'UN JEU D'UN SERVEUR FÉDÉRÉ, `srv<id>:<sa référence>` (remoteReference, au kernel) : sa référence chez lui, celle de
// ses sauvegardes là-bas.
const REMOTE_REFERENCE = /^srv(\d+):/;
export const referenceThere = (reference) => String(reference || "").replace(REMOTE_REFERENCE, "");
// LA RÉFÉRENCE D'UN JEU D'UNE RESSOURCE EXTERNE, `res<id>:<sa référence>` (resources.Reference, au kernel) : sa ressource.
const RESOURCE_REFERENCE = /^res(\d+):/;
export const resourceOfReference = (reference) => RESOURCE_REFERENCE.exec(reference || "")?.[1] || null;

// UN JEU DE LA FICHE, ce que sa page en lit : sa console, sa référence, son titre, sa taille, son
// statut, sa source (`local`, `disk:<nom>`, `peer:<id>`, `resource:<id>` — la valeur de son interrupteur, comme dans la
// bibliothèque). `resource` : la ressource externe d'où il vient (`{id, name}`).
export const entryOf = (console, rom, serverId = null, resource = null) => ({
    key: favoriteKey(console.id, rom.reference),
    consoleId: console.id,
    console: rom.console || "",
    reference: rom.reference,
    title: rom.title || rom.reference,
    sizeBytes: rom.sizeBytes || 0,
    status: statusOf(rom) || "untested",
    disk: serverId == null && !resource ? rom.disk || "" : "",
    peer: serverId,
    resource: resource ? resource.id : null,
    resourceName: resource ? resource.name : "",
    series: rom.series || "",
    source: serverId != null ? `peer:${serverId}` : resource ? `resource:${resource.id}` : rom.disk ? `disk:${rom.disk}` : "local",
});

// LE REFUS D'UN SERVEUR FÉDÉRÉ, d'après le statut de sa réponse : notre jeton refusé (403), le serveur muet (502, ou
// rien) — les mots de son interrupteur (`games.peer.<refus>`).
export const refusalOf = (status) => (status === 403 ? "denied" : status === 502 || status === 0 ? "offline" : null);

// LES JEUX D'UNE CONSOLE CHEZ UNE SOURCE, en jeux de la fiche (entryOf) : d'ici (loadHere, data.jsx : la bibliothèque
// et ses disques) ou d'un serveur fédéré (`serverId` : la copie de son listing) — `{ok, refusal, games}`. Mes favoris
// (account/MyFavorites.jsx) les lit ainsi, et rien d'autre.
export const readGames = (console, serverId, loadHere) => (serverId != null
    ? listRoms(console.id, { server: serverId }).then((answer) => ({
        ok: answer.ok,
        refusal: answer.ok ? null : refusalOf(answer.status),
        games: answer.ok ? (answer.data || []).map((rom) => entryOf(console, rom, serverId)) : [],
    }))
    : loadHere(console.id).then((result) => ({ ok: result.ok, refusal: null, games: (result.roms || []).map((rom) => entryOf(console, rom)) })));

// LES JEUX D'UNE CONSOLE QU'UNE RESSOURCE EXTERNE PORTE (`resource` : `{id, name}`), en jeux de la fiche.
export const readResourceGames = (console, resource) => listRoms(console.id, { resource: resource.id }).then((answer) => ({
    ok: answer.ok,
    refusal: null,
    games: answer.ok ? (answer.data || []).map((rom) => entryOf(console, rom, null, resource)) : [],
}));

// POURQUOI UN TÉLÉCHARGEMENT NE PART PAS : « pas encore sur cet appareil », un jeu sans métadonnées (`no_metadata`,
// déjà dit dans la langue de la page : kernelErrors), le refus du serveur fédéré du jeu, sinon l'échec.
export const downloadRefusalOf = (answer, game, server, t) => {
    if (answer.errorCode) {
        return answer.errorMessage;
    }

    if (game.peer != null && answer.status === 403) {
        return t("catalog.download.denied", { server });
    }

    if (game.peer != null && answer.status === 404) {
        return t("catalog.download.notLent", { server });
    }

    if (game.peer != null && (answer.status === 502 || answer.status === 0)) {
        return t("catalog.download.unreachable", { server });
    }

    return t("catalog.download.failed");
};

// OÙ SONT SES SAUVEGARDES (Mes sauvegardes, MySaves.jsx) : la page du jeu chez sa source — ici, ou chez son serveur
// fédéré, sous notre compte de là-bas (là où ses parties se jouent). Les emplacements du rétro par sa référence (chez son
// serveur, la sienne là-bas), ce que le jeu a sauvegardé lui-même par la règle de sa fiche (libs/saves.js). `{path, help}`
// quand il en a, `{reason}` sinon (la ligne est grisée, sa raison dessous) ; undefined tant qu'on ne sait pas.
export function useSavesLink(console, game, metadata) {
    const { t } = useTranslation();
    const { servers } = useData();
    const peer = game.peer != null ? (servers || []).find((entry) => String(entry.id) === String(game.peer)) || null : null;
    const federation = useFederationSession(peer ? peer.id : null);
    const [found, setFound] = useState(undefined);
    const retro = console.method === "retrogaming";
    const consoleId = homeOf(game, console.id);
    const gameId = retro ? null : metadata?.gameId || null;
    const reference = referenceThere(game.reference);
    const host = useMemo(() => (peer && federation.session ? { origin: peerOrigin(peer, federation.session), token: federation.session.token } : null), [peer, federation.session]);
    const ready = (game.peer == null || Boolean(host)) && (retro || metadata !== undefined);

    useEffect(() => {
        if (!ready) {
            return undefined;
        }
        let cancelled = false;
        const serverId = peer ? peer.id : null;
        Promise.all([retro ? listUserStates("", host) : null, listStreamexSaves("", host)]).then(([states, answer]) => {
            if (cancelled) {
                return;
            }

            if (!answer.ok || states?.ok === false) {
                setFound({ failed: true });

                return;
            }
            const { save, disk, unread } = ownSaveOf(answer.data, { consoleId, references: [reference], gameId });

            if (retro) {
                const has = save || (states.data || []).some((slot) => slot.consoleId === consoleId && slot.reference === reference);
                setFound({ path: has ? savesPathOf({ serverId, consoleId, reference }) : null });

                return;
            }
            const kept = save || disk;
            setFound({ path: kept ? savesPathOf({ serverId, consoleId, gameId: kept.id }) : null, disk: Boolean(disk), unread });
        });

        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ready, host, consoleId, reference, gameId]);

    const server = peer ? { name: serverName(servers, peer.id) } : null;

    if (game.peer != null && !peer) {
        return { reason: t("favorites.gone.server") };
    }

    if (peer && !federation.loading && !federation.session) {
        return { reason: refusalText(t, federation.code, server) };
    }

    if (!ready || found === undefined) {
        return undefined;
    }

    if (found.failed) {
        return { reason: t("catalog.saves.unreadable") };
    }

    if (found.path) {
        return { path: found.path, help: found.disk ? t("catalog.saves.xbox") : server ? t("catalog.saves.at", { server: server.name }) : t("catalog.saves.here") };
    }

    return { reason: found.unread ? t("catalog.saves.unread") : server ? t("catalog.saves.noneAt", { server: server.name }) : t("catalog.saves.none") };
}

// TÉLÉCHARGER LE JEU OU SES MÉTADONNÉES, PAR LE NAVIGATEUR, ÉCRIT UNE FOIS : la fiche d'un favori (GameSheet) et celle
// d'un jeu de la bibliothèque (GearPanel, screens/library/GameSettings.jsx ; le porteur, 2026-12-21 : « on va le rajouter
// dans la fiche du jeu (GameDetail) directement »). Le ticket, puis l'adresse qu'il suit (browserDownload) — au
// téléphone, Chrome, qui le dit. NI DANS LA CONSOLE DE GAMEFLEX OS NI À GAMEFLEX FE, qui n'ont pas de navigateur (#865,
// libs/capabilities.js). `game` : le jeu, sa référence, sa taille, son serveur fédéré ; `origin` : d'où il vient.
export function GameDownloadSection({ console, game, origin }) {
    const { t } = useTranslation();
    const { capabilities } = useData();
    const [pending, setPending] = useState(null);

    if (CLIENT || can(capabilities, "consoleWindow")) {
        return null;
    }
    const download = async (which, mint, address) => {
        setPending(which);
        const answer = await mint(console.id, game.reference);
        const ticket = answer.ok ? answer.data?.ticket : null;

        if (!ticket) {
            setPending(null);
            toast(downloadRefusalOf(answer, game, origin, t), "danger");

            return;
        }
        const handed = await browserDownload(address(ticket), capabilities);
        setPending(null);

        if (handed) {
            toast(t("catalog.download.inBrowser"), "info");
        }
    };

    return (
        <Section title={t("catalog.download.title")} help={t("catalog.download.help")} sense="play">
            <Rows>
                <NavRow id="cg-download-game" label={t("catalog.download.game")}
                    help={[formatSize(game.sizeBytes), game.peer != null ? origin : null].filter(Boolean)}
                    pending={pending === "game"} opens="download" onOpen={() => download("game", downloadTicket, ticketDownloadUrl)} />
                <NavRow id="cg-download-metadata" label={t("catalog.download.metadata")} help={t("catalog.download.metadataHelp")}
                    pending={pending === "metadata"} opens="download" onOpen={() => download("metadata", metadataArchiveTicket, metadataArchiveUrl)} />
            </Rows>
        </Section>
    );
}

// SA FICHE : ses images, ses détails, puis TÉLÉCHARGER, par le navigateur, le jeu ou ses métadonnées — les sections d'un jeu, celles des
// jeux d'une console (admin/consoles/games/Game.jsx ; le porteur, 2026-11-25 : « les sections dépendent du fait qu'on est dans
// catalogue/jeux ou consoles/jeux »).
export function GameSheet({ console, game }) {
    const { t } = useTranslation();
    const { servers } = useData();
    const source = romSource(game);
    const metadata = useGameMetadata(console.id, game.reference, source);
    const failure = metadata === null && game.peer != null ? gameMetadataStatus(console.id, game.reference, source) : null;
    const origin = originOf(game, servers, t);

    return (
        <>
            <GameImages consoleId={console.id} reference={game.reference} game={source} />
            <Section title={t("details")} help={t("gameAdmin.sections.detailsHelp")} sense="info">
                <GameFacts facts={{ console: console.name, origin, status: game.status, series: game.series, sizeBytes: game.sizeBytes }}
                    metadata={metadata} refusal={failure !== null ? sheetRefusalOf(failure, origin, t) : null} sources={sourcesOf(metadata)} />
            </Section>
            <GameDownloadSection console={console} game={game} origin={origin} />
            <GuideSection guides={[["library", "keep-favorites"], ["storage", "my-saves"]]} />
        </>
    );
}
