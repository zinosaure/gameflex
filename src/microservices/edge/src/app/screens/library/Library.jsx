import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { fromResource, hostRefusal, isOwnSession, useAuth, useData } from "../../libs/data.jsx";
import { useFederatedSessions } from "../../libs/session-pool.js";
import { listRoms, romSource } from "../../libs/api.js";
import { enterHeader, navigatingPadIndex, useScreenInput } from "../../libs/input.js";
import { goUp, rememberGame } from "../../libs/memory.js";
import { federationSession, needsFederatedSignIn, peerOrigin, PLAY_BLOCK_LABELS, playBlock, useFederationSession } from "../../libs/federation.js";
import { federatedAccountPath } from "../../account/GameflexFe.jsx";
import { launchedGame, playPath, useLaunch } from "../../libs/play.js";
import { homeOf } from "../../libs/consoles.js";
import { originOf, STATUS_VARIANT, statusOf } from "../../libs/format.js";
import { useLayoutKind } from "../../libs/layout.js";
import { useVerticalPager } from "../../libs/pager.js";
import { discName, gameIndexOf, groupGames, letterJump, letterOf } from "../../libs/games.js";
import { ownSaveOf } from "../../libs/saves.js";
import { summaryOf, useGameMetadata } from "../../libs/metadata.js";
import { Rank } from "../../libs/images.js";
import { splitTitle } from "../../libs/visuals.js";
import { Topbar } from "../../shell/Shell.jsx";
import { toast } from "../../shell/Toasts.jsx";
import { useFavorite } from "../../bricks/use-favorite.js";
import { ICON_BUTTON, useButton } from "../../libs/ui.js";
import HeroArt, { GamePreload, useGameVisual, sheetWidth } from "./HeroArt.jsx";
import { biosChoice, ContinueSheet, coreChoice, GEAR_PANELS, GearPages, presetChoicesOf, savesHost, streamOf, streamSizesOf, useConsoleFacts, useUserSaves } from "./GameSettings.jsx";
import PlayLaunch from "../play/Launch.jsx";
import { ITEM_SETTINGS_ICON } from "../../globals/icons.js";
import { usePanel } from "../../libs/panel.js";
import { currentPath, goToGlobal } from "../../libs/server-route.js";

// NIVEAU 2 — LA BIBLIOTHÈQUE D'UNE CONSOLE : ses fiches, une par écran, qui
// défilent en vertical comme les consoles (le porteur, 2026-11-12 : « plus de
// listing par grille / ce sont les fiches des jeux qui défilent un par un »).
//
// En haut, la barre de tout écran (shell/Shell.jsx) : la flèche du retour et le nom de la console à la place des onglets, et la
// loupe, qui ouvre la recherche sur LES JEUX DE CETTE CONSOLE (screens/search/Search.jsx) — sans rien taper, sa liste.
// En bas, Jouer à gauche (à la place et dans le style de
// Bibliothèque sur l'écran des consoles) et l'engrenage à droite — le disque à
// lancer se choisit dans l'engrenage.
//
// Une fiche ne montre que le titre, une ligne (éditeur · genres · année) et les
// badges. Le reste — ce qu'on sait du jeu, ses sources, et ses réglages (ceux de
// la fiche d'un jeu de la webapp) — est dans les pages de la clé,
// « Informations et réglages » (GameSettings.jsx), dans l'adresse (`?panel=gear`).
//
// LA MANETTE (le porteur, 2026-11-12, à la vraie manette) : TOUT PASSE PAR LES
// RACCOURCIS. HAUT et BAS changent de jeu ; GAUCHE et DROITE ne font rien ; la
// fiche reste au point neutre (rien en lumière). A LANCE LE JEU (Jouer, Continuer,
// Reprendre : ce que ferait le bouton), Y ouvre les réglages du jeu, B revient
// aux consoles. Au doigt et à
// la souris, tout se touche directement.
//
// JOUER dit ce qu'il fera. « Reprendre » quand une de MES parties tourne déjà avec
// ce jeu (elle se rejoint, comme depuis En direct) ; grisé sur tout autre jeu tant
// qu'une de mes parties tourne — une seule à la fois, la fiche dit laquelle.
// Sinon « Continuer » quand le jeu a des sauvegardes de ce compte : en rétro, avec
// des états, le choix de l'état à reprendre au bas de l'écran (ou démarrer le jeu) ;
// avec sa seule carte mémoire, et sur une console récente, le jeu part tout de
// suite (la sauvegarde se charge d'elle-même). Sinon « Jouer ».
//
// L'ordre est alphabétique. L'adresse suit le jeu (`/<onglet>/<console>/games/<ref>`, remplacée à chaque pas) :
// recharger la page garde le jeu. Seules la fiche courante et ses deux voisines existent (libs/pager.js), leurs images se
// chargent avec elles.
//
// JOUER LANCE LA PARTIE ET OUVRE LA PAGE DE JEU DU LAUNCHER (chantier 52 : libs/play.js, Play.jsx), avec
// ce qui a été réglé dans l'engrenage (GameSettings.jsx) — un jeu rétro ou d'une console récente, de la
// bibliothèque, d'un disque, ou d'un ami (lancé chez lui, sous notre compte de là-bas).



