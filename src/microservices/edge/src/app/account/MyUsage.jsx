// Route : /account/myusage (les serveurs où l'on a joué, `MyUsage`) ; ce fichier tient aussi ce que les pages des données
// d'utilisation partagent, les miennes et celles de l'administration (admin/Usage.jsx, admin/members/Usage.jsx).
//
// LES DONNÉES D'UTILISATION (chantier 109, `#989` ; le porteur, 2026-12-24 : « un dashboard où on retrouve toutes les
// données d'utilisation d'un joueur et le serveur en entier » ; le temps passé sur un jeu, son heure de début et de fin,
// les Mo et Go consommés, le nombre de jeux joués avec leur nom, les consoles les plus jouées). Ce que l'historique des
// parties dit (usage.go du service des comptes), sur une période : le total, les consoles, les jeux, et les parties une à
// une. LES NOMBRES D'ABORD, LEUR DESSIN ENSUITE (la charte des bandes, « Chiffres et graphique », 2026-12-29) : les trois grands
// nombres, le temps de jeu en colonnes, la part de chaque console ; puis les listes.
//
// UNE PARTIE CHEZ UN SERVEUR AMI COMPTE CHEZ LUI (le porteur, 2026-12-25 : « Ça compte sur le serveur fédéré et du coup
// le serveur fédéré renvoie aussi ces données là ») : on choisit d'abord le serveur, comme dans Mes sauvegardes : ce
// serveur (`here`), ou un serveur fédéré (`server-<id>`), lu avec mon compte de là-bas (PeerGate).
//
//   /account/myusage                     les serveurs
//   …/<source>                           leurs données : la période, le total, les consoles, les jeux
//   …/<source>/sessions                  les parties une à une
import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useLocation, useParams } from "react-router-dom";
import { Columns } from "../bricks/Columns.jsx";
import { DateRangeRow } from "../bricks/DateRangeRow.jsx";
import { Figures } from "../bricks/Figures.jsx";
import { InfoRow } from "../bricks/InfoRow.jsx";
import { ItemRow } from "../bricks/ItemRow.jsx";
import { Listing, matching, useListSearch } from "../bricks/Listing.jsx";
import NavRow from "../bricks/NavRow.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { Section } from "../bricks/Section.jsx";
import { ShareRow } from "../bricks/ShareRow.jsx";
import { usageColumns } from "../libs/usage-columns.js";
import { myUsage } from "../libs/api.js";
import { peerOrigin, useFederationSession } from "../libs/federation.js";
import { clock, counted, dateTime, day, formatSize, playTime, sizeOrZero, timeOf } from "../libs/format.js";
import { pill } from "../bricks/Pill.jsx";
import { PlaceholderRow } from "../bricks/PlaceholderRow.jsx";
import { KnownGameCover } from "../screens/library/HeroArt.jsx";
import { toast } from "../shell/Toasts.jsx";
import SettingsPage, { NotFound, useQueryState, useSettingsNavigation } from "../settings/SettingsPage.jsx";
import { PeerGate, useConsoleName, useExploredSource, usePeers } from "./MySaves.jsx";

// La racine en toutes lettres, comme celle de Mes sauvegardes (l'import circulaire SettingsPage → routes → ici).
export const USAGE = "/account/myusage";
export const HERE = "here";
export const usageSourcePath = (slug) => `${USAGE}/${encodeURIComponent(slug)}`;

// LA PÉRIODE, dans l'adresse (`?from=`, `?to=`, deux jours AAAA-MM-JJ, le dernier compris ; le porteur, 2026-12-26 :
// « Remplace la période par skeleton Calendar/Date ») : sans jour choisi, toutes les parties. Elle suit les pages qu'on
// ouvre d'ici (withPeriod). `key` : ce qui fait relire les données.
export function usePeriod() {
    const [read, update] = useQueryState({ from: "", to: "" });
    const period = { from: read("from"), to: read("to") };

    return [{ ...period, key: `${period.from}|${period.to}` }, (from, to) => update({ from, to, page: null })];
}

