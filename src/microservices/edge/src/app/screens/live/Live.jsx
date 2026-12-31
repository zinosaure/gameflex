import React, { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router-dom";
import { SessionStream } from "../../engine/stream/shared/SessionStream.jsx";
import { readToken, romSource } from "../../libs/api.js";
import { brandName } from "../../libs/capabilities.js";
import { federatedId, isOwnSession, useAuth, useData } from "../../libs/data.jsx";
import { CLIENT } from "../../libs/client.js";
import { useDownloadNotices } from "../../libs/downloads.js";
import { federatedHostOf, parseFederatedId } from "../../libs/federated-host.js";
import { needsFederatedSignIn, unusableNotice, unusableServer, useFederationSession } from "../../libs/federation.js";
import { counted, fact, formatDuration, since, spaceText } from "../../libs/format.js";
import { probeGameImage } from "../../libs/images.js";
import { focusElement, useScreenInput } from "../../libs/input.js";
import { useOnScreen } from "../../libs/on-screen.js";
import { playPath, sessionGame, stopSession } from "../../libs/play.js";
import { currentPath } from "../../libs/server-route.js";
import { useFederatedSessions } from "../../libs/session-pool.js";
import { useNames } from "../../libs/display-names.js";
import { useLowSpace } from "../../libs/low-space.js";
import { useRecentGames } from "../../libs/recent-games.js";
import { gameScreenPath, lastFamilyPath, rememberTab } from "../../libs/tabs.js";
import { ICON_BUTTON, useButton } from "../../libs/ui.js";
import { hash, randomFrom, splitTitle } from "../../libs/visuals.js";
import { CardText, GameArt, GameCard, GhostCard } from "../../bricks/Cards.jsx";
import { DownloadRow } from "../../bricks/DownloadRow.jsx";
import { EmptyState } from "../../bricks/EmptyState.jsx";
import { ItemRow } from "../../bricks/ItemRow.jsx";
import NavRow from "../../bricks/NavRow.jsx";
import { RecentNotices, RequestRow } from "../../bricks/RecentNotices.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { Slides } from "../../bricks/Slides.jsx";
import { useConfirm } from "../../bricks/use-confirm.jsx";
import { SEPARATOR } from "../../globals/subtitles.jsx";
import { favoriteKey } from "../../libs/favorites.js";
import { federatedAccountPath } from "../../account/GameflexFe.jsx";
import { favoritePath, noFavoriteText, problemOf, titleOf, useFavoriteGames, useFavoriteList } from "../../account/MyFavorites.jsx";
import { firstCommand } from "../../settings/SettingsPage.jsx";
import { Page } from "../../shell/Page.jsx";
import { toast } from "../../shell/Toasts.jsx";

const NO_SESSIONS = [];

// EN DIRECT, derrière le nom dans la barre du haut (Start y ramène) : une page d'où l'on part (shell/Page.jsx, `home`), sa bande
// verte. TOUT CE QUI A UNE IMAGE Y EST UNE CARTE, sur une file qui défile (la charte des bandes, 2026-12-29 ; bricks/Slides.jsx,
// Cards.jsx). Dans cet ordre (le porteur, 2026-11-14 : « Il faut qu'on ait en premier ma session et les lives en cours […] Côté
// notifications et download, on mets par défaut aussi des placeholders. Mais c'est plus bas. ») :
//   1. MA PARTIE EN COURS, quand vous en avez une : sa vidéo, depuis quand on joue, le temps restant avant l'arrêt pour
//      inactivité ; « Y retourner » rouvre la page de jeu pour y jouer ; l'arrêt, un bouton à icône rouge, l'arrête pour tout le
//      monde après UNE question. Pas le choix de « Éteindre la console » : on n'est pas dans la partie, il n'y a rien à quitter ;
//   2. EN DIRECT, les parties des autres : Regarder toujours, Rejoindre quand il reste une manette ; un administrateur peut
//      arrêter la partie d'un autre, après DEUX questions (useConfirm, `then`), la seconde disant qui sera coupé et ce qui est
//      perdu. Le kernel le permet (mayEndSession, la file de la partie : ByAdmin). Personne d'autre ne joue : la ligne d'une
//      liste vide ;
//      CHEZ UN SERVEUR EXPLORÉ, SES PARTIES (useFederatedSessions), avec son nom : elles se regardent et se rejoignent chez lui,
//      sous notre compte de là-bas, et la nôtre s'y arrête ; nos droits d'administrateur s'arrêtent à nos parties ;
//   3. À DÉCOUVRIR, seulement quand rien ne tourne (le porteur : « Seulement quand il n'y a rien en cours que affiche des images
//      de jeux random ») : cinq jeux de la bibliothèque, les mêmes tout un jour ;
//   4. MES DERNIERS JEUX (chantier 111, `#1039`), PUIS MES FAVORIS (le porteur, 2026-11-16) : ceux du compte — chez un serveur
//      exploré, ceux de mon compte de là-bas (libs/favorites.js) —, lus chez leur source comme Mon compte › Mes favoris les lit ;
//      une carte mène à la fiche du jeu dans la bibliothèque — un favori dont le jeu n'est plus là, à sa page dans Mes favoris,
//      qui dit pourquoi et permet de le retirer ;
//   5. LES NOTIFICATIONS : les invitations reçues, et LES TÉLÉCHARGEMENTS de ce compte (libs/downloads.js), leur progression et
//      leur rang ; une liste vide garde sa ligne.
// UNE PARTIE SE MONTRE PAR SA VIDÉO, MUETTE (le porteur, 2026-11-14 : « On voit les images des sessions sans sons ») :
// SessionStream en spectateur sans compte, le plus petit flux, sur l'image du jeu tant que la vidéo n'est pas là. Toucher
// l'image d'une partie ne fait rien, seul un bouton agit.

// UNE CARTE DE PARTIE : son image, « EN DIRECT » posé dessus, son titre et ce qu'on en sait au bas de l'image ; ses gestes
// dessous. `lines` : ses renseignements, ligne par ligne, chacune ses morceaux.
function LiveCard({ boxRef, art, badge, title, lines, actions }) {
    return (
        <div ref={boxRef}>
            <div className="gf-card gf-card-live">
                {art}
                <span className="gf-card-mark">{badge}</span>
                <CardText title={title} detail={lines.map((line) => line.filter(Boolean).join(` ${SEPARATOR} `)).filter(Boolean)} />
            </div>
            <div className="gf-card-gestures">{actions}</div>
        </div>
    );
}

// L'IMAGE D'UNE PARTIE : SA VIDÉO, MUETTE — SessionStream, le flux de la partie (`childSessionId` : le nom que lui donne son
// hôte, `device-session` sur un téléphone), sans compte ni manette, sur le plus petit palier de la partie (`lowest`, chantier
// 58 : « la vignette du live s'est toujours le plus petit flux »), qui réessaie tant qu'il est là. Dessous, l'image du jeu, que
// la vidéo couvre dès sa première image ; elle remplit la carte, une image 4:3 perd un peu de son haut et de son bas. `live` à faux (une carte hors de vue) :
// l'image seule, aucun flux ouvert.
// UNE PARTIE D'AILLEURS SE REGARDE CHEZ ELLE (`host`, useFederatedHost) : sa passerelle la connaît sous l'identifiant
// que son hôte lui donne, sans notre préfixe ; tant que l'hôte n'est pas résolu, l'image seule.
function SessionArt({ session, title, live, host = null }) {
    const [picture, setPicture] = useState(false);
    const gatewayProps = useMemo(() => ({ onFirstPicture: () => setPicture(true) }), []);
    const streamId = session.childSessionId || session.id;
    const federated = parseFederatedId(streamId);
    const streamHost = useMemo(() => (host ? { origin: host.link, token: host.token } : null), [host]);

    useEffect(() => {
        if (!live) {
            setPicture(false);
        }
    }, [live]);

    return (
        <>
            <GameArt consoleId={session.consoleId} reference={session.reference || session.romReference} source={romSource(session)} title={title} width={1280} />
            {live && (!federated || streamHost) && (
                <span className={`gf-card-art live-video ${picture ? "" : "gf-waiting"}`}>
                    <SessionStream sessionId={federated ? federated.id : streamId} host={streamHost} maxAttempts={null} fillHeight muted quality="lowest" preview
                        gatewayProps={gatewayProps} />
                </span>
            )}
        </>
    );
}

// L'HÔTE D'UNE PARTIE D'AILLEURS (`srv<id>:…`), résolu par notre kernel (federatedHostOf) : son adresse, le jeton de
// notre compte de là-bas, l'identifiant qu'il lui donne. Nul pour une partie d'ici, et le temps de le résoudre.
function useFederatedHost(sessionId) {
    const [host, setHost] = useState(null);

    useEffect(() => {
        if (!parseFederatedId(sessionId)) {
            setHost(null);

            return undefined;
        }
        let cancelled = false;
        federatedHostOf(sessionId).then((found) => {
            if (!cancelled) {
                setHost(found);
            }
        });

        return () => {
            cancelled = true;
        };
    }, [sessionId]);

    return host;
}

// La page de jeu du launcher (Play.jsx) : y jouer (`play`), ou y regarder ; partir ramène ici.
const usePlayOpener = (session) => {
    const navigate = useNavigate();
    const { consoles } = useData();

    return (play) => navigate(playPath(session.id, { play }), { state: { back: "/live", game: sessionGame(session, consoles || []) } });
};

// L'ARRÊT POUR TOUT LE MONDE : la commande `session.stop` du canal du kernel, qui juge (le propriétaire, ou un
// administrateur). Réussi, le sujet `sessions` retire la partie, et sa ligne ou sa carte part avec elle. Une partie
// d'ailleurs (`host`, useFederatedHost) s'arrête chez son hôte, sous son identifiant de là-bas. Rend `[stopping, stop]`.
function useStopSession(session, host) {
    const { t } = useTranslation();
    const [stopping, setStopping] = useState(false);

    const stop = async () => {
        setStopping(true);
        const answer = !parseFederatedId(session.id) ? await stopSession(session.platform, session.id, readToken())
            : host?.token ? await stopSession(session.platform, host.id, null, { origin: host.link, token: host.token })
                : { ok: false };

        if (!answer.ok) {
            setStopping(false);
            toast(answer.errorMessage || t("play.quit.stopFailed"), "danger");
        }
    };

    return [stopping, stop];
}

// LES PLACES D'UNE PARTIE : ses manettes (`padSlots`, une clé chacune), celle du propriétaire comprise — `openSlots` ne la compte
// pas, et une partie de quatre dont il est sorti disait « 0/3 ». Le kernel en nomme quatre au moins : `false`, la console n'a pas cette place
// (une partie à deux disait « 1/4 », `#1107`).
const seatsOf = (session) => session.maxPlayers || Object.values(session.padSlots || {}).filter((seat) => seat !== false).length
    || (session.playerCount ?? 0) + (session.openSlots ?? 0);

// L'heure qui avance, seconde par seconde : la durée d'une partie, son compte à rebours.
function useNow() {
    const [now, setNow] = useState(Date.now());

    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 1000);

        return () => clearInterval(timer);
    }, []);

    return now;
}

