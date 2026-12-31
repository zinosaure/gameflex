import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { CLIENT } from "../../libs/client.js";
import { can, isOwnSession, useAuth, useData, usePlatforms } from "../../libs/data.jsx";
import { enterHeader, useScreenInput } from "../../libs/input.js";
import { goDown, recalledGame } from "../../libs/memory.js";
import { readToken, wakeDevice } from "../../libs/api.js";
import { subscribeFederatedDevices } from "../../libs/kernel-channel.js";
import { useDeviceStatus } from "../../engine/stream/remoteplay/hooks/use-device-status.js";
import { federationSession, peerHost, peerOrigin, PLAY_BLOCK_LABELS, playBlock, unusableNotice, unusableServer, useFederationSession } from "../../libs/federation.js";
import { federatedAccountPath } from "../../account/GameflexFe.jsx";
import { federatedId } from "../../libs/federated-host.js";
import { toast } from "../../shell/Toasts.jsx";
import { streamingService } from "../../engine/stream/remoteplay/service/streaming.service.js";
import { playPath, stopSession } from "../../libs/play.js";
import { PIN_REFUSALS, usePinLock } from "../../libs/federation-pin.js";
import PlayLaunch from "../play/Launch.jsx";
import { FURTHER, Rank } from "../../libs/images.js";
import { useVerticalPager } from "../../libs/pager.js";
import { usePanel } from "../../libs/panel.js";
import { recalledConsole, rememberConsole, rememberTab, tabById, TABS } from "../../libs/tabs.js";
import { Topbar } from "../../shell/Shell.jsx";
import { ICON_BUTTON, STATUS_DOT, useButton } from "../../libs/ui.js";
import { ConsolePreload, useVisual } from "./ConsoleVisual.jsx";
import { LibraryPreload } from "./HeroArt.jsx";
import { deviceOrigin, RemoteDetails } from "./RemoteDetails.jsx";
import Start from "./Start.jsx";
import { GearPage } from "./GearPage.jsx";
import { streamOf, streamOptionsOf, StreamRow, StreamSettings } from "./GameSettings.jsx";
import { withNetworkBitrate } from "../../engine/stream/shared/libs/network-probe.js";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { ITEM_SETTINGS_ICON } from "../../globals/icons.js";

// NIVEAU 1 — LES CONSOLES D'UN ONGLET, UNE PAR ÉCRAN, EN VERTICAL.
//
// Le porteur (2026-11-12) : « au lieu de faire le défilement en horizontal on va
// le faire en vertical » ; HAUT et BAS changent de console, sans jamais bouger
// le focus ; au doigt, l'écran suit le doigt et s'aimante ; à la molette, une
// console par geste (libs/pager.js, le même mouvement que la bibliothèque).
// Plus de bande des consoles en bas. « Bibliothèque » est fixée en bas à gauche ; à la
// manette, rien n'y prend la lumière — GAUCHE et DROITE ne font rien, tout passe par les
// raccourcis. Toucher l'image n'ouvre rien : seul le bouton agit (chantier 53, P12). Sous le nom, l'éditeur et l'année
// du registre, et l'avertissement d'une console expérimentale en petit dessous ;
// derrière, la bande des fonds de la console (ConsoleVisual.jsx). À la manette (le porteur, 2026-11-12) : A ouvre la
// bibliothèque où que soit la lumière (ses réglages : Réglages › Administration › Consoles) ;
// L2/R2 parcourent l'en-tête, Select les réglages, Start En direct (Shell.jsx).
//
// LES CONSOLES SANS JEU (Réglages › Application › Apparence, le porteur, 2026-11-12) — ni ici, ni chez un serveur
// fédéré (data.jsx, libraryCountOf) : si on les cache, le pager, HAUT/BAS et l'adresse ne voient plus que les autres ;
// l'adresse d'une console cachée mène à la plus proche qui reste ; un onglet qui n'en garde aucune le dit. Remote Play
// n'est pas concerné : ses écrans sont des appareils, pas des jeux.
//
// L'ÉCRAN D'UNE CONSOLE REMOTE PLAY (le porteur, 2026-11-14, chantier 53, P12 ; le déroulé de RemotePlay.jsx de la
// webapp) : sa grande image derrière (ConsoleVisual.jsx), puis, en bas, le bouton principal et l'engrenage — pas de
// recherche (« il n'y a pas de bouton search »). LE BOUTON SUIT L'ÉTAT DE LA CONSOLE, poussé par le canal d'état du
// service (use-device-status.js, pas de sondage) — pour celle d'un serveur fédéré, par le sujet `servers/<id>/devices`
// de notre kernel, qui relaie ce que ce serveur pousse (`#750`) :
//   - en veille : « Allumer » (« quand la console est stand by, le bouton Play devient "Turn on" »), qui envoie le
//     réveil ; puis « Allumage… », grisé, jusqu'à ce qu'elle se dise en ligne — 30 secondes au plus, comme la webapp ;
//   - en ligne : « Jouer » (« Quand le statut a changé pour online, alors le bouton Play s'affiche ») ;
//   - une partie en cours sur elle, à quelqu'un d'autre : « Occupée · Regarder », qui la rejoint en spectateur (le
//     porteur : « rajouter le texte "regarder {nom} jouer" risque d'être trop longue. Le mieux c'est de remplacer par un
//     texte générique ») ; la mienne : « Reprendre » ;
//   - hors d'atteinte : « Jouer », grisé (« si la console est hors d'atteinte. Alors le bouton est grisé »).
// L'ENGRENAGE (« le bouton paramètres (info) permet de choisir le flux et de voir les informations de la console
// seulement. Comme pour les game info mais avec moins d'information ») : RemoteGear, plus bas. Le flux y est celui
// de l'utilisateur, retenu dans ce navigateur pour CET appareil, comme celui d'un jeu pour sa console, et il part avec
// la connexion (le porteur, 2026-11-16 : « le flux des Remote Play, même en fédération, se règle dans la fiche de la
// console côté front. C'est l'utilisateur qui choisit. »).