// L'adresse d'une page qu'on ouvre d'ici, avec la même période (la recherche et la page d'une liste restent à la liste).
export const withPeriod = (path, location) => {
    const params = new URLSearchParams(location.search);
    const query = new URLSearchParams(["from", "to"].filter((name) => params.get(name)).map((name) => [name, params.get(name)])).toString();

    return `${path}${query ? `?${query}` : ""}`;
};

// CE QUE DIT L'HISTORIQUE, lu par `load()` : undefined tant qu'il se lit, null s'il ne s'est pas lu (le toast dit
// pourquoi). `key` : ce qui le fait relire (la période, le compte, le serveur) ; `refresh` après un effacement.
// `outdated` : un serveur fédéré qui ne connaît pas la route (une version d'avant le chantier 109 : elle n'existe pas
// chez lui, ou il ne l'ouvre pas aux autres pages), que la page dit au lieu d'un toast.
const OUTDATED = new Set([0, 404]);
export function useUsage(load, key, federated = false) {
    const { t } = useTranslation();
    const [usage, setUsage] = useState(undefined);
    const [outdated, setOutdated] = useState(false);
    const [round, setRound] = useState(0);

    useEffect(() => {
        let cancelled = false;
        setUsage(undefined);
        setOutdated(false);

        if (!load) {
            return undefined;
        }
        load().then((answer) => {
            if (cancelled) {
                return;
            }

            const old = !answer.ok && federated && OUTDATED.has(answer.status);

            if (!answer.ok && !old) {
                toast(answer.detail || t("settings.loadFailed"), "danger");
            }
            setOutdated(old);
            setUsage(answer.ok ? answer.item : null);
        });

        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key, round, Boolean(load)]);

    return [usage, () => setRound((value) => value + 1), outdated];
}

// LES DONNÉES REÇUES, en Mo et Go (formatSize) : rien de mesuré se dit, plutôt qu'un zéro qui mentirait. Une partie dit
// si elle a été mesurée (`null` : non) ; une somme non.
export const receivedOf = (bytes, t) => (bytes ? formatSize(bytes) : t("usage.unmeasured"));
const sessionReceived = (bytes, t) => (bytes == null ? t("usage.unmeasured") : sizeOrZero(bytes));

// LA PÉRIODE, sa section : les deux calendriers de Skeleton (DateRangeRow, celui des Journaux), qui relisent la page
// aussitôt.
export function UsagePeriod({ period, onChange }) {
    const { t } = useTranslation();

    return (
        <Section title={t("usage.periodTitle")} help={t("usage.periodHelp")} sense="modify">
            <Rows>
                <DateRangeRow id="usage-dates" from={period.from} to={period.to} onChange={onChange} />
            </Rows>
        </Section>
    );
}

