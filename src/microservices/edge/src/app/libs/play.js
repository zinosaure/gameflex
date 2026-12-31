import { useCallback, useEffect, useRef, useState } from "react";
import i18n from "../i18n.js";
import { kernelRequest, kernelTarget } from "./kernel-channel.js";
import { can, loadHostCapabilities } from "./capabilities.js";
import { federatedId } from "./federated-host.js";
import { noGameVideo, readsGameVideo } from "./game-video.js";
import { withStep } from "../engine/stream/shared/hooks/use-launch-progress.js";
import { withNetworkBitrate } from "../engine/stream/shared/libs/network-probe.js";
import { connectedGamepads, gamepadDeviceId, getCachedKeyMapping, loadKeyMapping, menuInputHeld } from "../engine/libs/key-mapping.js";
import { padActionsPressed, padButtons } from "../engine/libs/gamepad-preferences.js";
import { installEmulator, phaseHasSize, phaseText } from "./downloads.js";
import { formatSize } from "./format.js";
import { padsListening } from "./input.js";
import { explained, readToken, romSource } from "./api.js";
import { PIN_REFUSALS, pinStillRequired, usePinLock } from "./federation-pin.js";

// LES COMMANDES D'UNE PARTIE, par le canal du kernel (le centre de messages) : le serveur ET le téléphone les servent sous
// la même forme, la page ne choisit pas lequel lui répond. Elles vivaient dans engine/api/retrogaming.js et
// spawnSessions.js (chantier 85). `host` : la partie vit chez un serveur fédéré (`{origin, token}`, notre compte de
// là-bas) — un jeu fédéré peut s'y émuler (C9-P5).
//
// LE FLUX DE LA CONSOLE DANS CE NAVIGATEUR (#150 ; `streamOf`, GameSettings.jsx), son débit « Auto » déjà mesuré
// (withNetworkBitrate) ; absent, le kernel prend le défaut de toutes les consoles (720p à 60). LA LANGUE DE LA PAGE
// voyage avec chaque lancement (chantier 21) : la console démarre dans la langue de l'application.
const launchSettings = (settings) => ({
    language: i18n.language,
    ...(settings?.resolution ? { resolution: settings.resolution } : {}),
    ...(settings?.frameRate ? { fps: Number(settings.frameRate) } : {}),
    ...(settings?.bitrate && settings.bitrate !== "auto" ? { bitrate: Number(settings.bitrate) } : {}),
});

// Un jeu rétro, rendu `{data: {sessionId}}` avant tout travail WebRTC ; ses étapes reviennent sur le même canal
// (`onProgress`). Chez `host`, `reference` est la sienne (sans le préfixe `srv<id>:` d'ici) et `username` le nom qu'on
// porte chez lui (sa file de joueurs est indexée par nom). `bios` : un BIOS choisi ("" garde celui de la console).
// `pin` : « Mon code PIN de fédération », tapé avant ce lancement quand la connexion l'exige (chantier 107,
// libs/federation-pin.js) ; le kernel de `host` le fait juger, et ne le garde pas. `disk` : le disque interne de la copie
// que la page montre (`#1067`) ; elle se joue, quand le jeu est aussi ailleurs.
export function createSession(consoleId, reference, title, core, bios, username, host = null, settings = null, { onProgress, disk, pin } = {}) {
    return kernelRequest(kernelTarget(host, readToken()), "launch", {
        platform: "retrogaming", consoleId, reference, title, core, bios, username, ...(disk ? { disk } : {}), ...launchSettings(settings), ...(pin ? { pin } : {}),
    }, { onProgress });
}

// Un jeu d'une console récente (streamex) ; `core` : l'émulateur choisi dans la fiche — un serveur qui ne l'a pas le
// refuse au lieu de lancer le sien. `choices` : ce que le préréglage du jeu change pour ce lancement (chantier 95,
// `{values, mods}`), que le kernel revalide.
// `install` : ce lancement installe un jeu PC à l'emplacement `install.disk` (chantier 99, Réglages › PC).
export function launchSession(game, consoleId, token, settings = null, host = null, { onProgress, core, choices, disk, install, pin } = {}) {
    return kernelRequest(kernelTarget(host, token), "launch", {
        platform: "streamex", game, console_id: consoleId, ...(core ? { core } : {}), ...(disk ? { disk } : {}), ...(choices ? { choices } : {}), ...(install ? { install } : {}),
        ...launchSettings(settings), ...(pin ? { pin } : {}),
    }, { onProgress });
}