// Ce que l'écran du lancement montre d'une console Remote Play (libs/play.js, launchedGame) : son nom, son genre, sa grande image.
const remoteGame = (plat) => ({ title: plat.name, consoleId: plat.console.id, consoleName: plat.console.name, device: true });

// Le réveil attend au plus 30 s que la console se dise en ligne (WAKE_TIMEOUT_MS de RemotePlay.jsx).
const WAKE_TIMEOUT_MS = 30_000;

// Une bibliothèque se lit d'avance jusqu'à ce nombre de jeux ; au-delà, sa liste pèse des centaines de Ko et se lit quand on l'ouvre.
const READ_AHEAD_GAMES = 2000;

export default function Platforms({ tab }) {
    const { t } = useTranslation();
    const button = useButton();
    const navigate = useNavigate();
    const location = useLocation();
    const params = useParams();
    const family = tabById(tab).family;
    const everything = usePlatforms();
    const { libraryCountOf, refreshCounts, servers, showEmpty, sessions, capabilities, consoles, chosenServer } = useData();
    // L'ÉTAT EN DIRECT DES CONSOLES REMOTE PLAY D'ICI (le canal d'état du service, comme la webapp) : il passe devant la
    // liste lue au démarrage.
    const [live, setLive] = useState({});
    const onDevices = useCallback((list) => setLive(Object.fromEntries((list || []).map((device) => [device.id, device]))), []);
    useDeviceStatus({ onDevicesUpdate: onDevices, onStatusUpdate: onDevices, enabled: family === "remote" && can(capabilities, "spawnsSessions") });
    const inTab = everything.filter((plat) => plat.family === family);

    // L'ÉTAT EN DIRECT DES CONSOLES D'UN SERVEUR FÉDÉRÉ (`#750`, le porteur : « Quand j'allume la PS5 d'un serveur
    // fédéré, ça me dit allumage mais l'état ne change jamais en "jouer" ») : un abonnement par serveur qui en prête une,
    // tant que l'onglet est ouvert. Sa liste, sous ses identifiants, se préfixe ici comme ses parties. Une console qu'il ne
    // pousse plus (lui perdu, elle retirée) n'est plus prête ; un serveur qui ne pousse rien garde l'état de la liste.
    const [federatedLive, setFederatedLive] = useState({});
    const lenders = [...new Set(inTab.map((plat) => plat.device?.serverId).filter(Boolean).map(String))].sort().join("|");

    useEffect(() => {
        if (family !== "remote" || !lenders) {
            return undefined;
        }
        const stops = lenders.split("|").map((serverId) => subscribeFederatedDevices(serverId, (list) => setFederatedLive((previous) => ({
            ...previous,
            [serverId]: Object.fromEntries(list.map((device) => [federatedId(serverId, device.id), device])),
        }))));

        return () => {
            stops.forEach((stop) => stop());
            setFederatedLive({});
        };
    }, [family, lenders]);

    const deviceOf = (plat) => {
        if (!plat?.device) {
            return null;
        }
        const pushed = plat.device.serverId ? federatedLive[String(plat.device.serverId)] : null;

        if (pushed) {
            const { status = "offline", hasActiveSession = false } = pushed[plat.device.id] || {};

            return { ...plat.device, status, hasActiveSession };
        }

        return { ...plat.device, ...(live[plat.device.id] || {}) };
    };
    const shownIn = (list) => (showEmpty ? list : list.filter((plat) => plat.kind !== "console" || libraryCountOf(plat.console.id) !== 0));
    const plats = shownIn(inTab);
    // LA CONSOLE QUE ROUVRIRA CHACUN DES AUTRES ONGLETS : ses images se préchargent aussi (`#1088`).
    const beside = TABS.filter((entry) => entry.id !== tab).flatMap((entry) => {
        const list = shownIn(everything.filter((plat) => plat.family === entry.family));

        return list.find((plat) => plat.id === recalledConsole(entry.id)) || list[0] || [];
    });
    const { user } = useAuth();
    const currentId = useRef(null);
    const platIds = plats.map((plat) => plat.id).join("|");

    useEffect(() => {
        rememberTab(tab);
    }, [tab]);

    useEffect(() => {
        refreshCounts();
    }, [refreshCounts]);

    // L'index d'une console parmi celles affichées ; cachée (sans jeu), celui de la plus
    // proche qui reste dans l'ordre de l'onglet — la suivante d'abord, à égale distance.
    const locate = (id) => {
        const index = id ? plats.findIndex((plat) => plat.id === id) : -1;
        const position = index < 0 && id ? inTab.findIndex((plat) => plat.id === id) : -1;

        if (position < 0) {
            return index;
        }

        for (let distance = 1; distance < inTab.length; distance += 1) {
            for (const near of [inTab[position + distance], inTab[position - distance]]) {
                const found = near ? plats.indexOf(near) : -1;

                if (found >= 0) {
                    return found;
                }
            }
        }

        return -1;
    };

    const pager = useVerticalPager({
        count: plats.length,
        onTarget: (index) => {
            const plat = plats[index];
            currentId.current = plat?.id || null;

            if (plat) {
                rememberConsole(tab, plat.id);

                if (params.id !== plat.id) {
                    navigate(`/${tab}/${plat.id}${window.location.search}`, { replace: true });
                }
            }
        },
    });

    // La position de départ : l'adresse (`/<onglet>/<id>`), sinon la console
    // retenue pour l'onglet, sinon la première ; une liste qui change (les
    // appareils Remote Play arrivent, une console perd son dernier jeu) garde la
    // console affichée, ou la plus proche. `jump` réécrit l'adresse (onTarget).
    useLayoutEffect(() => {
        let index = locate(currentId.current);

        if (index < 0) {
            index = locate(params.id);
        }

        if (index < 0) {
            index = Math.max(0, locate(recalledConsole(tab)));
        }
        pager.jump(index);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [platIds]);

    // Une navigation venue d'ailleurs (le Retour du navigateur) vers une autre console de l'onglet.
    useEffect(() => {
        const index = locate(params.id);

        if (index >= 0 && index !== pager.state.current.target) {
            pager.goTo(index);
        } else if (index >= 0 && plats[index].id !== params.id) {
            navigate(`/${tab}/${plats[index].id}`, { replace: true });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [params.id]);

    // L'écran reste au point neutre : tout passe par les raccourcis.
    useEffect(() => {
        document.activeElement?.blur?.();
    }, []);

    const plat = plats[pager.target];
    // LA CONSOLE REMOTE PLAY D'UN AMI SANS COMPTE CHEZ LUI : « Connexion requise » (libs/federation.js).
    const shownPeer = plat?.kind === "device" ? deviceOf(plat)?.serverId || null : null;
    const shownPeerSession = useFederationSession(shownPeer);

    // LE NOMBRE DE JEUX de la console affichée, ceux que montre sa bibliothèque — ici et chez
    // chaque serveur fédéré (data.jsx, libraryCountOf, la même source que le choix de cacher
    // les consoles vides) : « Bibliothèque (0) » grisée sans jeu ; si le kernel n'a pas
    // répondu, « Bibliothèque » sans nombre, qui s'ouvre quand même.
    const count = plat?.kind === "console" ? libraryCountOf(plat.console.id) : null;

    // ALLUMER une console Remote Play (RemotePlay.jsx de la webapp, wakeDevice) : celle d'ici, ou celle
    // d'un serveur fédéré sous notre compte de là-bas (son identifiant chez lui, sans notre préfixe srv<id>:).
    // Le réveil envoyé, la console a 30 secondes pour se dire en ligne (WAKE_TIMEOUT_MS de la webapp) : le bouton dit
    // « Allumage… » d'ici là, puis « Jouer » dès que son état poussé la dit allumée ; l'attente finie sans elle, il
    // revient à son état.
    const [waking, setWaking] = useState({});

    useEffect(() => {
        const ids = Object.keys(waking);

        if (!ids.length) {
            return undefined;
        }
        const next = Math.min(...ids.map((id) => waking[id]));
        const timer = setTimeout(() => {
            const now = Date.now();
            setWaking((previous) => Object.fromEntries(Object.entries(previous).filter(([, until]) => until > now)));
        }, Math.max(0, next - Date.now()));

        return () => clearTimeout(timer);
    }, [waking]);

    // Allumée, l'attente est finie : une console qui se rendort ensuite redit « Allumer », pas « Allumage… ».
    useEffect(() => {
        const lit = Object.keys(waking).filter((id) => plats.some((entry) => entry.device?.id === id && deviceOf(entry)?.status === "awake"));

        if (lit.length) {
            setWaking((previous) => Object.fromEntries(Object.entries(previous).filter(([id]) => !lit.includes(id))));
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [waking, live, federatedLive]);

    const wake = async (device) => {
        let host = null;

        if (device.serverId) {
            const server = (servers || []).find((entry) => String(entry.id) === String(device.serverId));
            const opened = server ? await peerHost(server) : { ok: false };

            if (!opened.ok) {
                toast(t("rp.wakeNoAccount"), "warning");

                return;
            }
            host = opened.host;
        }
        const answer = await wakeDevice(String(device.id).replace(/^srv\d+:/, ""), host);
        toast(answer.ok ? t("rp.wakeSent") : answer.errorMessage || t("rp.wakeFailed"), answer.ok ? "success" : "danger");

        if (answer.ok) {
            setWaking((previous) => ({ ...previous, [device.id]: Date.now() + WAKE_TIMEOUT_MS }));
        }
    };

    // CE QUE FAIT LE BOUTON D'UNE CONSOLE REMOTE PLAY (voir l'en-tête) : une partie qui tourne sur elle (le pool des
    // parties du kernel, la même preuve que Réglages › Remote Play), sinon son état.
    const remoteAction = (plat) => {
        const device = deviceOf(plat);
        const session = device ? sessions.find((entry) => entry.id === device.id) || null : null;

        if (session) {
            return isOwnSession(session, user?.username) ? { kind: "resume", session } : { kind: "watch", session };
        }

        // POURQUOI ELLE NE SE LANCE PAS (chantier 66) : console désactivée, fédération désactivée, connexion requise, accès
        // restreint — les mêmes mots que le bouton d'un jeu (playBlock). Sa session n'est lue que pour la console affichée.
        if (device) {
            const consoleId = `rp-${String(device.hostType || "").toLowerCase()}`;
            const registered = (consoles || []).find((entry) => entry.id === consoleId);
            const peer = device.serverId ? (servers || []).find((entry) => String(entry.id) === String(device.serverId)) || null : null;
            const block = playBlock({
                console: { id: consoleId, method: "remoteplay", disabled: Boolean(registered?.disabled) },
                user,
                peer,
                peerSession: peer && String(device.serverId) === String(shownPeer) ? shownPeerSession : null,
            });

            if (block) {
                return { kind: block, serverId: device.serverId };
            }
        }

        // UNE CONSOLE REMOTE PLAY EST À TOUT COMPTE VALIDE, sur un serveur comme sur un téléphone (`#757` ; le porteur,
        // 2026-11-17 : « Les consoles fédérées sont accessibles à tout le monde avec un compte. Comme pour le serveur ») :
        // `onlyAdminsLaunch` ne garde que ce qui tourne SUR le téléphone (hostRefusal, les jeux).
        if (device?.status === "awake") {
            return { kind: "play" };
        }

        if (device && waking[device.id] > Date.now()) {
            return { kind: "waking" };
        }

        return device?.status === "standby" ? { kind: "wake" } : { kind: "unreachable" };
    };
    const runRemote = (plat) => {
        const action = remoteAction(plat);
        const back = { state: { back: `${location.pathname}${location.search}`, game: remoteGame(plat) } };

        if (action.kind === "resume") {
            navigate(playPath(action.session.id, { play: true }), back);
        } else if (action.kind === "watch") {
            navigate(playPath(action.session.id), back);
        } else if (action.kind === "play") {
            connect(plat);
        } else if (action.kind === "wake") {
            wake(deviceOf(plat));
        } else if (action.kind === "signIn") {
            navigate(federatedAccountPath(action.serverId));
        }
    };
    const REMOTE_LABELS = { resume: "game.resume", watch: "rp.watchBusy", play: "game.play", waking: "rp.turningOn", wake: "rp.turnOn", unreachable: "game.play", ...PLAY_BLOCK_LABELS };
    // Les états où le bouton ne fait rien : il dit seulement pourquoi.
    const REMOTE_INERT = ["waking", "unreachable", "consoleDisabled", "accessRestricted"];
    // L'engrenage d'une console Remote Play, ouvert sur son écran (`?panel=gear`, puis `stream`).
    const [panel, nav] = usePanel();

    // SE CONNECTER À UN APPAREIL D'ICI (chantier 52, P6) : la commande `launch` du kernel (streamingService
    // de la webapp, la même porte que sa page Remote Play — idempotente : une session qui tourne déjà pour
    // cet appareil revient telle quelle), puis la page de jeu du launcher. Le flux part avec elle : celui que
    // l'utilisateur a choisi dans l'engrenage de CET appareil dans ce navigateur, le défaut (720p à 60) pour le reste
    // (streamOf, comme le lancement d'un jeu), et un débit « Auto » mesuré vers le serveur qui tient la console — le
    // nôtre, ou celui de l'ami (withNetworkBitrate) : la console reçoit ce débit une fois, à l'ouverture de la partie.
    // Le kernel revalide le tout. L'écran du lancement le temps de la réponse (la console peut s'éveiller) ; Annuler
    // arrête la session qui en naîtrait.
    const [connecting, setConnecting] = useState(null);
    const pinLock = usePinLock();
    const connectRun = useRef(null);
    const connect = async (plat) => {
        const device = deviceOf(plat);
        const run = { cancelled: false };
        const shown = remoteGame(plat);
        connectRun.current = run;
        setConnecting({ game: shown, failure: null, conflict: null });
        let answer = null;
        let failure = null;

        // L'APPAREIL D'UN AMI : la même porte chez lui, sous notre compte de là-bas ; la session repart préfixée.
        let host = null;

        if (device.serverId) {
            const server = (servers || []).find((entry) => String(entry.id) === String(device.serverId));
            const opened = server ? await federationSession(server.id) : { ok: false };

            if (!opened.ok) {
                setConnecting({ game: shown, failure: { step: null, error: t("rp.wakeNoAccount") }, conflict: null });

                return;
            }
            host = { serverId: server.id, origin: peerOrigin(server, opened.session), token: opened.session.token, username: opened.session.username,
                accountName: opened.session.displayName || "", pinRequired: Boolean(opened.session.pinRequired), serverName: server.serverHostname || server.hostname || "" };
        }
        // « MON CODE PIN DE FÉDÉRATION » (chantier 107) : l'écran de lancement FERMÉ avant chaque connexion à l'appareil d'un
        // serveur dont la connexion l'exige, et de nouveau tant que ce serveur le refuse (libs/federation-pin.js) ;
        // abandonné, rien ne part.
        let pin = null;

        if (host?.pinRequired) {
            pin = await pinLock.ask(host, false);

            if (pin === null || run.cancelled) {
                return;
            }
        }
        const stream = await withNetworkBitrate(streamOf(plat.id, streamOptionsOf("resolution", true)), host);

        if (run.cancelled) {
            return;
        }

        // LE CODE DE CONNEXION DE LA CONSOLE (`#1071` ; le porteur, 2026-12-28 : « Normalement on devrait avoir l'écran code pin
        // car la PS5 est protégée par un code pin ») : elle le demande pendant le lancement, sur le même écran fermé, avec ses
        // mots à elle. La page ne le retient pas : la partie suivante le redemande, comme la console.
        const askPasscode = (refused) => pinLock.ask(host, refused, {
            label: t("rp.passcodeLabel"), help: t("rp.passcodeHelp", { console: device.hostType || "PlayStation" }), refusal: t("rp.passcodeRefused"),
        });

        for (;;) {
            try {
                answer = await streamingService.startSession(device.hostId, host ? host.username : user?.username, host, stream, pin, { askPasscode });
                failure = null;
            } catch (error) {
                const result = error?.result;

                if (host && PIN_REFUSALS.has(result?.errorCode) && !run.cancelled) {
                    pin = await pinLock.ask(host, result.errorCode === "pinRefused");

                    if (pin === null || run.cancelled) {
                        return;
                    }
                    continue;
                }
                failure = result?.activeSessionId
                    ? { conflict: { id: result.activeSessionId, title: result.activeSessionTitle } }
                    : { error: /(init|ctrl) rejected/.test(error?.message || "") ? t("rp.cooldown") : error?.message || null };
            }
            break;
        }
        // Le lancement est fini : l'écran encore fermé sur un code (la console partie, le temps passé) se rouvre pour le dire.
        pinLock.unlock(null);
        const data = answer?.data || {};
        const sessionId = data.id || data.sessionId || data.session_id || null;

        if (run.cancelled) {
            // Annulée pendant l'attente, la partie née quand même s'arrête, comme celle d'un jeu (libs/play.js).
            if (sessionId) {
                stopSession("remoteplay", sessionId, host ? host.token : readToken(), host).catch(() => {});
            }

            return;
        }
        if (!sessionId) {
            setConnecting({ game: shown, failure: failure?.conflict ? { step: null, error: null } : { step: null, error: failure?.error || answer?.errorMessage || null },
                conflict: failure?.conflict || null });

            return;
        }
        setConnecting(null);
        navigate(playPath(host ? federatedId(host.serverId, sessionId) : sessionId, { play: true }), { state: { back: `${location.pathname}${location.search}`, game: shown } });
    };

    // LE GESTE PRINCIPAL d'une plateforme — celui de son bouton, et de A : la bibliothèque d'une console (sur le dernier
    // jeu regardé, s'il y en a un) ; pour un appareil Remote Play (d'ici ou d'un ami), ce que dit son bouton
    // (remoteAction). Une console Remote Play s'enregistre dans Réglages › Remote Play, plus depuis cet écran.
    const openPlat = (item) => {
        if (!item) {
            return;
        }

        if (item.kind === "console") {
            const game = recalledGame(item.id);
            goDown(navigate, location, `/${tab}/${item.id}/games${game ? `/${encodeURIComponent(game)}` : ""}`);
        } else if (item.kind === "device") {
            runRemote(item);
        }
    };

    useScreenInput({
        // HAUT et BAS changent de console ; GAUCHE et DROITE ne font rien (« on passe que par des shortcuts »). HAUT sur la
        // première console entre dans l'en-tête, au clavier comme à la croix (le porteur, 2026-12-07, `#858`). Sans console,
        // la croix circule dans les lignes de l'écran (Start.jsx).
        direction: (direction) => {
            if (!plats.length) {
                return false;
            }
            document.activeElement?.blur?.();

            if (direction === "up" && pager.target === 0) {
                enterHeader();
            } else if (direction === "up" || direction === "down") {
                pager.step(direction === "down" ? 1 : -1);
            }

            return true;
        },
        // A : la bibliothèque (ou le bouton d'une console Remote Play), où que soit la lumière — sauf sur un autre
        // bouton touché ou cliqué, qui fait le sien.
        activate: (element) => {
            // Un bouton de l'en-tête en lumière (L2 / R2) fait le sien.
            if (!plat || element?.closest(".topbar") || (element?.closest(".pactions") && element.dataset.key !== "b-open" && element.dataset.key !== "b-rp")) {
                return false;
            }

            if (plat.kind !== "console" || count !== 0) {
                openPlat(plat);
            }

            return true;
        },
        // Y : l'engrenage d'une console Remote Play, comme celui d'un jeu.
        y: () => {
            if (plat?.kind === "device") {
                nav.open("gear");
            }
        },
        back: () => {},
    });


    if (!plats.length) {
        // LE SERVEUR EXPLORÉ NE RÉPOND PAS (chantier 107) : il n'a rien montré, ce n'est pas qu'il n'a rien.
        const explored = chosenServer ? servers.find((server) => String(server.id) === chosenServer) : null;

        // LE SERVEUR PRINCIPAL SANS JEU : par où commencer (Start.jsx), une page ; le reste, une phrase au milieu de l'écran.
        if (inTab.length && !unusableServer(explored) && !chosenServer && !CLIENT) {
            return <Start method={tab} tab={tab} />;
        }

        return (
            <main className="screen platforms">
                <Topbar tab={tab} />
                <p className="gf-silence">
                    {unusableServer(explored) ? unusableNotice(t, explored).message
                        : !inTab.length ? t(family === "remote" ? "rp.noneRegistered" : "platforms.noneInTab")
                            : <>{t("platforms.noneWithGames")}<small>{t("platforms.noneWithGamesHint")}</small></>}
                </p>
            </main>
        );
    }
    const geared = ["gear", "stream"].includes(panel) && plat?.kind === "device";

    return (
        <>
            <main className="screen platforms" inert={geared ? "" : undefined} style={geared ? { visibility: "hidden" } : undefined}>
                {!geared && <Topbar tab={tab} />}
                {/* TOUCHER L'IMAGE NE FAIT RIEN (le porteur, 2026-11-14, chantier 53, P12 : « Toucher l'image ne dois pas lancer
                    la console non plus. C'est pareil pour choix console. Seul le bouton doit ouvrir la page ») : un toucher sur
                    l'écran d'une console envoyait le réveil d'une console Remote Play. Le doigt fait défiler les consoles ;
                    seuls le bouton principal et l'engrenage agissent, et A à la manette. */}
                <div className="pager" ref={pager.hostRef}>
                    {pager.visible.map((index) => (
                        <section key={plats[index].id} className="pslide" ref={pager.slideRef(index)}>
                            <Rank.Provider value={pager.rankOf(index)}>
                                <Slide plat={plats[index]} device={deviceOf(plats[index])} />
                            </Rank.Provider>
                        </section>
                    ))}
                </div>
                {/* CE QU'ON OUVRIRA PEUT-ÊTRE, préparé sans rien montrer : le jeu que montrera Bibliothèque, les consoles d'après, celle de chaque autre onglet. */}
                {!connecting && (
                    <>
                        {plat?.kind === "console" && !chosenServer && count > 0 && count <= READ_AHEAD_GAMES && <LibraryPreload key={plat.id} consoleId={plat.console.id} />}
                        {pager.ahead.map((index) => (
                            <Rank.Provider key={plats[index].id} value={pager.rankOf(index)}>
                                <ConsolePreload plat={plats[index]} />
                            </Rank.Provider>
                        ))}
                        <Rank.Provider value={FURTHER}>{beside.map((other) => <ConsolePreload key={other.id} plat={other} />)}</Rank.Provider>
                    </>
                )}
                {/* Le geste de la console affichée, fixé en bas à gauche : Bibliothèque. Ses réglages sont dans
                    Réglages › Administration › Consoles (le porteur, 2026-11-12) ; un appareil Remote Play a son bouton et son
                    engrenage. */}
                <div className="pactions d-flex align-items-center justify-content-between gap-2">
                    {/* UN BOUTON PORTE SOIT UN TEXTE, SOIT UNE ICÔNE (le porteur, 2026-11-13, bricks/) : Bibliothèque,
                        Jouer, Allumer sont des gestes, en texte ; la clé, une icône seule. */}
                    {plat?.kind === "console" ? (
                        <>
                            <button type="button" className={`${button("main")} w-50`} data-nav data-key="b-open" disabled={count === 0} onClick={() => openPlat(plat)}>
                                {count === null ? t("console.library") : t("console.libraryCount", { count })}
                            </button>
                        </>
                    ) : plat?.kind === "device" ? (
                        <>
                            {/* Le bouton suit l'état de la console (remoteAction) ; la clé, ses informations et son flux. */}
                            <button type="button" className={`${button("main")} w-50 text-truncate`} data-nav data-key="b-rp"
                                disabled={REMOTE_INERT.includes(remoteAction(plat).kind)} onClick={() => runRemote(plat)}>
                                {t(REMOTE_LABELS[remoteAction(plat).kind])}
                            </button>
                            <button type="button" className={`${ICON_BUTTON} ${button("round")}`} data-nav data-key="b-info"
                                aria-label={t("gear.title")} title={t("gear.title")} onClick={() => nav.open("gear")}>
                                <i className={`bi ${ITEM_SETTINGS_ICON}`}></i>
                            </button>
                        </>
                    ) : null}
                </div>
                {connecting && (
                    <div className="play">
                        <PlayLaunch game={connecting.game} label={t("rp.connecting")} failure={connecting.failure} conflict={connecting.conflict} lock={pinLock.lock} onUnlock={pinLock.unlock}
                            onConflict={() => {
                                const other = connecting.conflict;
                                setConnecting(null);
                                navigate(playPath(other.id, { play: true }), { state: { back: `${location.pathname}${location.search}` } });
                            }}
                            onCancel={() => {
                                if (connectRun.current) {
                                    connectRun.current.cancelled = true;
                                }
                                setConnecting(null);
                                pinLock.unlock(null);
                            }} />
                    </div>
                )}
            </main>
            {geared && (
                <RemoteGear tab={tab} panel={panel} nav={nav} plat={plat} device={deviceOf(plat)} session={sessions.find((entry) => entry.id === plat.device.id) || null} />
            )}
        </>
    );
}

// Une plateforme : son visuel, son nom, sa ligne (éditeur · année), l'avertissement
// d'une console expérimentale ; pour un appareil Remote Play, son état. Plus d'icône
// de console (le porteur, 2026-11-12 : « on les retire »).
function Slide({ plat, device }) {
    const { t } = useTranslation();
    const { sessions, servers } = useData();
    const visual = useVisual(plat);
    // Une partie en cours sur la console l'emporte sur « En ligne » : quelqu'un y joue.
    const busy = Boolean(device) && sessions.some((session) => session.id === device.id);

    return (
        <>
            <div className="pvis">{visual}</div>
            <div className="pshade"></div><div className="pdim"></div>
            <div className="pinfo">
                {/* Une console Remote Play : sa provenance, au-dessus de son nom, comme celle d'un jeu sur sa fiche. */}
                {device && <div className="fseries" data-key="p-origin">{deviceOrigin(device, servers, t)}</div>}
                <div className="ptitle">
                    <h1 className="pname">{plat.kind === "console" ? plat.console.name : plat.name}</h1>
                </div>
                {plat.kind === "console" && (plat.console.publisher || plat.console.year) && (
                    <div className="pline">
                        {plat.console.publisher && <span>{plat.console.publisher}</span>}
                        {plat.console.year && <span>{plat.console.year}</span>}
                    </div>
                )}
                {/* Une console expérimentale : son avertissement, toujours là, en petit (la manette n'ouvrait pas la bulle). */}
                {plat.kind === "console" && plat.console.experimental && <p className="pnote small mt-2 mb-0">
                    {t(plat.console.gamesOf ? "console.experimentalPortNote" : "console.experimentalNote")}
                </p>}
                {device && (
                    <div className="pline">
                        <span>
                            <span className={`${STATUS_DOT} ${busy ? "bg-danger" : device.status === "awake" ? "bg-success" : device.status === "standby" ? "bg-warning" : "bg-secondary"}`}></span>
                            {busy ? t("rp.status.busy") : t(`rp.status.${device.status}`, { defaultValue: device.status || "" })}
                        </span>
                    </div>
                )}
            </div>
        </>
    );
}

// L'ENGRENAGE D'UNE CONSOLE REMOTE PLAY (le porteur, 2026-11-14, chantier 53, P12 : « le bouton paramètres (info) permet
// de choisir le flux et de voir les informations de la console seulement. Comme pour les game info mais avec moins
// d'information. ») — les pages de l'engrenage d'un jeu (GearPage.jsx), réduites, sa grande image sur leur bande :
//   - `gear` : « Réglages » et son lien « Réglages du flux » ; puis « Informations », son type, son adresse, son état, qui y
//     joue, d'où elle vient (RemoteDetails.jsx) ;
//   - `stream` : le flux d'un jeu (StreamSettings, GameSettings.jsx), le choix de l'UTILISATEUR, retenu dans ce navigateur pour
//     cet appareil (la clé de son écran, `plat.id`), qui part avec la connexion (`connect`, plus haut). Une console d'ici et une
//     console d'un serveur fédéré se règlent de la même façon, par tout compte (le porteur, 2026-11-16 : « C'est l'utilisateur
//     qui choisit. »).
function RemoteGear({ tab, panel, nav, plat, device, session }) {
    const { t } = useTranslation();
    const { servers } = useData();
    const [, redraw] = useState(0);
    const visual = useVisual(plat);
    const light = useRef(null);
    const pages = [{ id: "gear", label: t("gear.title") }, { id: "stream", label: t("gear.stream") }];
    const status = session ? t("rp.status.busy") : t(`rp.status.${device.status}`, { defaultValue: device.status || "" });

    return (
        <GearPage key={panel} tab={tab} pages={pages} page={panel} onPage={nav.swap} onBack={nav.close} light={panel === "gear" ? light.current : null}
            band={{ image: visual, name: plat.name, facts: [deviceOrigin(device, servers, t), status] }}>
            {panel === "stream" ? (
                <StreamSettings choiceKey={plat.id} remotePlay serverId={device.serverId || null} onChanged={() => redraw((value) => value + 1)} />
            ) : (
                <>
                    <Section title={t("gear.settings")} help={t("gear.settingsRemoteHelp")} sense="modify">
                        <Rows>
                            <StreamRow stream={streamOf(plat.id, streamOptionsOf("resolution", true))} onOpen={() => {
                                light.current = "gt-stream";
                                nav.open("stream");
                            }} />
                        </Rows>
                    </Section>
                    <RemoteDetails device={device} session={session} />
                </>
            )}
        </GearPage>
    );
}