// LE TOTAL : en grand, le temps de jeu, les parties et les jeux ; puis, parmi elles, celles qu'on a rejointes, à côté celles qu'on
// a regardées (`#930`), les consoles, les joueurs (le serveur), et les données reçues, avec combien de parties les ont mesurées quand ce
// ne sont pas toutes. CE QUE LE SERVEUR NE RETIENT PAS SE DIT (`kept`), au lieu d'un zéro qui mentirait.
export function UsageTotals({ usage, help }) {
    const { t, i18n } = useTranslation();
    const totals = usage?.totals || {};
    const kept = usage?.kept || {};
    const partly = totals.sessions > 0 && totals.measured < totals.sessions;
    const value = (name, amount, shown) => (!usage ? "…" : !amount && kept[name] === false ? t("usage.notKept") : shown());
    const share = (name, part) => value(name, part?.sessions, () => (part?.sessions ? [counted(t, "plays", part.sessions), clock(part.seconds)] : counted(t, "plays", 0)));
    const silent = usage && !totals.sessions && kept.played === false;
    const figure = (name, amount) => ({ label: t(`usage.${name}`), value: usage ? amount : "…" });

    return (
        <Section title={t("usage.totalTitle")} help={help} sense="info">
            {!silent && <Figures figures={[figure("time", playTime(totals.seconds)), figure("plays", Number(totals.sessions).toLocaleString(i18n.language)),
                figure("games", Number(totals.games).toLocaleString(i18n.language))]} />}
            <Rows>
                {silent && <InfoRow label={t("usage.plays")} value={t("usage.notKept")} />}
                <InfoRow label={t("usage.joined")} value={share("joined", totals.joined)} />
                <InfoRow label={t("usage.watched")} value={share("watched", totals.watched)} />
                <InfoRow label={t("usage.consoles")} value={usage ? counted(t, "consoles", totals.consoles) : "…"} />
                {usage?.members && <InfoRow label={t("usage.players")} value={counted(t, "players", totals.players || 0)} />}
                <InfoRow label={t("usage.received")} value={value("received", totals.bytes, () => receivedOf(totals.bytes, t))}
                    help={partly && totals.measured > 0 ? t("usage.measuredOn", { measured: totals.measured, count: totals.sessions }) : null} />
            </Rows>
        </Section>
    );
}

// LE TEMPS DE JEU DANS LE TEMPS, en colonnes (libs/usage-columns.js). Sans partie sur la période, ou chez un serveur d'une version
// qui ne le donne pas heure par heure, rien.
export function UsageTime({ usage, period }) {
    const { t, i18n } = useTranslation();
    const drawn = useMemo(() => usageColumns(usage?.hours, period, i18n.language), [usage, period.key, i18n.language]); // eslint-disable-line react-hooks/exhaustive-deps

    return drawn && (
        <Section title={t(`usage.by.${drawn.unit}`)} help={t("usage.byHelp")} sense="play">
            <Columns id="usage-time" columns={drawn.columns} ticks={drawn.ticks} top={drawn.top} />
        </Section>
    );
}

// LES CONSOLES, la plus jouée d'abord : son temps de jeu et sa part, ses parties, ses données reçues.
export function UsageConsoles({ usage }) {
    const { t } = useTranslation();
    const consoleName = useConsoleName();
    const consoles = usage?.consoles || [];

    return (
        <Section title={t("usage.consolesTitle")} help={t("usage.consolesHelp")} sense="play">
            <Rows>
                {consoles.length === 0 && <InfoRow label={t("usage.consolesTitle")} value={usage ? t("usage.none") : "…"} />}
                {consoles.map((entry) => (
                    <ShareRow key={entry.console_id} label={consoleName(entry.console_id)} value={playTime(entry.seconds)} share={entry.seconds / (consoles[0].seconds || 1)}
                        help={[counted(t, "plays", entry.sessions), receivedOf(entry.bytes, t)]} />
                ))}
            </Rows>
        </Section>
    );
}

// LA LIGNE D'UN JEU : sa console, son temps de jeu, ses parties, ses données reçues ; dessous, sa dernière partie (une date
// seule ne dirait pas laquelle).
const gameValue = (game, consoleName, t) => [consoleName(game.console_id), clock(game.seconds), counted(t, "plays", game.sessions), receivedOf(game.bytes, t)];

// LES JEUX, le plus joué d'abord, leur pochette devant : la liste de toute liste (Listing), cherchée par le titre (`?q=`), une page à la fois
// (`?page=`). `server` : le serveur fédéré où ils se jouent, son identifiant.
export function UsageGames({ usage, server = null }) {
    const { t, i18n } = useTranslation();
    const consoleName = useConsoleName();
    const [read, update] = useQueryState({ q: "", page: "1" });
    const games = usage?.games || [];
    const matches = matching(read("q"));
    const shown = games.filter((game) => matches(game.title || game.reference, consoleName(game.console_id)));

    return (
        <Section title={t("usage.gamesTitle")} help={t("usage.gamesHelp")} sense="play">
            <Listing items={shown} overall={games.length} loading={usage === undefined} search={read("q")} onSearch={(q) => update({ q, page: null })}
                placeholder={t("usage.gamesSearch")} searchKey="usage-search" empty={t("usage.none")} page={read("page")} onPage={(page) => update({ page })}
                placeholderRow={() => <PlaceholderRow lead="cover" />}
                render={(game) => (
                    <ItemRow key={`${game.console_id}/${game.reference}`} label={game.title || game.reference}
                        lead={<KnownGameCover consoleId={game.console_id} reference={game.reference} server={server} />}
                        value={gameValue(game, consoleName, t)} help={game.last_played ? t("usage.lastPlayed", { at: dateTime(game.last_played, i18n.language) }) : null} />
                )} />
        </Section>
    );
}