// UNE PARTIE : la mienne (`own`), ou celle d'un autre. `nameOf` : le nom affiché d'un compte, son identifiant sinon — celui
// d'une partie fédérée, demandé à son serveur : nos comptes ne sont pas les siens (#876). Sa vidéo s'ouvre quand sa carte se voit.
// LA MIENNE dit, quand personne n'y joue, à la place de « Vous jouez », le temps qui lui reste avant l'arrêt pour inactivité (idleSince +
// idleTimeout, servis par le kernel) : au début de sa ligne, un écran étroit ne le coupe pas.
function SessionCard({ session, own = false, consoleName, nameOf: localName }) {
    const { t, i18n } = useTranslation();
    const button = useButton();
    const { isAdmin } = useAuth();
    const confirm = useConfirm();
    const now = useNow();
    const card = useRef(null);
    const seen = useOnScreen(card, { share: 0.6 });
    const federated = Boolean(parseFederatedId(session.id));
    const host = useFederatedHost(session.id);
    const [stopping, stop] = useStopSession(session, host);
    const open = usePlayOpener(session);
    // Ses noms, chez son hôte (libs/display-names.js) : ses comptes ne sont pas les nôtres. Jamais demandés au nôtre en
    // attendant l'hôte : notre `gino` n'est pas le sien.
    const peer = useMemo(() => (host?.token ? { origin: host.link, token: host.token } : null), [host]);
    const peerNames = useNames(federated && peer ? [session.owner, ...(session.connectionPool || []).map((entry) => entry.username)] : [], peer);
    const nameOf = federated ? (username) => (peer && peerNames[username]) || username : localName;
    const seats = seatsOf(session);
    const players = counted(t, "playersOf", seats, { players: `${session.playerCount ?? 0}/${seats}` });
    const owner = nameOf(session.owner || "");
    // Le titre sans ses étiquettes (« (Europe) (En,Fr) »), comme l'engrenage d'un jeu.
    const title = splitTitle(session.title).main;
    // Rejoindre : une manette libre, et pas déjà la mienne (un autre onglet y joue) — « une partie, un joueur ».
    const canJoin = !own && session.me?.padSlot == null && session.openSlots > 0;
    const key = (name) => `lv-${name}-${session.id}`;
    const idle = own && session.idleSince && session.idleTimeout;
    const left = idle ? Math.max(0, session.idleTimeout - Math.floor((now - new Date(session.idleSince).getTime()) / 1000)) : 0;
    const time = `${String(Math.floor(left / 60)).padStart(2, "0")}:${String(left % 60).padStart(2, "0")}`;

    // QUI SERA COUPÉ : le propriétaire, puis les joueurs et les spectateurs que la partie connaît (`connectionPool`), par
    // leur nom. Les spectateurs sans compte ne sont pas comptés : une vignette muette d'En direct (celle-ci comprise) peut
    // en être un.
    const people = () => new Intl.ListFormat(i18n.language, { type: "conjunction" })
        .format([...new Set([session.owner, ...(session.connectionPool || []).map((entry) => entry.username)].filter((name) => name && name !== "anonymous"))].map(nameOf));

    const askStop = () => (own ? confirm({ title: t("live.stopTitle"), message: t("live.stopMessage", { title }), confirmLabel: t("live.stop"), danger: true, onConfirm: stop }) : confirm({
        title: t("live.stopOtherTitle"),
        message: t("live.stopOtherMessage", { owner, title }),
        confirmLabel: t("live.stopContinue"),
        then: { title: t("live.stopOtherSureTitle"), message: t("live.stopOtherSureMessage", { people: people(), title }), confirmLabel: t("live.stop"), danger: true, onConfirm: stop },
    }));

    // Des gestes : des boutons de texte, l'arrêt d'icône seule (la règle des boutons, bricks/), au bout.
    const actions = (
        <>
            {own ? <button type="button" className={button("main")} data-nav data-key={key("resume")} onClick={() => open(true)}>{t("live.return")}</button> : (
                <>
                    <button type="button" className={button(canJoin ? "other" : "main")} data-nav data-key={key("watch")} onClick={() => open(false)}>{t("live.watch")}</button>
                    {canJoin && <button type="button" className={button("main")} data-nav data-key={key("join")} onClick={() => open(true)}>{t("live.join")}</button>}
                </>
            )}
            {(own || (isAdmin && !federated)) && (
                <button type="button" className={`${ICON_BUTTON} ${button("danger")}`} data-nav data-key={key("stop")} disabled={stopping} aria-label={t("live.stop")}
                    title={t("live.stop")} onClick={askStop}>
                    {stopping ? <span className="spinner-border spinner-border-sm" role="status"></span> : <i className="bi bi-x-lg"></i>}
                </button>
            )}
        </>
    );

    return (
        <LiveCard boxRef={card} art={<SessionArt session={session} title={title} live={seen} host={host} />} badge={t("live.badge")} title={title} actions={actions}
            lines={[[idle ? t("live.idle", { time }) : own ? t("live.youPlay") : owner, players, session.source], [consoleName, formatDuration(session.startedAt, now)]]} />
    );
}