// LA LETTRE OÙ L'ON ARRIVE, un instant au milieu de l'écran ; elle s'efface d'elle-même (`.lletter`, launcher.css).
function LetterMark({ letter, onGone }) {
    return <div className="lletter position-absolute top-50 start-50 pe-none" role="status" onAnimationEnd={onGone}>{letter}</div>;
}

// L'ÉTOILE D'UN FAVORI, à côté de la clé (chantier 111 ; `#1042`) : pleine, il en est un. Au doigt et à la souris ; à la manette, sa
// ligne est derrière la clé (Y), comme tout le reste.
function FavoriteStar({ consoleId, rom }) {
    const { t } = useTranslation();
    const button = useButton();
    const favorite = useFavorite(consoleId, rom);
    const label = t(favorite.on ? "favorites.remove" : "favorites.add");

    return (
        <button type="button" className={`${ICON_BUTTON} ${button("round")}`} data-nav data-key="f-favorite" aria-pressed={favorite.on} aria-label={label} title={label}
            disabled={favorite.pending || !favorite.loaded} onClick={favorite.toggle}>
            <i className={`bi ${favorite.on ? "bi-star-fill" : "bi-star"}`}></i>
        </button>
    );
}

export default function Library({ tab }) {
    const { t } = useTranslation();
    const button = useButton();
    const navigate = useNavigate();
    const location = useLocation();
    const { consoleId, reference } = useParams();
    // LES SERVEURS FÉDÉRÉS DONT CE COMPTE VOIT LES JEUX (`shownServers`, data.jsx) : ceux qu'il a éteints dans Réglages ›
    // Application n'ont ni jeux, ni interrupteur de source ici, et ne se lisent pas (le porteur, 2026-11-16 : « chaque
    // utilisateur choisit quel serveur fédéré il a envie de voir les jeux »). Le Catalogue et les Réglages, eux, montrent
    // toujours tout.
    // LES DISQUES CACHÉS, pareil (`shownDisks`, `shownHere` ; chantier 88).
    const { consoles, shownServers: servers, serversRead, loadHere, shownHere, gamesChanged, ownSessions, capabilities } = useData();
    const { user, isAdmin } = useAuth();
    const console = consoles.find((entry) => entry.id === consoleId);
    const [answer, setAnswer] = useState({ loading: true, result: { roms: [] } });
    // Les jeux de chaque serveur fédéré, par son identifiant : `{ loading, roms, refusal }`.
    const [peers, setPeers] = useState({});
    // La page de l'engrenage ouverte sur la fiche (`?panel=`), et le choix de l'état à reprendre.
    const [panel, nav] = usePanel();
    const [continuing, setContinuing] = useState(false);
    const [, setSettingsVersion] = useState(0);
    const currentRef = useRef(reference || null);
    const home = `/${tab}/${consoleId}`;

    // Les jeux d'ici : la bibliothèque et les disques internes, réunis une fois pour la page (data.jsx, loadHere) ; relus quand
    // un jeu de la console arrive ou part (`gamesChanged`). Relus, ceux qu'on voit restent en attendant, à leur place.
    const changedAt = gamesChanged[consoleId];

    useEffect(() => {
        let cancelled = false;
        setAnswer((previous) => (previous.consoleId === consoleId ? previous : { ...previous, loading: true }));
        loadHere(consoleId).then((result) => {
            if (!cancelled) {
                setAnswer((previous) => (!result.ok && previous.consoleId === consoleId ? previous : { consoleId, loading: false, result, failed: !result.ok }));
            }
        });

        return () => {
            cancelled = true;
        };
    }, [consoleId, loadHere, changedAt]);

    // Les jeux de chaque serveur fédéré, chacun à son rythme : un serveur lent ou éteint ne retient pas les fiches.
    useEffect(() => {
        let cancelled = false;
        setPeers(Object.fromEntries(servers.map((server) => [server.id, { loading: true, roms: [] }])));
        servers.forEach((server) => {
            listRoms(consoleId, { server: server.id }).then((result) => {
                if (cancelled) {
                    return;
                }
                const read = result.ok
                    ? { roms: (result.data || []).map((rom) => ({ ...rom, peer: server.id })) }
                    : result.status === 403 || result.status === 502 ? { roms: [], refusal: result.status === 403 ? "denied" : "offline" } : { roms: [], failed: true };
                setPeers((previous) => ({ ...previous, [server.id]: { loading: false, ...read } }));
            });
        });

        return () => {
            cancelled = true;
        };
    }, [consoleId, servers]);

    // Les jeux de ce qu'on voit, leurs disques réunis, rangés par série (libs/games.js).
    const games = useMemo(() => {
        // Un jeu qu'un ami tient d'une de ses ressources externes ne se joue pas chez lui : il n'est que dans le catalogue.
        const roms = [...shownHere(answer.result), ...Object.values(peers).flatMap((read) => read.roms || [])].filter((rom) => !fromResource(rom));

        return groupGames(roms);
    }, [answer.result, shownHere, peers]);
    // Le disque choisi de chaque jeu (par sa clé) ; le premier par défaut. Doublé
    // d'une référence, lue tout de suite par le pager (l'état n'arrive qu'au rendu suivant).
    const [chosenDiscs, setChosenDiscs] = useState({});
    const chosenRef = useRef({});
    const setDisc = (game, disc) => {
        chosenRef.current = { ...chosenRef.current, [game.key]: disc };
        setChosenDiscs(chosenRef.current);
    };
    const discOf = (game) => (game ? Math.min(chosenRef.current[game.key] ?? chosenDiscs[game.key] ?? 0, game.discs.length - 1) : 0);
    const romOf = (game) => game?.discs[discOf(game)];
    // L'adresse porte la référence du disque choisi : la suivre à chaque pas.
    const showRom = (rom) => {
        currentRef.current = rom.reference;
        rememberGame(consoleId, rom.reference);

        if (rom.reference !== reference) {
            navigate(`/${tab}/${consoleId}/games/${encodeURIComponent(rom.reference)}${window.location.search}`, { replace: true, state: location.state });
        }
    };

    const pager = useVerticalPager({
        count: games.length,
        onTarget: (index) => {
            const game = games[index];

            if (!game) {
                return;
            }
            showRom(romOf(game));
        },
    });

    // UNE FICHE DEMANDÉE ATTEND SES SOURCES (une adresse ouverte telle quelle, un lien, un rechargement) : tant qu'une
    // source lit encore et que le jeu de l'adresse n'est pas dans ce qui est arrivé, la fiche ne se cale pas sur un autre
    // jeu — elle oublierait la référence demandée, et le jeu d'un ami, qui arrive après ceux d'ici, ne se montrerait
    // jamais (défaut relevé le 2026-11-16, #748). La liste des serveurs elle-même compte : encore vide, elle ne dit pas
    // « aucun ami ».
    // Un serveur sans lecture encore posée (`peers` se remplit après le rendu où la liste des serveurs arrive) lit aussi.
    const sourcesReading = answer.loading || !serversRead || servers.some((server) => !peers[server.id] || peers[server.id].loading);
    const awaited = Boolean(currentRef.current) && sourcesReading && gameIndexOf(games, currentRef.current) < 0;

    // La fiche à montrer quand la liste change (l'arrivée d'une source) :
    // le jeu du disque courant s'il y est encore — ce disque choisi —, sinon le premier. Toutes les sources lues, ce premier
    // devient le jeu courant : un jeu qui arrive ensuite (`gamesChanged`) ne prend pas sa place sous les yeux.
    useLayoutEffect(() => {
        if (answer.loading || awaited || !games.length) {
            return;
        }
        const index = currentRef.current ? gameIndexOf(games, currentRef.current) : -1;

        if (index >= 0) {
            setDisc(games[index], Math.max(0, games[index].discs.findIndex((rom) => rom.reference === currentRef.current)));
        } else if (!sourcesReading) {
            currentRef.current = romOf(games[0]).reference;
        }
        pager.jump(Math.max(0, index));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [games, answer.loading, awaited]);

    const chooseDisc = (game, disc) => {
        setDisc(game, disc);
        showRom(game.discs[disc]);
    };

    // L1 ET R1 SAUTENT À LA LETTRE D'AVANT ET D'APRÈS, Maj et une lettre vont à elle (chantier 111, `#1040`) : dix mille jeux, un par
    // écran. La lettre s'affiche un instant au milieu (LetterMark). Au doigt, la recherche fait ce travail.
    const letters = useMemo(() => games.map(letterOf), [games]);
    const [mark, setMark] = useState(null);
    const jumpTo = (index) => {
        if (index < 0 || !letters.length) {
            return;
        }
        pager.jump(index);
        setMark({ letter: letters[index], at: Date.now() });
    };
    // CE QU'ON REGARDERA PEUT-ÊTRE, préparé sans rien montrer : les fiches d'après, et, à la manette, celles où mènent L1 et R1 (`#1088`).
    const nearby = navigatingPadIndex() === null || !letters.length ? [] : [1, -1].map((step) => letterJump(letters, pager.target, step));
    const ahead = [...new Set([...pager.ahead, ...nearby])].filter((index) => !pager.visible.includes(index));

    // En entrant, rien n'est en lumière : le point neutre.
    useEffect(() => {
        document.activeElement?.blur?.();
    }, []);

    const game = games[pager.target];
    const rom = romOf(game);
    // L'hôte lance-t-il cette console (un téléphone, un PC : son administrateur seul, ses propres émulateurs — chantier 56) ?
    const refused = hostRefusal(console, rom, capabilities, isAdmin);
    const playable = Boolean(console) && !refused;
    // UN JEU D'UN AMI SANS COMPTE CHEZ LUI : « Connexion requise », qui mène à la page de notre compte fédéré là-bas.
    const peerSession = useFederationSession(rom?.peer != null ? rom.peer : null);
    const peerServer = rom?.peer != null ? (servers || []).find((server) => String(server.id) === String(rom.peer)) || null : null;
    // LE BOUTON DIT POURQUOI IL NE JOUE PAS (chantier 66) : console désactivée, connexion requise, accès restreint, pas sur cet
    // appareil ; l'engrenage le dit en toutes lettres (GameSettings.jsx, noLaunch). Seule « Connexion requise » se touche : elle
    // mène à la page du compte fédéré.
    const block = playBlock({ console, user, peer: peerServer, peerSession });
    const signIn = playable && block === "signIn";

    // CE QUE FERA JOUER (voir l'en-tête) : une de mes parties, les sauvegardes du compte.
    const facts = useConsoleFacts(consoleId);
    // Au client de la fédération, celles du compte choisi chez le serveur du jeu (savesHost).
    const saveHost = useMemo(() => savesHost(peerServer, peerSession.session),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [peerServer?.link, peerSession.session]);
    const saves = useUserSaves(saveHost);
    const metadata = useGameMetadata(consoleId, game?.discs[0].reference, romSource(game?.discs[0]));
    const retro = console?.method === "retrogaming";
    const sessionOf = (session) => session.reference || session.romReference;
    // LES PARTIES QUE J'AI EN COURS : celles d'ici, et celles d'un serveur fédéré où je joue sous mon compte de là-bas
    // (`me`, useFederatedSessions) — la seule source du client de la fédération (B3.5). Une partie fédérée porte la
    // référence de son serveur, sans le préfixe `srv<id>:` d'ici.
    const federatedSessions = useFederatedSessions();
    const mine = useMemo(() => [...ownSessions, ...federatedSessions.filter((session) => isOwnSession(session))],
        [ownSessions, federatedSessions]);
    const bare = (reference) => String(reference || "").replace(/^srv:?\d+:/, "");
    const running = game ? mine.find((session) => session.consoleId === consoleId && String(session.peer ?? "") === String(game.discs[0].peer ?? "")
        && game.discs.some((disc) => bare(disc.reference) === sessionOf(session))) : null;
    // UNE PARTIE À LA FOIS : une autre des miennes en cours, ici ou chez un serveur fédéré, grise Jouer, qui le dit — chez le
    // serveur, un second lancement remplacerait la première sans le dire.
    const busy = running ? null : mine[0] || null;
    // Les états d'un jeu fédéré portent la référence de son serveur, sans le préfixe `srv<id>:` d'ici (`#873`).
    const states = rom && saves ? saves.states.filter((state) => state.consoleId === consoleId && state.reference === bare(rom.reference)).sort((left, right) => left.slot - right.slot) : [];
    // CE QU'IL A SAUVEGARDÉ LUI-MÊME (libs/saves.js) : la sauvegarde d'un jeu d'une console récente, la carte mémoire d'un jeu rétro (`#1012`).
    const own = game && saves
        ? ownSaveOf(saves.own, { consoleId: homeOf(game.discs[0], consoleId), references: game.discs.map((disc) => bare(disc.reference)), gameId: retro ? null : metadata?.gameId }) : null;
    const hasSaves = states.length > 0 || Boolean(own?.save);

    // Lancer, avec ce qui a été réglé ici (GameSettings.jsx) — et l'état choisi ; l'écran du lancement
    // (screens/play/Launch.jsx) dès le clic, puis la page de jeu, qui ramène ici en partant.
    const launcher = useLaunch();
    const openPlay = (sessionId, options = {}) => navigate(playPath(sessionId, { play: true, ...options }), { state: { back: location.pathname, game: launchedGame(console, rom) } });
    const launch = async (state = null) => {
        // UN JEU D'UN AMI se lance chez lui, sous notre compte de là-bas (libs/play.js, `host`).
        let host = null;

        if (rom.peer != null) {
            const server = (servers || []).find((entry) => String(entry.id) === String(rom.peer));
            const opened = server ? await federationSession(server.id) : { ok: false, code: "serverUnreachable" };

            if (!opened.ok) {
                toast(t(`games.peer.${opened.code}`, { defaultValue: t("games.peer.offline") }), "danger");

                return;
            }
            // `pinRequired` : sa connexion exige « Mon code PIN de fédération » avant chaque partie (chantier 107) — `start`
            // ferme l'écran de lancement, au nom affiché du compte (`accountName`) chez `serverName`.
            host = { serverId: server.id, origin: peerOrigin(server, opened.session), token: opened.session.token, username: opened.session.username,
                accountName: opened.session.displayName || "", pinRequired: Boolean(opened.session.pinRequired), serverName: server.serverHostname || server.hostname || "" };
        }
        const result = await launcher.start({
            host,
            console,
            rom,
            core: coreChoice(console, facts, game, rom).selected,
            bios: biosChoice(console, facts, game).selected,
            // Le préréglage du jeu changé dans sa fiche, pour ce cœur (chantier 95).
            choices: presetChoicesOf(game, coreChoice(console, facts, game, rom).selected),
            // Le flux de cette console dans ce navigateur, le défaut pour le reste ; son débit « Auto » se mesure
            // vers le serveur de la partie dans `start` (libs/play.js), l'écran du lancement déjà là.
            settings: streamOf(console.id, streamSizesOf(console, rom?.peer ?? null, servers), console.method === "retrogaming"),
            username: user?.username,
        });

        if (result.ok) {
            launcher.close();
            openPlay(result.sessionId, { launch: result.launchId, state });
        }
    };

    // CE QUE DIT JOUER : jouer, reprendre, continuer, ou pourquoi il ne joue pas. SOUS QUEL COMPTE, la fiche le dit à côté
    // du statut (accountOf).
    const playKey = running ? "game.resume" : block || refused ? PLAY_BLOCK_LABELS[block || refused] : busy ? "game.busy" : hasSaves ? "game.continue" : "game.play";
    // LE COMPTE D'UN JEU EN FÉDÉRATION, une pastille de la fiche à côté du statut (le porteur, 2026-12-09 : « Ce pastille
    // sera affiché que quand le jeu est en fédération. Quand c'est le cas tu écris : "Compte: (display name)" si pas de
    // compte lié alors tu mets : "pas encore authentifié" »). Un jeu d'ici n'en a pas. Le compte de là-bas n'est connu
    // que pour le serveur du jeu à l'écran (useFederationSession) ; tant qu'il ne l'est pas (la fiche voisine, la
    // réponse attendue, un serveur qui ne répond pas), pas de pastille.
    const accountOf = (disc) => {
        if (disc?.peer == null || String(disc.peer) !== String(rom?.peer) || peerSession.loading) {
            return "";
        }
        if (peerSession.session) {
            return t("game.accountIs", { name: peerSession.session.displayName || peerSession.session.username });
        }

        return needsFederatedSignIn(peerSession.code) ? t("game.notSignedIn") : "";
    };

    const play = () => {
        if (signIn && !running) {
            navigate(federatedAccountPath(rom.peer));
        } else if (running) {
            openPlay(running.id);
        } else if (retro && states.length) {
            setContinuing(true);
        } else {
            launch();
        }
    };

    useScreenInput({
        // HAUT et BAS changent de jeu ; GAUCHE et DROITE ne font rien (le porteur, 2026-11-12 :
        // « on passe que par des shortcuts »). HAUT sur le premier jeu entre dans l'en-tête (`#858`).
        direction: (direction) => {
            document.activeElement?.blur?.();

            if (direction === "up" && pager.target === 0) {
                enterHeader();
            } else if (direction === "up" || direction === "down") {
                pager.step(direction === "down" ? 1 : -1);
            }

            return true;
        },
        letter: (delta) => jumpTo(letterJump(letters, pager.target, delta)),
        // Sans jeu à cette lettre, la suivante qui en a.
        toLetter: (letter) => jumpTo(letters.findIndex((one) => one >= letter && one <= "Z")),
        // A lance le jeu ; un bouton de l'en-tête en lumière (L2 / R2) fait le sien.
        activate: (element) => {
            if (rom && !element?.closest(".topbar")) {
                if (running || signIn || (!busy && playable && !block)) {
                    play();
                }

                return true;
            }

            return false;
        },
        y: () => {
            if (rom) {
                nav.open("gear");
            }
        },
        // B : éteint une lumière (un bouton touché, cliqué), sinon revient aux consoles.
        back: () => {
            const element = document.activeElement;

            if (element && element !== document.body && element.closest(".screen")) {
                element.blur();
            } else {
                goUp(navigate, location, home);
            }
        },
    });

    if (!console) {
        return <main className="screen library"><Topbar tab={tab} /><p className="gf-silence">{t("games.unknownConsole")}</p></main>;
    }
    // TANT QU'UNE SOURCE LIT ENCORE, une liste vide n'est pas « Aucun jeu » : un téléphone sans jeu à lui n'a que ceux de
    // ses serveurs, qui arrivent après les siens — la première liste d'un serveur re-télécharge sa copie quand elle a
    // vieilli (2026-11-15). Des jeux déjà là se montrent sans attendre les autres sources — sauf quand l'adresse en demande
    // un qui n'est pas encore arrivé (`awaited`).
    const reading = answer.loading || awaited || (!games.length && Object.values(peers).some((read) => read.loading));
    // Rien à montrer, et un serveur fédéré n'a pas répondu : le dire plutôt qu'« Aucun jeu trouvé » — le menu comptait
    // ses jeux (data.jsx, libraryCountOf).
    const silent = Object.values(peers).some((read) => read.refusal === "offline" || read.failed);
    let empty = null;

    if (reading) {
        empty = t("games.loading");
    } else if (!games.length) {
        empty = answer.failed ? t("games.loadFailed") : silent ? t("games.peersSilent") : t("games.none");
    }

    const canPlay = !running && !busy && playable && !block;
    // L'ENGRENAGE OUVERT PREND TOUT L'ÉCRAN ; la fiche reste dessous, cachée, telle qu'on l'a laissée.
    const geared = GEAR_PANELS.includes(panel) && Boolean(game) && !empty;

    return (
        <>
            <main className="screen library gf-one-line" inert={geared ? "" : undefined} style={geared ? { visibility: "hidden" } : undefined}>
                {!geared && <Topbar tab={tab} title={console.name} onBack={() => goUp(navigate, location, home)}
                    onSearch={() => goToGlobal(`/search?kind=games&console=${encodeURIComponent(consoleId)}`, { state: { fromScreen: currentPath(), back: true } })} />}
                {empty && <p className="gf-silence">{empty}</p>}
                <div className="lstage">
                    <div className="pager" ref={pager.hostRef}>
                        {!empty && pager.visible.map((index) => (
                            <section key={games[index].key} className="pslide" ref={pager.slideRef(index)}>
                                <Rank.Provider value={pager.rankOf(index)}>
                                    <Sheet console={console} game={games[index]} position={index + 1} rom={romOf(games[index])} account={accountOf(romOf(games[index]))} />
                                </Rank.Provider>
                            </section>
                        ))}
                    </div>
                    {!empty && !launcher.screen && ahead.map((index) => (
                        <Rank.Provider key={games[index].key} value={pager.rankOf(index)}>
                            <GamePreload consoleId={console.id} rom={games[index].discs[0]} width={sheetWidth()} />
                        </Rank.Provider>
                    ))}
                    {mark && <LetterMark key={mark.at} letter={mark.letter} onGone={() => setMark(null)} />}
                    {rom && !empty && (
                        <div className="pactions d-flex align-items-center justify-content-between gap-2">
                            {/* UN BOUTON PORTE SOIT UN TEXTE, SOIT UNE ICÔNE (le porteur, 2026-11-13, bricks/) : Jouer est un
                                geste, en texte ; la clé, une icône seule. */}
                            <button type="button" className={`${button("main")} w-50 text-truncate`} data-nav data-key="f-play"
                                disabled={!running && !signIn && (Boolean(busy) || !playable || Boolean(block))} onClick={play}>
                                {t(playKey)}
                            </button>
                            <div className="d-flex gap-2">
                                <FavoriteStar consoleId={console.id} rom={game.discs[0]} />
                                {/* La clé : les informations et les réglages du jeu (GameSettings.jsx). */}
                                <button type="button" className={`${ICON_BUTTON} ${button("round")}`} data-nav data-key="f-settings"
                                    aria-label={t("gear.title")} title={t("gear.title")} onClick={() => nav.open("gear")}>
                                    <i className={`bi ${ITEM_SETTINGS_ICON}`}></i>
                                </button>
                            </div>
                        </div>
                    )}
                </div>
                {launcher.screen && (
                    <div className="play">
                        <PlayLaunch game={launcher.screen.game} label={t("play.launching")} steps={launcher.screen.steps} failure={launcher.screen.failure}
                            lock={launcher.lock} onUnlock={launcher.unlock} conflict={launcher.screen.conflict} onConflict={() => {
                                const other = launcher.screen.conflict;
                                launcher.close();
                                navigate(playPath(other.id, { play: true }), { state: { back: location.pathname } });
                            }} onInstall={launcher.install} onCancel={launcher.cancel} />
                    </div>
                )}
                {continuing && game && (
                    <ContinueSheet console={console} states={states} host={saveHost} onChoose={(slot) => {
                        setContinuing(false);
                        launch(slot);
                    }} onClose={() => setContinuing(false)} />
                )}
            </main>
            {geared && (
                <GearPages tab={tab} panel={panel} nav={nav} console={console} game={game} rom={rom} metadata={metadata} facts={facts} playable={playable} states={states} own={own}
                    onChanged={() => setSettingsVersion((value) => value + 1)} disc={discOf(game)} discsLocked={Boolean(busy)} onDisc={(disc) => chooseDisc(game, disc)}
                    onState={canPlay ? (slot) => {
                        nav.close();
                        launch(slot);
                    } : null} />
            )}
        </>
    );
}

// UNE FICHE : le visuel du jeu, son titre, son logo, ce qu'on sait de lui.
// Le fond suit la règle de repli du plan 51 : background → capture → la jaquette
// ou l'icône en panneau sur son reflet → un dégradé tiré de l'identifiant, le titre
// en filigrane. Le titre est TOUJOURS là, logo ou pas (le porteur, 2026-11-12 : « ça
// restera cohérent ») — raccourci sur deux lignes, plus petit quand il est long,
// jamais coupé —, ses mentions (disque, région) dessous, une ligne (éditeur · genres ·
// année · joueurs) et les badges ; le reste est
// dans l'engrenage. Un jeu de plusieurs disques : le visuel et les informations
// sont ceux du premier (la fiche ne change pas d'image quand on choisit un
// disque) ; notre titre est celui du disque choisi. Au-dessus du titre, une petite
// ligne : « #460 • Gamebox • Final Fantasy » — la place du jeu dans ce qu'on voit, sa
// provenance (les noms du sélecteur de provenance, en court), sa série. Une autre de mes parties qui tourne grise
// Jouer, sans message (le porteur, 2026-11-14 : « Le message current running game. Tu l'enlève aussi. Tu juste grisé
// les boutons. Et seul le jeu en cours le bouton Play devient "Reprendre". On n'a pas besoin de message car dans la page
// d'accueil on voit déjà notre session en cours »).
//
// LE LOGO, une image en plus, jamais à la place du titre : en portrait, en tête de
// la fiche ; en paysage, à droite, centré dans la hauteur libre entre la barre et la
// ligne du bas, le texte à gauche. Sans logo, le texte seul.
// La fiche tient entre la ligne de la position et la ligne du bas : jamais sous
// la barre. Les écarts sont ceux de Bootstrap (gap-*), les mêmes entre chaque ligne.
function Sheet({ console, game, position, rom, account }) {
    const { t } = useTranslation();
    const { servers } = useData();
    const portrait = useLayoutKind() === "portrait";
    const first = game.discs[0].reference;
    // La source du jeu (un disque, un serveur fédéré) sur chacun de ses appels (libs/api.js, romSource).
    const source = romSource(game.discs[0]);
    const width = sheetWidth();
    const parts = splitTitle(rom.title);
    // Le visuel et le logo, la règle du jeu définie une fois (HeroArt.jsx) : le filigrane est le titre du disque choisi.
    const { visual, logo } = useGameVisual(console.id, first, source, parts.main, width);
    const known = summaryOf(useGameMetadata(console.id, first, source));
    const discIndex = Math.max(0, game.discs.indexOf(rom));
    const status = statusOf(rom);
    // LE NOMBRE DE JOUEURS, quand une source le sait (le porteur, 2026-11-14 : « si nombre de joueurs dispo, on le rajoute
    // aussi sur la fiche du jeu ») — sur la ligne des informations, après l'année.
    const subtitle = [known.publisher, known.genres.join(", "), known.year, known.players ? t("game.playerCount", { count: known.players }) : ""].filter(Boolean);

    return (
        <>
            <div className="pvis">{visual}</div>
            <div className="pshade"></div><div className="pdim"></div>
            <div className={`pinfo sbody d-flex ${portrait ? "flex-column justify-content-end gap-2" : "flex-row gap-4"}`}>
                {/* Le texte, le même avec ou sans logo : la petite ligne, le titre (le nôtre,
                    celui de la liste), ses mentions (disque, région), la ligne d'informations,
                    les badges. */}
                <div className="stext d-flex flex-column justify-content-end align-items-start gap-2">
                    {/* Une seule petite ligne au-dessus du titre : la place, la provenance, la série. */}
                    <div className="fseries">{[`#${position}`, originOf(rom, servers, t), game.seriesSize >= 2 ? game.series : ""].filter(Boolean)
                        .map((part, index) => <React.Fragment key={index}>{index > 0 && " • "}{part}</React.Fragment>)}</div>
                    <h1 className={`htitle ${parts.main.length > 24 ? "long" : ""}`}>{parts.main}</h1>
                    {parts.tags && <p className="ownTitle m-0">{parts.tags}</p>}
                    {subtitle.length > 0 && <div className="fmeta m-0">{subtitle.map((part) => <span key={part}>{part}</span>)}</div>}
                    <div className="d-flex flex-wrap gap-2">
                        {status && <span className={`badge rounded-pill text-bg-${STATUS_VARIANT[status] || "secondary"}`}>{t(`status.${status}`)}</span>}
                        {account && <span className="badge rounded-pill text-bg-secondary" data-key="f-account">{account}</span>}
                        {/* UN JEU D'UN SERVEUR AMI (le porteur, 2026-12-09 : « rajouter le pastille "federation" quand le jeu/console
                            est en federation ») : après le compte, qui est alors celui de là-bas. */}
                        {rom.peer != null && <span className="badge rounded-pill text-bg-secondary" data-key="f-federated">{t("game.federated")}</span>}
                        {/* Les disques : « 4 disques », ou le disque choisi quand ce n'est pas le premier (« Disque 2 / 4 »). */}
                        {game.discs.length > 1 && (
                            <span className="badge rounded-pill text-bg-secondary d-inline-flex align-items-center gap-2"><i className="bi bi-disc"></i>{discIndex > 0
                                ? t("library.discOf", { name: discName(rom, discIndex), count: game.discs.length })
                                : t("library.discCount", { count: game.discs.length })}</span>
                        )}
                        {console.experimental && <span className="badge rounded-pill text-bg-primary">{t("console.experimental")}</span>}
                    </div>
                </div>
                {/* Le logo : en tête en portrait, à droite en paysage (HeroArt.jsx). */}
                <HeroArt url={logo} portrait={portrait} />
            </div>
        </>
    );
}