// LE DÉBUT ET LA FIN D'UNE PARTIE, en une phrase : le même jour, son heure de début et de fin ; en cours ; sans fin connue
// (une page fermée sans le dire, que le kernel a fermée à son début) ; sinon du jour au jour.
export function sessionSpan(session, t, language) {
    const start = session.started_at;
    const end = session.ended_at;

    if (!end) {
        return t("usage.spanRunning", { start: dateTime(start, language) });
    }

    if (end === start) {
        return t("usage.spanUnknown", { start: dateTime(start, language) });
    }

    return day(start, language) === day(end, language)
        ? t("usage.spanDay", { day: day(start, language), start: timeOf(start, language), end: timeOf(end, language) })
        : t("usage.spanDays", { start: dateTime(start, language), end: dateTime(end, language) });
}

// LES PARTIES UNE À UNE, la plus récente d'abord (les cent dernières de la période) : son jeu, sa console, rejointe ou
// regardée quand ce n'est pas la sienne, son temps, ses données reçues, et son début et sa fin ; cherchées par le titre
// (`?q=`), une page à la fois (`?page=`). `server` : comme pour les jeux.
const ROLES = { player: "usage.joinedOne", spectator: "usage.watchedOne" };
export function UsageSessions({ usage, server = null }) {
    const { t, i18n } = useTranslation();
    const consoleName = useConsoleName();
    const [read, update] = useQueryState({ q: "", page: "1" });
    const sessions = usage?.sessions || [];
    const matches = matching(read("q"));
    const shown = sessions.filter((session) => matches(session.title || session.reference, consoleName(session.console_id)));

    return (
        <Section title={t("usage.sessionsTitle")} help={t("usage.sessionsHelp")} sense="info">
            <Listing items={shown} overall={sessions.length} loading={usage === undefined} search={read("q")} onSearch={(q) => update({ q, page: null })}
                placeholder={t("usage.gamesSearch")} searchKey="usage-search" empty={t("usage.none")} page={read("page")} onPage={(page) => update({ page })}
                placeholderRow={() => <PlaceholderRow lead="cover" />}
                render={(session) => (
                    <ItemRow key={session.id} label={session.title || session.reference}
                        lead={<KnownGameCover consoleId={session.console_id} reference={session.reference} server={server} />}
                        value={[consoleName(session.console_id), ROLES[session.role] ? t(ROLES[session.role]) : null,
                            session.ended_at ? clock(session.seconds) : pill(t("usage.running"), "success"), sessionReceived(session.bytes, t)]}
                        help={sessionSpan(session, t, i18n.language)} />
                )} />
        </Section>
    );
}

// « Les parties », sous « Plus » : la page des parties une à une, la période gardée (la recherche et la page des jeux
// restent aux jeux).
export function SessionsRow({ id = "usage-sessions" }) {
    const { t } = useTranslation();
    const { open } = useSettingsNavigation();
    const location = useLocation();

    return (
        <Section title={t("more")} help={t("usage.moreHelp")} sense="play">
            <Rows>
                <NavRow id={id} label={t("usage.sessionsTitle")} help={t("usage.sessionsRowHelp")}
                    onOpen={() => open(withPeriod(`${location.pathname}/sessions`, location), id)} />
            </Rows>
        </Section>
    );
}

