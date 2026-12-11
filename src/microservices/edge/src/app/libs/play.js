import { useCallback, useEffect, useRef, useState } from "react";
import i18n from "../i18n.js";
import { kernelRequest, kernelTarget } from "./kernel-channel.js";
import { can, loadHostCapabilities } from "./capabilities.js";
import { federatedId } from "./federated-host.js";
import { withStep } from "../engine/stream/shared/hooks/use-launch-progress.js";
import { withNetworkBitrate } from "../engine/stream/shared/libs/network-probe.js";
import { connectedGamepads, gamepadDeviceId, getCachedKeyMapping, loadKeyMapping, menuInputHeld } from "../engine/libs/key-mapping.js";
import { padActionsPressed, padButtons } from "../engine/libs/gamepad-preferences.js";
import { explained, readToken, tokenUsername } from "./api.js";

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
export function createSession(consoleId, reference, title, core, bios, username, host = null, settings = null, { onProgress } = {}) {
    return kernelRequest(kernelTarget(host, readToken()), "launch", {
        platform: "retrogaming", consoleId, reference, title, core, bios, username, ...launchSettings(settings),
    }, { onProgress });
}

// Un jeu d'une console récente (streamex) ; `core` : l'émulateur choisi dans la fiche — un serveur qui ne l'a pas le
// refuse au lieu de lancer le sien. `choices` : ce que le préréglage du jeu change pour ce lancement (chantier 95,
// `{values, mods}`), que le kernel revalide.
// `install` : ce lancement installe un jeu PC à l'emplacement `install.disk` (chantier 99, Réglages › PC).
export function launchSession(game, consoleId, token, settings = null, host = null, { onProgress, core, choices, install } = {}) {
    return kernelRequest(kernelTarget(host, token), "launch", {
        platform: "streamex", game, console_id: consoleId, ...(core ? { core } : {}), ...(choices ? { choices } : {}), ...(install ? { install } : {}),
        ...launchSettings(settings),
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
//                               jusqu'à la première image du jeu (#191), sur le fond de l'intro ;
//     ?state=<emplacement>      … l'état à charger une fois l'émulateur parti (rétro : le moteur le
//                               lit dans l'adresse, use-retrogaming-streaming-connection.js).
//
// D'où l'on vient voyage dans l'historique (`state.back`), pas dans l'adresse : quitter y ramène.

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
// `start({ console, rom, core, bios, choices, settings, username, host })` rend `{ ok, sessionId, launchId }`, ou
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
export function useLaunch() {
    const [screen, setScreen] = useState(null);
    const runRef = useRef(null);

    const start = useCallback(async ({ console, rom, core, bios, choices = null, install = null, settings, username, host = null }) => {
        const run = { cancelled: false, failure: null };
        runRef.current = run;
        setScreen({ title: rom.title, steps: [], failure: null, backdrop: null });
        const update = (change) => {
            if (runRef.current === run) {
                setScreen((current) => (current ? { ...current, ...change(current) } : current));
            }
        };

        await loadHostCapabilities();
        // L'ÉMULATEUR QUI MANQUE ICI (le porteur, 2026-12-07, `#869` : « rajouter le bouton qui va directement vers la page
        // du settings/consoles/emulators ») : le refus `emulator_missing` garde sa console, et l'écran mène à ses émulateurs.
        // Pas chez un serveur fédéré : ce qui lui manque ne s'installe pas d'ici.
        const missing = (code) => (code === "emulator_missing" && !host ? { consoleId: console.id, streamex: console.method === "streamex" } : null);
        const spawns = console.method === "streamex" && (Boolean(host) || can("spawnsSessions"));
        const platform = spawns ? "streamex" : "retrogaming";
        // LE FOND D'ABORD (chantier 35) : le premier message donne l'identifiant du lancement — l'écran
        // se branche sur son flux, où la passerelle tient l'image de l'intro.
        const progress = {
            onProgress: (message, frame) => {
                if (frame?.launchId) {
                    update((current) => (current.backdrop ? {} : { backdrop: { launch: { streamId: frame.launchId, host: host ? { origin: host.origin, token: host.token } : null,
                        username: (host ? host.username : tokenUsername()) || null } } }));
                }
                if (!message) {
                    return;
                }
                if (message.type === "failed") {
                    run.failure = { step: message.step, error: explained(message.errorCode || "", message.error || "") || null, emulator: missing(message.errorCode) };
                }
                update((current) => ({
                    steps: withStep(current.steps, { step: message.step, detail: message.detail || null, state: message.type === "failed" ? "error" : "done", at: message.at || null }),
                    failure: message.type === "failed" ? run.failure : current.failure,
                }));
            },
        };
        const reference = host ? String(rom.reference).replace(/^srv:?\d+:/, "") : rom.reference;
        const stream = await withNetworkBitrate(settings, host);

        if (run.cancelled) {
            return { ok: false, cancelled: true };
        }
        const result = spawns
            ? await launchSession(rom.title, console.id, readToken(), stream, host, { ...progress, core, choices, install })
            : await createSession(console.id, reference, rom.title, core || "", bios || "", host ? host.username : username, host, stream, progress);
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
                update(() => ({ failure: { step: null, error: result?.errorMessage || null, emulator: missing(result?.errorCode) }, conflict }));
            }

            return { ok: false, errorMessage: result?.errorMessage || "", conflict };
        }

        return { ok: true, sessionId: host ? federatedId(host.serverId, sessionId) : sessionId, launchId: host ? null : result.launchId || null };
    }, []);

    const cancel = useCallback(() => {
        if (runRef.current) {
            runRef.current.cancelled = true;
        }
        runRef.current = null;
        setScreen(null);
    }, []);

    const close = useCallback(() => {
        runRef.current = null;
        setScreen(null);
    }, []);

    return { screen, start, cancel, close };
}

// LES ACTIONS DES BOUTONS HOME, M1 ET M2, À LA MANETTE (#105) : ouvrir le menu (Home par défaut, sur toutes les
// plateformes, `#880`), le retour rapide, une sauvegarde rapide… — un appui, l'action de chaque manette, `onAction(action)`
// (PlayShell.jsx la fait). Le bouton d'un rôle n'atteint pas le jeu (padButtons le lit lâché, sur les trois
// plateformes) ; il faut le relâcher pour réarmer. Toutes les manettes branchées comptent, pas les manettes virtuelles du
// serveur (connectedGamepads les écarte). Échap ouvre le menu sur-le-champ (PlayShell.jsx).
// UNE TOUCHE RÉGLÉE SUR HOME (`#946`, issue #130) ouvre aussi le menu : celle de la correspondance de chaque manette pour
// la manette virtuelle que lit la partie (`controllerName`, Menu.jsx `padControllerOf`), lue une fois par manette.
export function usePadActions(enabled, onAction, controllerName = null) {
    const onActionRef = useRef(onAction);
    onActionRef.current = onAction;

    useEffect(() => {
        if (!enabled) {
            return undefined;
        }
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
            const down = new Set(padButtons(pad).flatMap((button, index) => (button?.pressed ? [String(index)] : [])));

            return menuInputHeld(getCachedKeyMapping(deviceId, controllerName), down);
        };
        const tick = () => {
            const now = new Set(connectedGamepads().flatMap((pad) => [...padActionsPressed(pad), ...(menuHeld(pad) ? ["menu"] : [])]
                .map((action) => `${pad.index}:${action}`)));

            now.forEach((key) => !held.has(key) && onActionRef.current(key.slice(key.indexOf(":") + 1)));
            held = now;
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);

        return () => cancelAnimationFrame(raf);
    }, [enabled, controllerName]);
}