// LA VITRINE : CINQ JEUX DE LA BIBLIOTHÈQUE, LES MÊMES TOUT UN JOUR. Les consoles qui ont des jeux ici (rétro, Streamex)
// dans un ordre tiré du jour, puis, console après console, un jeu tiré au hasard (un premier disque ; les listes rangées
// par référence d'abord, le kernel ne les rend pas toujours dans le même ordre) — gardé s'il a un
// fond ou une jaquette (probeGameImage), un second essayé sinon. Un jeu par console tant qu'il y en a : cinq consoles
// différentes. Les mêmes jeux tout le jour : une image demandée une fois ne se redemande pas aux sources (le kernel la
// garde), et la vitrine ne fait pas récupérer les images de cinq jeux nouveaux à chaque retour sur l'accueil. Les listes
// sont celles de la Bibliothèque (loadHere), gardées pour elle. Les jeux arrivent un à un ; `done` quand c'est fini.
const SHOWCASE_SIZE = 5;
const SHOWCASE_CONSOLES = 12;
const SHOWCASE_TRIES = 2;
const showcases = new Map();

const pickSome = (list, count, random) => {
    const picked = new Set();

    while (picked.size < Math.min(count, list.length)) {
        picked.add(Math.floor(random() * list.length));
    }

    return [...picked].map((index) => list[index]);
};