// L'arrêt pour tout le monde (réservé au propriétaire, le kernel en juge) ; la console Remote Play mise en veille, la
// partie finit quand elle s'éteint (chantier 69).
export const stopSession = (platform, sessionId, token, host = null) => kernelRequest(kernelTarget(host, token), "session.stop", { platform, sessionId });
export const standbyConsole = (sessionId, token, host = null) => kernelRequest(kernelTarget(host, token), "session.standby", { sessionId });

// LANCER UNE PARTIE ET L'OUVRIR — la page de jeu du launcher (chantier 52), à la place de celle de la
// webapp.
//
//   /play/<session>             la page d'une partie : on y arrive en spectateur ;
//     ?play=1                   … pour y jouer : l'INTENTION de prendre la manette, demandée une
//                               fois à la session (le child en décide), puis retirée de l'adresse —
//                               un lien recopié de la barre reste un lien pour regarder ;
//     ?launch=<id>              … juste lancée d'ici : ses étapes, déjà commencées, s'y poursuivent
//                               jusqu'à la première image du jeu (#191) ;
//     ?state=<emplacement>      … l'état à charger une fois l'émulateur parti (rétro : le moteur le
//                               lit dans l'adresse, use-retrogaming-streaming-connection.js).
//
// D'où l'on vient voyage dans l'historique (`state.back`), pas dans l'adresse : quitter y ramène. Le jeu aussi (`state.game`,
// launchedGame) : la page de jeu a son image et son titre avant d'avoir retrouvé la partie.

export function playPath(sessionId, { play = false, launch = null, state = null } = {}) {
    const params = new URLSearchParams();

    if (play) {
        params.set("play", "1");
    }
    if (launch) {
        params.set("launch", launch);
    }
    if (state != null && state !== "") {
        params.set("state", String(state));
    }
    const query = params.toString();

    return `/play/${encodeURIComponent(sessionId)}${query ? `?${query}` : ""}`;
}

// CE QUE L'ÉCRAN DU LANCEMENT MONTRE DE CE QU'ON LANCE (screens/play/Launch.jsx) : son titre, sa console, et son image — celle du jeu
// (`reference`, `source`), sinon celle de la console ; `device` : une console Remote Play. `host` : le serveur ami chez qui il se lance.
export const launchedGame = (console, rom, host = null) => ({
    title: rom?.title || console?.name || "", consoleId: console?.id || "", consoleName: rom?.title ? console?.name || "" : "", reference: rom?.reference || "", source: romSource(rom),
    host: host?.origin || "",
});

// La même chose d'une partie qui existe : celle qu'on rejoint, ou une page ouverte par son lien.
export const sessionGame = (session, consoles = []) => {
    const device = session.platform === "remoteplay";
    const id = String(session.consoleId || "");
    const consoleId = device && !id.startsWith("rp-") ? `rp-${id}` : id;

    return { title: session.title || "", consoleId, consoleName: consoles.find((entry) => entry.id === consoleId)?.name || "", device,
        reference: device ? "" : session.reference || session.romReference || "", source: romSource(session), host: "" };
};