// OÙ L'ON REGARDE, d'après le segment de l'adresse (`:source`) : ce serveur, ou un serveur fédéré avec mon compte de
// là-bas (`host`, nul tant qu'il n'a pas de session). `known` : faux pour un segment qui ne désigne rien.
export function useUsagePlace() {
    const { t } = useTranslation();
    const peers = usePeers();
    const { source: slug } = useParams();
    const match = /^server-(.+)$/.exec(slug || "");
    const peer = match ? peers.find((entry) => String(entry.id) === match[1]) || null : null;
    const federation = useFederationSession(peer ? peer.id : null);
    const host = useMemo(() => (peer && federation.session ? { origin: peerOrigin(peer, federation.session), token: federation.session.token } : null), [peer, federation.session]);
    const base = usageSourcePath(slug);
    const name = slug === HERE ? t("usage.here") : peer?.name || (match ? t("consoles.serverNamed", { id: match[1] }) : slug || "");

    return { known: slug === HERE || Boolean(match), here: slug === HERE, wantsPeer: Boolean(match), peer, federation, host, base, name, levels: { [base]: name } };
}

// Mes données chez cet endroit, pour la période : d'ici, ou chez le serveur fédéré une fois sa session là.
export function useMyUsage(place, period) {
    const ready = place.here || Boolean(place.host);

    return useUsage(ready ? () => myUsage(period, place.here ? null : place.host) : null, `${place.base}|${period.key}|${place.host?.origin || ""}`, !place.here);
}

// Une page d'un endroit : rien pour un segment qui ne désigne rien, la porte d'un serveur fédéré, puis ce qu'elle montre ;
// un serveur fédéré d'une version qui n'a pas ces données le dit (`outdated`).
export function UsagePlaceBody({ place, outdated = false, children }) {
    const { t } = useTranslation();

    if (!place.known) {
        return <NotFound />;
    }

    if (outdated) {
        return <Section title={t("federation.outdatedTitle")} help={t("usage.peerOutdated", { server: place.name })} />;
    }

    return place.wantsPeer ? <PeerGate place={place}>{place.host && children}</PeerGate> : children;
}

// Route : /account/myusage : LES SERVEURS, celui-ci, puis les serveurs fédérés, un seul listing. Sous le code d'un serveur
// exploré, la page de ce serveur à la place (useExploredSource, comme Mes sauvegardes).
export default function MyUsage() {
    const explored = useExploredSource();

    return explored ? <Navigate to={usageSourcePath(explored)} replace /> : <UsageSources />;
}

function UsageSources() {
    const { t } = useTranslation();
    const { open } = useSettingsNavigation();
    const peers = usePeers();
    const [read, update] = useQueryState({ page: "1" });
    const places = useListSearch(peers, (peer) => peer.name);
    const opener = (slug) => () => open(usageSourcePath(slug), `usage-${slug}`);

    return (
        <SettingsPage title={t("settings.items.myUsage.label")}>
            <Section title={t("usage.hereTitle")} help={t("usage.hereHelp")} sense="play">
                <Rows>
                    <NavRow id={`usage-${HERE}`} label={t("usage.here")} help={t("usage.hereRowHelp")} onOpen={opener(HERE)} />
                </Rows>
            </Section>
            <Section title={t("usage.serversTitle")} help={t("usage.serversHelp")} sense="modify">
                <Listing items={places.found} page={read("page")} onPage={(page) => update({ page })} search={places.search}
                    onSearch={(q) => { places.onSearch(q); update({ page: null }); }} placeholder={t("usage.serversSearch")} searchKey="usage-servers-search"
                    empty={t("usage.noServers")}
                    render={(peer) => (
                        <NavRow key={peer.id} id={`usage-server-${peer.id}`} label={peer.name} help={t("usage.serverRowHelp")}
                            onOpen={opener(`server-${peer.id}`)} />
                    )} />
            </Section>
        </SettingsPage>
    );
}