const shuffled = (list, random) => {
    const copy = [...list];

    for (let index = copy.length - 1; index > 0; index--) {
        const other = Math.floor(random() * (index + 1));
        [copy[index], copy[other]] = [copy[other], copy[index]];
    }

    return copy;
};

async function pickShowcase(seed, consoles, loadHere, shownHere, onFound) {
    const random = randomFrom(hash(seed));
    const games = [];

    for (const entry of shuffled(consoles, random).slice(0, SHOWCASE_CONSOLES)) {
        if (games.length >= SHOWCASE_SIZE) {
            break;
        }
        // Les jeux de la bibliothèque : sans ceux d'un disque caché (shownHere, chantier 88).
        const roms = shownHere(await loadHere(entry.id));
        const firsts = roms.filter((item) => (item.disc || 1) === 1).sort((a, b) => (a.reference < b.reference ? -1 : a.reference > b.reference ? 1 : 0));

        for (const rom of pickSome(firsts, SHOWCASE_TRIES, random)) {
            const source = romSource(rom);

            if (await probeGameImage(entry.id, rom.reference, "background", 1280, source) || await probeGameImage(entry.id, rom.reference, "cover", 512, source)) {
                games.push({ key: `${entry.id}/${rom.reference}`, console: entry, rom });
                onFound([...games]);
                break;
            }
        }
    }

    return games;
}