// LE LANCEMENT, DÈS LE CLIC (#287) : la commande `launch` du canal du kernel, dont les étapes arrivent
// pendant qu'on attend sa réponse — un conteneur qui démarre se compte en secondes. L'écran les montre
// (screens/play/Launch.jsx), puis la page de jeu les reprend. Les mêmes appels que la webapp : `createSession`
// pour un jeu rétro, `launchSession` pour une console récente — sauf chez un hôte qui ne fait pas
// naître de conteneurs (un téléphone, `spawnsSessions` faux), où la console récente part comme un jeu
// rétro (son émulateur est embarqué).
//
// ANNULER pendant l'attente n'interrompt pas le kernel : la partie qui en naît est arrêtée dès sa
// réponse.
//
// `start({ console, rom, core, bios, choices, settings, username, host })` rend `{ ok, sessionId, launchId, game }`, ou
// `{ ok: false, errorMessage, conflict }` — `conflict` : la partie qu'on joue déjà ailleurs.
//
// `settings` — le flux de la console dans ce navigateur (`streamOf`, GameSettings.jsx). Un débit « Auto » s'y mesure
// ici, l'écran du lancement déjà là, vers le serveur qui servira la partie : le nôtre, ou l'ami chez qui elle part
// (`withNetworkBitrate`, le porteur, 2026-11-16 : « Le auto s'align sur le débit du réseau »).
//
// `host` — LE JEU EST CHEZ UN AMI, C'EST LUI QUI LE LANCE (C9-P5) : `{serverId, origin, token, username}`,
// notre compte de chez lui. Même commande, à qui on la demande : la référence est LA SIENNE (sans notre
// préfixe `srv<id>:`), le nom celui qu'on porte chez lui, et la session qui en naît repart préfixée — deux
// serveurs frappent les mêmes identifiants. Pas de suivi du lancement (son kernel, pas le nôtre).
//
// « MON CODE PIN DE FÉDÉRATION » (chantier 107) : une partie chez un serveur dont la connexion l'exige ouvre l'écran de
// lancement FERMÉ (`host.pinRequired`, relue chez lui : pinStillRequired ; `pinLock.lock` ; libs/federation-pin.js), avant
// tout le reste, et de nouveau tant que ce serveur refuse le code ; abandonné, rien ne part. Le code ne se retient pas :
// la partie suivante le redemande.
//
// L'ÉMULATEUR QUI MANQUE S'INSTALLE ICI, ET LE JEU PART (chantier 111, `#1038`) : le kernel le nomme dans son refus, l'écran attend
// le geste d'un administrateur (« Installer l'émulateur et jouer », `install`), montre la source officielle qui descend, puis
// relance ce même lancement. Un échec mène à la page de ses émulateurs, où il y a d'autres sources. L'écran quitté, ce qui
// descend continue, comme depuis les Réglages : En direct le montre.
export function useLaunch() {
    const [screen, setScreen] = useState(null);
    const runRef = useRef(null);
    const installAnswer = useRef(null);
    const pinLock = usePinLock();
    const { ask: askPin, unlock: answerPin } = pinLock;

    const start = useCallback(async ({ console, rom, core, bios, choices = null, install = null, settings, username, host = null }) => {
        const run = { cancelled: false, failure: null };
        let pin = null;

        const game = launchedGame(console, rom, host);

        runRef.current = run;
        setScreen({ game, steps: [], failure: null });

        // UN NAVIGATEUR QUI NE LIRAIT PAS L'IMAGE NE LANCE RIEN (`#1023`), et l'écran dit pourquoi.
        if (!(await readsGameVideo())) {
            setScreen((current) => (current && runRef.current === run ? { ...current, failure: { step: null, error: noGameVideo() } } : current));

            return { ok: false, errorMessage: noGameVideo(), conflict: null };
        }

        if (host?.pinRequired && await pinStillRequired(host)) {
            pin = await askPin(host, false);

            if (pin === null || run.cancelled) {
                return { ok: false, cancelled: true };
            }
        }
        const update = (change) => {
            if (runRef.current === run) {
                setScreen((current) => (current ? { ...current, ...change(current) } : current));
            }
        };

        await loadHostCapabilities();
        // L'ÉMULATEUR QUI MANQUE ICI (le porteur, 2026-12-07, `#869` : « rajouter le bouton qui va directement vers la page
        // du settings/consoles/emulators ») : le refus `emulator_missing` garde sa console, et l'écran mène à ses émulateurs.
        // Pas chez un serveur fédéré : ce qui lui manque ne s'installe pas d'ici. `name` : ce qu'il faut installer, que dit sa
        // réponse ; sans lui, le bouton mène à la page.
        const missing = (code, name = "") => (code === "emulator_missing" && !host ? { consoleId: console.id, streamex: console.method === "streamex", name } : null);
        // LE BIOS QUI MANQUE ne se télécharge pas : l'écran mène à la page qui dit lesquels, et où les poser.
        const lacking = (code) => (code === "bios_missing" && !host ? { consoleId: console.id } : null);
        // LA CONSOLE QUI N'EST PAS SUR CE SERVEUR (`#1053`), de même : sa page donne la commande qui l'y met.
        const absent = (code) => (code === "image_missing" && !host && console.method === "streamex" ? { consoleId: console.id } : null);
        const spawns = console.method === "streamex" && (Boolean(host) || can("spawnsSessions"));
        const platform = spawns ? "streamex" : "retrogaming";
        const progress = {
            onProgress: (message) => {
                // Un serveur d'avant envoie un premier message vide, l'identifiant du lancement (son écran s'y branchait).
                if (!message) {
                    return;
                }
                // UN REFUS N'A PAS D'ÉTAPE (`#1002`) : le kernel n'en donne une qu'à ce qui a cassé (launch_progress.go,
                // settle), et l'écran ne propose « Signaler l'erreur » que pour elle. Un code PIN refusé, une partie déjà
                // en cours : rien à ajouter aux étapes.
                if (message.type === "failed") {
                    run.failure = { step: message.step || null, error: explained(message.errorCode || "", message.error || "") || null,
                        emulator: missing(message.errorCode), bios: lacking(message.errorCode), console: absent(message.errorCode) };
                }
                update((current) => ({
                    steps: message.step
                        ? withStep(current.steps, { step: message.step, detail: message.detail || null, state: message.type === "failed" ? "error" : "done", at: message.at || null })
                        : current.steps,
                    failure: message.type === "failed" ? run.failure : current.failure,
                }));
            },
        };
        const reference = host ? String(rom.reference).replace(/^srv:?\d+:/, "") : rom.reference;
        // Deux consoles peuvent avoir un jeu du même titre : un jeu de « PC (Ports) » se désigne par sa référence.
        const named = console.gamesOf ? reference : rom.title;
        const stream = await withNetworkBitrate(settings, host);

        if (run.cancelled) {
            return { ok: false, cancelled: true };
        }
        // Le disque d'un ami ne regarde que lui : sa fiche ne le dit pas, et son kernel choisit.
        const disk = host ? "" : rom.disk;
        const send = (typed) => (spawns
            ? launchSession(named, console.id, readToken(), stream, host, { ...progress, core, choices, disk, install, pin: typed })
            : createSession(console.id, reference, rom.title, core || "", bios || "", host ? host.username : username, host, stream, { ...progress, disk, pin: typed }));
        let result = await send(pin);

        // Un code refusé (ou une session qui ne savait pas qu'il est exigé) : l'écran se referme pour le nouvel essai, le
        // refus dans sa section.
        while (host && PIN_REFUSALS.has(result?.errorCode) && !run.cancelled) {
            run.failure = null;
            update(() => ({ steps: [], failure: null }));
            pin = await askPin(host, result.errorCode === "pinRefused");

            if (pin === null || run.cancelled) {
                return { ok: false, cancelled: true };
            }
            result = await send(pin);
        }

        while (missing(result?.errorCode) && result.emulator && !run.cancelled) {
            const emulator = missing(result.errorCode, result.emulator);

            run.failure = { step: null, error: result.errorMessage || null, emulator };
            update(() => ({ steps: [], failure: run.failure }));

            if (!(await new Promise((resolve) => { installAnswer.current = resolve; }))) {
                return { ok: false, cancelled: true };
            }
            const told = (step) => update(() => ({ failure: null, steps: [{ step: "emulator.installing", detail: installDetail(step), share: installShare(step), state: "done" }] }));
            told({});
            const installed = await installEmulator(emulator.consoleId, emulator.name, told);

            if (run.cancelled) {
                return { ok: false, cancelled: true };
            }
            if (!installed.ok) {
                run.failure = { step: null, error: installed.errorMessage || null, emulator: { ...emulator, name: "" }, title: "emulatorFailed" };
                update(() => ({ steps: [], failure: run.failure }));

                return { ok: false, errorMessage: installed.errorMessage, conflict: null };
            }
            run.failure = null;
            update(() => ({ steps: [], failure: null }));
            result = await send(pin);
        }
        const sessionId = result?.ok ? (result.data?.sessionId || result.data?.session_id) : null;

        if (run.cancelled) {
            if (sessionId) {
                stopSession(platform, sessionId, host ? host.token : readToken(), host).catch(() => {});
            }

            return { ok: false, cancelled: true };
        }

        if (!sessionId) {
            // Une étape en erreur garde l'écran (la croix, « Signaler ») ; un refus sans étape se dit. La partie déjà en cours
            // chez un hôte fédéré repart préfixée, comme celle qu'on y lance : c'est le préfixe qui dit chez qui l'ouvrir.
            const conflict = result?.activeSessionId
                ? { id: host ? federatedId(host.serverId, result.activeSessionId) : result.activeSessionId, platform: result.activeSessionPlatform, title: result.activeSessionTitle }
                : null;

            if (!run.failure) {
                update(() => ({ failure: { step: null, error: result?.errorMessage || null, emulator: missing(result?.errorCode), bios: lacking(result?.errorCode),
                    console: absent(result?.errorCode) }, conflict }));
            }

            return { ok: false, errorMessage: result?.errorMessage || "", conflict };
        }

        return { ok: true, sessionId: host ? federatedId(host.serverId, sessionId) : sessionId, launchId: host ? null : result.launchId || null, game };
    }, [askPin]);

    const answerInstall = (accepted) => {
        installAnswer.current?.(accepted);
        installAnswer.current = null;
    };
    // Annuler abandonne aussi le code attendu, et l'installation proposée : l'écran se quitte toujours pareil.
    const cancel = useCallback(() => {
        if (runRef.current) {
            runRef.current.cancelled = true;
        }
        runRef.current = null;
        setScreen(null);
        answerPin(null);
        answerInstall(false);
    }, [answerPin]);

    const close = useCallback(() => {
        runRef.current = null;
        setScreen(null);
    }, []);

    return { screen, lock: pinLock.lock, unlock: answerPin, install: () => answerInstall(true), start, cancel, close };
}

// Où en est l'émulateur qui descend : l'étape, et les octets reçus (les mots de DownloadRow).
const installDetail = ({ phase = "", received = 0, total = 0 }) => [i18n.t(phaseText({ phase })), phaseHasSize({ phase }) && received
    ? (total ? i18n.t("consoles.receivedOf", { received: formatSize(received), total: formatSize(total) }) : i18n.t("consoles.received", { received: formatSize(received) }))
    : null].filter(Boolean).join(" • ");

// Et la part qu'il en a : la bande de l'écran se remplit d'autant. `null` quand la source ne dit pas le total.
const installShare = ({ phase = "", received = 0, total = 0 }) => (phaseHasSize({ phase }) && total > 0 ? Math.min(1, received / total) : null);

// LES ACTIONS DES BOUTONS HOME, M1 ET M2, À LA MANETTE (#105) : ouvrir le menu (Home par défaut, sur toutes les
// plateformes, `#880`), le retour rapide, une sauvegarde rapide… — un appui, l'action de chaque manette, `onAction(action)`
// (PlayShell.jsx la fait). Le bouton d'un rôle n'atteint pas le jeu (padButtons le lit lâché, sur les trois
// plateformes) ; il faut le relâcher pour réarmer. Toutes les manettes branchées comptent, pas les manettes virtuelles du
// serveur (connectedGamepads les écarte). Échap ouvre le menu sur-le-champ (PlayShell.jsx).
// UNE TOUCHE RÉGLÉE SUR HOME (`#946`, issue #130) ouvre aussi le menu : celle de la correspondance de chaque manette pour
// la manette virtuelle que lit la partie (`controllerName`, Menu.jsx `padControllerOf`), lue une fois par manette.
// LE MENU OUVERT, HOME LE REFERME (`#1031` ; le porteur, 2026-12-28 : « le bouton Home doit ouvrir le menu et aussi le
// fermer ») : les manettes se lisent toujours, et c'est la page qui décide. `navigating` : le menu est ouvert ; une touche
// réglée sur HOME qui sert à y naviguer (MENU_BUTTONS) garde alors ce sens-là. Pendant qu'une ligne écoute un bouton à
// régler (padsListening), rien : ce bouton est la réponse attendue.
const MENU_BUTTONS = new Set([0, 1, 2, 3, 12, 13, 14, 15]);