function useShowcase(enabled) {
    const { consoles, countOf, loadHere, shownHere } = useData();
    const [state, setState] = useState({ games: [], done: false });
    const today = new Date();
    const eligible = (consoles || []).filter((entry) => (entry.method === "retrogaming" || entry.method === "streamex") && !entry.gamesOf && countOf(entry.id) > 0)
        .sort((a, b) => (a.id < b.id ? -1 : 1));
    const seed = `${today.getFullYear()}-${today.getMonth() + 1}-${today.getDate()}|${eligible.map((entry) => entry.id).join(",")}`;

    useEffect(() => {
        if (!enabled) {
            return undefined;
        }

        if (showcases.has(seed)) {
            setState(showcases.get(seed));

            return undefined;
        }
        let cancelled = false;
        setState({ games: [], done: false });
        pickShowcase(seed, eligible, loadHere, shownHere, (games) => !cancelled && setState({ games, done: false })).then((games) => {
            showcases.set(seed, { games, done: true });

            if (!cancelled) {
                setState({ games, done: true });
            }
        });

        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [enabled, seed]);

    return state;
}

// À DÉCOUVRIR : la vitrine, chaque jeu sa carte, qui ouvre sa fiche dans la bibliothèque.
function ShowcaseSection({ showcase }) {
    const { t } = useTranslation();
    const navigate = useNavigate();

    if (showcase.done && !showcase.games.length) {
        return null;
    }

    return (
        <Section title={t("live.showcase")} help={t("live.showcaseHelp")} sense="play">
            <Slides>
                {showcase.games.length ? showcase.games.map((game, index) => (
                    <GameCard key={game.key} id={`lv-game-${index}`} consoleId={game.console.id} reference={game.rom.reference} source={romSource(game.rom)} title={splitTitle(game.rom.title).main}
                        detail={game.console.name} onOpen={() => navigate(gameScreenPath(game.console, game.rom.reference))} />
                )) : <GhostCard />}
            </Slides>
        </Section>
    );
}

// MES DERNIERS JEUX (chantier 111, `#1039`) : les dix plus récents qui sont encore là, chacun avec le temps écoulé depuis sa
// dernière partie ; la carte mène à sa fiche. Une partie en cours est déjà au-dessus (« Ma partie »). Sans aucun jeu, la ligne
// d'une liste vide ; un serveur qui ne retient pas les parties, ou chez qui je ne suis pas connecté, n'a pas de section.
const RECENT_GAMES = 10;

function RecentGamesSection({ playing }) {
    const { t, i18n } = useTranslation();
    const navigate = useNavigate();
    const recent = useRecentGames(playing.join());
    const items = recent.items.filter((item) => !playing.includes(item.reference));
    const stateOf = useFavoriteGames(items);
    const reading = !recent.loaded || items.some((item) => stateOf(item) === undefined);
    const shown = items.filter((item) => stateOf(item)?.game).slice(0, RECENT_GAMES);
    const nameOf = (item) => splitTitle(stateOf(item).game.title || titleOf(item)).main;
    // Le même jeu sur deux consoles (la sienne et « PC (Ports) ») : sa carte dit laquelle.
    const twice = (item) => shown.filter((other) => nameOf(other) === nameOf(item)).length > 1;

    if (recent.loaded && !recent.kept && !shown.length) {
        return null;
    }

    return (
        <Section title={t("recent.title")} help={t("recent.help")} sense="play">
            {!shown.length && !reading ? <EmptyState icon="bi-clock-history" text={t("recent.empty")} /> : (
                <Slides>
                    {shown.length ? shown.map((item) => {
                        const { console, game } = stateOf(item);
                        const key = favoriteKey(item.consoleId, item.reference);

                        return <GameCard key={key} id={`lv-recent-${key}`} consoleId={item.consoleId} reference={item.reference} source={romSource(game)}
                            title={nameOf(item)} detail={[twice(item) && console.name, since(item.startedAt, i18n.language)].filter(Boolean).join(" • ")}
                            onOpen={() => navigate(gameScreenPath(console, item.reference))} />;
                    }) : [0, 1].map((index) => <GhostCard key={index} />)}
                </Slides>
            )}
        </Section>
    );
}

// MES FAVORIS : un jeu se met en favori depuis sa fiche, dans la bibliothèque.
function FavoritesSection() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { favorites, items, stateOf, loading } = useFavoriteList();

    return (
        <Section title={t("settings.items.myFavorites.label")} help={t("favorites.help")} sense="play">
            {favorites.loaded && !items.length ? <EmptyState icon="bi-star" text={t(noFavoriteText(favorites))} /> : (
                <Slides>
                    {loading ? [0, 1].map((index) => <GhostCard key={index} />) : items.map((item) => {
                        const state = stateOf(item);
                        const key = favoriteKey(item.consoleId, item.reference);

                        return <GameCard key={key} id={`lv-fav-${key}`} consoleId={item.consoleId} reference={item.reference} source={romSource(state?.game || { peer: item.serverId })}
                            title={splitTitle(state?.game?.title || titleOf(item)).main} detail={problemOf(state, t) || state?.console?.name || item.consoleId}
                            onOpen={() => navigate(state?.game ? gameScreenPath(state.console, item.reference) : favoritePath(item),
                                state?.game ? undefined : { state: { back: true, fromScreen: currentPath() } })} />;
                    })}
                </Slides>
            )}
        </Section>
    );
}