export function usePadActions(onAction, { controllerName = null, navigating = false } = {}) {
    const latest = useRef({});
    latest.current = { onAction, navigating };

    useEffect(() => {
        let raf;
        let held = new Set();
        const loaded = new Set();
        const menuHeld = (pad) => {
            if (!controllerName) {
                return false;
            }
            const deviceId = gamepadDeviceId(pad);

            if (!loaded.has(deviceId)) {
                loaded.add(deviceId);
                loadKeyMapping(deviceId, controllerName).catch(() => {});
            }
            const down = new Set(padButtons(pad).flatMap((button, index) => (button?.pressed && !(latest.current.navigating && MENU_BUTTONS.has(index)) ? [String(index)] : [])));

            return menuInputHeld(getCachedKeyMapping(deviceId, controllerName), down);
        };
        const tick = () => {
            const now = new Set(connectedGamepads().flatMap((pad) => [...padActionsPressed(pad), ...(menuHeld(pad) ? ["menu"] : [])]
                .map((action) => `${pad.index}:${action}`)));

            now.forEach((key) => !held.has(key) && !padsListening() && latest.current.onAction(key.slice(key.indexOf(":") + 1)));
            held = now;
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);

        return () => cancelAnimationFrame(raf);
    }, [controllerName]);
}