export default function Live() {
    const { t } = useTranslation();
    const { sessions: allHereSessions, ownSessions: allHereOwnSessions, capabilities, consoles, invites, answerInvite, chosenServer, explores, servers } = useData();
    const consoleName = (session) => consoles?.find((entry) => entry.id === session.consoleId)?.name || session.consoleId || "";
    const { user } = useAuth();
    // LE SERVEUR QU'ON EXPLORE (chantier 107, data.jsx `chosenServer`) : le serveur principal montre ses parties, un serveur
    // fédéré les siennes (`peer`, useFederatedSessions), rien d'ici.
    const everyFederatedSession = useFederatedSessions();
    const federatedSessions = useMemo(() => everyFederatedSession.filter((session) => explores(session.peer)), [everyFederatedSession, explores]);
    const explored = federatedId(chosenServer);
    const signInRequired = needsFederatedSignIn(useFederationSession(explored || null).code);
    // Hors ligne, ou d'une autre version : la page le dit, au lieu de « Aucune partie » (la même alerte partout,
    // unusableNotice).
    const exploredServer = explored ? servers.find((server) => String(server.id) === explored) : null;
    const notice = exploredServer && unusableServer(exploredServer) ? unusableNotice(t, exploredServer) : null;
    const hereSessions = chosenServer ? NO_SESSIONS : allHereSessions;
    const hereOwnSessions = chosenServer ? NO_SESSIONS : allHereOwnSessions;
    const sessions = useMemo(() => [...hereSessions, ...federatedSessions], [hereSessions, federatedSessions]);
    const ownSessions = useMemo(() => [...hereOwnSessions, ...federatedSessions.filter((session) => isOwnSession(session, user?.username))],
        [hereOwnSessions, federatedSessions, user?.username]);
    // Les tâches suivies de ce compte : les téléchargements, et les suppressions de jeux (`kind: remove`), qui sont des
    // NOTIFICATIONS (le porteur, 2026-11-17 : « Il faudra le mettre dans notifications avec la progression ») — celles qui
    // tournent, et celles qui viennent de finir.
    const tasks = useDownloadNotices();
    const lowSpace = useLowSpace();
    const location = useLocation();
    const navigate = useNavigate();
    const box = useRef(null);
    const showcase = useShowcase(sessions.length === 0);
    const owners = [...new Set(hereSessions.flatMap((session) => [session.owner,
        ...(session.connectionPool || []).map((entry) => entry.username)]).filter((name) => name && name !== "anonymous"))].sort().join(",");

    useEffect(() => {
        rememberTab("live");
    }, []);

    // Les noms affichés des comptes des parties (SessionPool, qui redemande ce qui a échoué) ; leur identifiant tant
    // qu'on ne les a pas.
    const names = useNames(owners ? owners.split(",") : []);

    // L'arrivée : depuis la cloche, la section Notifications (sa première invitation, sinon son titre ramené en vue) ; sinon la
    // première commande de la page.
    useEffect(() => {
        if (location.hash === "#notifications") {
            const section = document.getElementById("notifications");
            const invite = section?.querySelector("[data-nav]");

            if (invite) {
                focusElement(invite, true);
            } else {
                section?.scrollIntoView({ block: "start" });
                document.activeElement?.blur?.();
            }

            return;
        }
        // Rien à viser : le point neutre — la croix n'entre pas dans l'en-tête.
        if (!focusElement(firstCommand(box.current), true, true)) {
            document.activeElement?.blur?.();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [location.key]);

    // UNE INVITATION ouvre la partie pour la regarder — on y prend la manette depuis son menu.
    const openInvite = (invite) => {
        answerInvite(invite.id, "watched");
        navigate(playPath(invite.sessionId), { state: { back: "/live" } });
    };

    // LES NOTIFICATIONS, UN SEUL BLOC (le porteur, 2026-11-25 : « C'est un seul bloc, plusieurs types de notification ») :
    // les téléchargements et les suppressions, puis les invitations — les dix dernières (RecentNotices). Une invitation
    // se répond sur place (RequestRow : Ignorer, Regarder) ; finie, chaque notification dit comment.
    const TASK_ENDS = { done: ["downloads.state.done", "success"], failed: ["downloads.state.failed", "danger"], cancelled: ["downloads.state.cancelled", "warning"] };
    const notices = [
        // LE STOCKAGE BIENTÔT PLEIN (`#1042`), à un administrateur, tant qu'il l'est : avant que ses sauvegardes ne soient refusées.
        ...(lowSpace ? [{
            key: "space", changedAt: lowSpace.at, endedAt: null,
            row: <NavRow id="n-space" label={t("notifications.lowSpace")} help={spaceText(t, lowSpace)}
                onOpen={() => navigate("/admin/cache", { state: { back: true, fromScreen: currentPath() } })} />,
        }] : []),
        ...tasks.map((entry) => {
            const label = entry.label || entry.key;
            const [text, tone] = TASK_ENDS[entry.state] || TASK_ENDS.failed;

            return {
                key: `task-${entry.id}`, changedAt: entry.endedAt || entry.at, endedAt: entry.endedAt || null,
                row: entry.endedAt
                    ? <ItemRow label={label} value={t(text)} state={tone} help={entry.error || null} />
                    : <DownloadRow entry={entry} id={`n-task-${entry.id}`} label={label} />,
            };
        }),
        ...invites.map((invite) => {
            const label = t("notifications.invite", { name: invite.from?.displayName || "?" });
            const help = invite.title ? fact(t("facts.game"), invite.title) : null;

            return {
                key: `invite-${invite.id}`, changedAt: invite.endedAt || invite.at, endedAt: invite.endedAt || null,
                row: invite.endedAt
                    ? <ItemRow label={label} value={t(`notifications.inviteState.${invite.state}`)} state={invite.state === "watched" ? "success" : "secondary"} help={help} />
                    : <RequestRow id={`n-invite-${invite.id}`} label={label} help={help} acceptLabel={t("notifications.watch")}
                        onIgnore={() => answerInvite(invite.id, "ignored")} onAccept={() => openInvite(invite)} />,
            };
        }),
    ];

    useScreenInput({ back: () => navigate(lastFamilyPath()) });

    const nameOf = (username) => names[username] || username;
    const others = sessions.filter((session) => !ownSessions.includes(session));
    const card = (session, own) => <SessionCard key={session.id} session={session} own={own} consoleName={consoleName(session)} nameOf={nameOf} />;

    // CE QUE LA SECTION EN DIRECT MONTRE, dans cet ordre : MA CONNEXION AU SERVEUR EXPLORÉ À REFAIRE (révoquée là-bas, compte
    // suspendu ; `#963` : ses parties se lisent sous mon compte de là-bas, on ne sait donc pas s'il en a), les parties, un
    // serveur qui ne répond pas, et rien.
    const stage = () => {
        if (signInRequired) {
            return (
                <Rows>
                    <NavRow id="lv-sign-in" label={t("menu.signIn")} help={t("live.signIn")}
                        onOpen={() => navigate(federatedAccountPath(explored), { state: { back: true, fromScreen: currentPath() } })} />
                </Rows>
            );
        }
        if (others.length > 0) {
            return <Slides kind="live">{others.map((session) => card(session, false))}</Slides>;
        }

        return <EmptyState icon={notice ? "bi-x-circle" : "bi-broadcast"} text={notice ? notice.message : t("live.none")} />;
    };

    return (
        <Page home tab="live" boxRef={box} title={t("tab.live")} lead={t("live.lead")}
            band={{ tone: "green", icon: "bi-controller", name: exploredServer ? exploredServer.hostname || exploredServer.link : brandName(capabilities.edition),
                facts: [sessions.length > 0 ? counted(t, "plays", sessions.length) : t("live.nobody")] }}>
            {ownSessions.length > 0 && (
                <Section title={t("live.mine")} help={t("live.mineHelp")} sense="play">
                    <Slides kind="live">{ownSessions.map((session) => card(session, true))}</Slides>
                </Section>
            )}
            <Section title={t("live.others")} help={t("live.othersHelp")} sense="play">{stage()}</Section>
            {!sessions.length && !signInRequired && !notice && <ShowcaseSection showcase={showcase} />}
            {/* Au client de la fédération, ni derniers jeux ni favoris : ils sont d'un compte, et l'appareil n'en a pas (B3.6). */}
            {!CLIENT && <RecentGamesSection playing={ownSessions.map((session) => session.reference || session.romReference).filter(Boolean)} />}
            {!CLIENT && <FavoritesSection />}
            <div id="notifications">
                <Section title={t("notifications.title")} help={t("notifications.help")} sense="modify">
                    <RecentNotices notices={notices} limit={10} />
                </Section>
            </div>
        </Page>
    );
}
