import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { SessionPoolProvider, isOwnSession, useResolvedSession } from "../../libs/session-pool.js";
import { useDownloadProgress } from "../../engine/libs/device-stream.js";
import { federatedHostOf, parseFederatedId } from "../../libs/federated-host.js";
import { clearStreamBase, setStreamBase } from "../../libs/server-base.js";
import { kernelSnapshot } from "../../libs/kernel-channel.js";
import { loadHostCapabilities } from "../../libs/capabilities.js";
import { useLaunchProgress } from "../../engine/stream/shared/hooks/use-launch-progress.js";
import { sessionGame, stopSession } from "../../libs/play.js";
import { withDrawnPad } from "../../engine/stream/streamex/pc-games.js";
import { GamepadProvider } from "../../engine/hooks/use-gamepad.jsx";
import { readToken, reportPresence } from "../../libs/api.js";
import { useAuth, useConsoles } from "../../libs/data.jsx";
import { focusElement, useScreenInput } from "../../libs/input.js";
import PlayLaunch, { LaunchFrame } from "./Launch.jsx";
import PlayShell from "./PlayShell.jsx";
import { useButton } from "../../libs/ui.js";
import { noGameVideo, readsGameVideo } from "../../libs/game-video.js";
import { lendScreen } from "../../libs/fullscreen.js";
import { pagePath } from "../../libs/server-route.js";

// LA PAGE D'UNE PARTIE — /play/<session> (libs/play.js) — pour les trois plateformes, pour jouer comme
// pour regarder. Aucun rôle dans l'adresse : propriétaire, joueur ou spectateur, c'est le serveur qui le
// dit (`session.me`, puis le child). `?play=1` n'est qu'une intention.
//
// Cette route trouve la session (le pool des parties, celui de la webapp), son hôte quand elle vit
// ailleurs (un serveur fédéré, `srv<id>:…`), et suit le
// lancement en cours ; la coquille (PlayShell.jsx) fait le reste.
export default function Play() {
    const game = useLocation().state?.game || null;
    // Les capacités de l'hôte, que le moteur lit (`can`) : lues une fois, comme la webapp au démarrage.
    const [ready, setReady] = useState(false);

    useEffect(() => {
        loadHostCapabilities().finally(() => setReady(true));
    }, []);

    // L'ÉCRAN D'AVANT LA PARTIE (`#906` ; le porteur, 2026-12-08 : « Une fois quitter la partie on retourne comme
    // avant ») : la rotation et le plein écran choisis dans la partie ne valent que pour elle. La page quittée, quelle
    // qu'en soit la façon (Quitter, le retour, la fin de la session, une autre adresse), l'orientation de Réglages ›
    // Application revient, et le plein écran tel qu'il était en ouvrant la page.
    useEffect(lendScreen, []);

    if (!ready) {
        return <div className="play"><LaunchFrame game={game} /></div>;
    }

    return (
        <SessionPoolProvider>
            <PlayRoute />
        </SessionPoolProvider>
    );
}

// LA FIN D'UNE PARTIE, OU CE QUI L'EMPÊCHE — dite en clair, et un bouton pour partir (B aussi), sur le cadre du lancement : le jeu
// qu'on quitte, ses bandes éteintes.
function PlayEnd({ game, reason, onLeave }) {
    const { t } = useTranslation();
    const button = useButton();
    const leave = useRef(null);

    useScreenInput({ back: onLeave, switchTab: () => {}, select: () => {}, start: () => {} });

    useEffect(() => {
        focusElement(leave.current, true);
    }, []);

    return (
        <div className="play">
            <LaunchFrame game={game}>
                <div className="launch-step" role="alert">
                    <b>{reason}</b>
                    <div className="launch-gestures"><button type="button" ref={leave} className={button("main")} data-nav data-key="pe-leave" onClick={onLeave}>{t("play.back")}</button></div>
                </div>
            </LaunchFrame>
        </div>
    );
}

function PlayRoute() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const location = useLocation();
    const { user } = useAuth();
    const authToken = readToken();
    const { sessionId: rawSessionId } = useParams();
    const [searchParams, setSearchParams] = useSearchParams();

    // L'INTENTION DE JOUER, lue À CHAQUE RENDU (jamais figée au montage) ; dépensée, elle quitte
    // l'adresse : le lien recopié reste un lien pour regarder.
    const wantsPlay = searchParams.get("play") === "1";
    // Le remplacement efface l'entrée de garde du retour arrière (#840, plus bas) : elle est remise aussitôt.
    const dropPlayIntent = useCallback(() => {
        const guarded = window.history.state?.gameflexGuard;
        setSearchParams((params) => {
            params.delete("play");

            return params;
        }, { replace: true, state: location.state });
        if (guarded) {
            window.history.replaceState({ ...window.history.state, gameflexGuard: true }, "");
        }
    }, [setSearchParams, location.state]);

    // LE LANCEMENT EN COURS (#191) : on arrive ici avec sa réponse, et ses étapes se poursuivent.
    const launchId = searchParams.get("launch");
    const { steps: launchSteps, failure: launchFailure } = useLaunchProgress(launchId, authToken);

    // UNE SESSION QUI VIT CHEZ UN SERVEUR FÉDÉRÉ (C9-P4c) : son préfixe dit chez qui ; l'adresse et le
    // jeton se demandent à notre kernel, jamais à l'adresse qu'on nous tend.
    const [federatedHost, setFederatedHost] = useState(null);
    const federatedId = useMemo(() => parseFederatedId(rawSessionId), [rawSessionId]);

    useEffect(() => {
        if (!federatedId) {
            setFederatedHost(null);

            return undefined;
        }
        let cancelled = false;
        federatedHostOf(rawSessionId).then((found) => {
            if (!cancelled) {
                setFederatedHost(found);
            }
        });

        return () => {
            cancelled = true;
        };
    }, [rawSessionId, federatedId]);

    // Tant que la page montre une partie d'ailleurs, TOUTES ses adresses visent l'hôte — le temps de la page.
    useEffect(() => {
        if (!federatedHost?.link) {
            return undefined;
        }
        setStreamBase(federatedHost.link, federatedHost.token, federatedHost.username);

        return () => clearStreamBase();
    }, [federatedHost]);

    // L'identifiant tel que l'hôte le connaît ; nul tant que l'hôte n'est pas résolu.
    const lookupSessionId = federatedId ? (federatedHost ? federatedId.id : null) : rawSessionId;
    // Ce qui descend (l'application Android) : l'attente de la session ne compte pas pendant ce temps.
    const downloadProgress = useDownloadProgress();
    const { session: resolvedSession, isRequestTimeout } = useResolvedSession(lookupSessionId, {
        host: federatedHost?.link ? { origin: federatedHost.link, token: federatedHost.token } : null,
        waitingOn: downloadProgress,
    });
    // Le jeu que montre l'écran du lancement : celui d'où l'on vient (libs/play.js, launchedGame), sinon celui de la partie trouvée.
    const consoles = useConsoles();
    const came = location.state?.game || null;
    const game = useMemo(() => came || (resolvedSession ? sessionGame(resolvedSession, consoles) : null), [came, resolvedSession, consoles]);
    // L'INVITÉ ANONYME D'UN AUTRE APPAREIL EST PARTI (`#756`) : sa branche (`?guest=1&host=…`, deviceSession.js) demandait
    // un jeton de joueur au téléphone sans compte. Comme au serveur, on regarde sans compte et on joue avec le sien. Un jeu PC
    // ou Steam montre la manette que CE joueur a choisie.
    const session = useMemo(() => withDrawnPad(resolvedSession), [resolvedSession]);

    // Chez un hôte fédéré, c'est SON jeton et SON nom qui valent (#235) — jamais le nôtre, qu'il ne sait pas lire.
    const token = federatedId ? (federatedHost?.token || "") : authToken;
    // REGARDER SANS COMPTE (`#747`, le « watch » grand public, celui du Chromecast) : aucun jeton chez l'hôte de la
    // partie — un lien ouvert sans être connecté, ou un serveur fédéré où l'on n'a pas collé de compte. On voit la
    // vidéo, on ne rejoint pas : la coquille n'ouvre ni le canal de la partie ni ses entrées, et son menu se réduit.
    const watchOnly = !token;
    const shellUser = useMemo(() => (federatedHost ? { ...user, username: federatedHost.username || "" } : user), [federatedHost, user]);

    // QUITTER LA PAGE, C'EST QUITTER LA SESSION — et cette route est la seule dont la vie veut dire ça.
    // pagehide pour la vraie page qui s'en va, le démontage pour une navigation. Toujours déconnecter,
    // jamais arrêter : la partie continue pour les autres.
    const leaveRef = useRef(null);
    useEffect(() => {
        const leave = () => leaveRef.current?.();
        window.addEventListener("pagehide", leave);

        return () => {
            window.removeEventListener("pagehide", leave);
            leave();
        };
    }, []);

    const watchingRef = useRef(false);
    const handleWatchingChange = useCallback((watching) => {
        watchingRef.current = watching;
    }, []);
    const reportPlaying = useCallback((played, watching) => reportPresence({
        type: "playing",
        sessionId: played.id,
        platform: played.platform,
        consoleId: played.consoleId,
        reference: played.reference || null,
        role: watching ? "spectator" : "player",
    }), []);
    const reportIdle = useCallback(() => reportPresence({ type: "idle" }), []);

    const [terminateReason, setTerminateReason] = useState(null);

    // Le retour arrière (plus bas) : ce que PlayShell en fait, et le départ en cours, qui ne se garde plus.
    const backRef = useRef(null);
    const leavingRef = useRef(false);

    // PARTIR : là d'où l'on venait (l'historique le porte), sinon l'écran de la console. En reculant dans l'historique
    // plutôt qu'en ajoutant une entrée : sinon la page de jeu resterait derrière, un retour plus loin (#840). `to` : un
    // autre but, l'accueil d'un bouton de la manette (PlayShell.jsx, « goHome », `#946`) — un clic ne passe que son
    // événement.
    const onTerminate = useCallback((target = null) => {
        const to = typeof target === "string" ? target : null;
        if (watchingRef.current) {
            reportIdle();
        }
        const platform = String(session?.platform || "").toLowerCase();
        const consoleId = String(session?.consoleId || "").toLowerCase();
        const tab = platform === "device" ? "retrogaming" : platform;
        const fallback = tab && consoleId ? `/${tab}/${tab === "remoteplay" && !consoleId.startsWith("rp-") ? `rp-${consoleId}` : consoleId}` : "/live";
        const back = location.state?.back;
        const go = () => navigate(to || back || fallback, { replace: true });
        // Les entrées à défaire : celle de garde, si l'on y est, et la page de jeu elle-même quand on y est venu de `back`
        // (il est alors l'entrée d'avant). Sinon la fiche resterait deux fois dans l'historique.
        const steps = (window.history.state?.gameflexGuard ? 1 : 0) + (back ? 1 : 0);
        if (steps > 0) {
            leavingRef.current = true;
            window.addEventListener("popstate", () => {
                if (to || `${pagePath()}${window.location.search}` !== back) {
                    go();
                }
            }, { once: true });
            window.history.go(-steps);

            return;
        }
        go();
    }, [session?.platform, session?.consoleId, navigate, location.state, reportIdle]);
    const terminateRef = useRef(onTerminate);
    terminateRef.current = onTerminate;

    // LE RETOUR ARRIÈRE (#840) : la page est une application d'une seule page, et `beforeunload` ne voit pas ce départ ;
    // sur Android, il quittait la partie sans rien demander. La page pose une entrée de garde dans l'historique : le
    // retour la consomme, et ouvre le menu sur « Quitter la partie » (`#918`, PlayShell, `backRef`). Qui
    // regarde part, comme avant : `backRef` est vide pour lui.
    useEffect(() => {
        const guard = () => window.history.pushState({ ...window.history.state, gameflexGuard: true }, "");
        guard();
        const onBack = () => {
            if (leavingRef.current || window.history.state?.gameflexGuard) {
                return;
            }
            if (!backRef.current) {
                terminateRef.current();

                return;
            }
            guard();
            backRef.current();
        };
        window.addEventListener("popstate", onBack);

        return () => window.removeEventListener("popstate", onBack);
    }, []);

    useEffect(() => {
        if (isRequestTimeout) {
            setTerminateReason(t("play.notFound"));
        }
    }, [isRequestTimeout, t]);

    // REJOINDRE OU REGARDER SANS POUVOIR LIRE L'IMAGE (`#1023`) : la page le dit au lieu d'attendre sans fin. « Jouer » l'a
    // déjà vérifié (libs/play.js) : ici, ce sont les liens, En direct et le Remote Play.
    useEffect(() => {
        readsGameVideo().then((reads) => !reads && setTerminateReason(noGameVideo()));
    }, []);

    // Le pincement et le double tap zooment : ils se battent avec la manette à l'écran.
    useEffect(() => {
        const prevent = (event) => event.preventDefault();
        const events = ["gesturestart", "gesturechange", "gestureend"];
        events.forEach((name) => document.addEventListener(name, prevent));

        return () => events.forEach((name) => document.removeEventListener(name, prevent));
    }, []);

    // L'ÉCHEC PASSE AVANT L'ATTENTE : une attente sans fin ne dit ni ce qu'on attend, ni qu'on a cessé.
    if (terminateReason) {
        return <PlayEnd game={game} reason={terminateReason} onLeave={onTerminate} />;
    }

    // ANNULER AVANT QUE LA PAGE N'AIT SA PARTIE (#287) : la partie existe déjà chez son hôte ; à nous,
    // elle s'arrête, à quelqu'un d'autre, elle continue sans nous.
    const cancelBeforeSession = async () => {
        const target = federatedHost?.link ? { origin: federatedHost.link, token: federatedHost.token } : { origin: "", token: authToken || "" };
        const id = lookupSessionId;
        onTerminate();

        if (!id) {
            return;
        }
        const list = await kernelSnapshot(target, "sessions");
        const found = (Array.isArray(list) ? list : []).find((entry) => entry.id === id);

        if (found && isOwnSession(found, shellUser?.username)) {
            stopSession(found.platform, found.id, target.token, federatedHost?.link ? target : null);
        }
    };

    if (!session) {
        return (
            <div className="play">
                <PlayLaunch game={game} label={launchFailure ? t("play.failed") : t(launchSteps.length ? "play.launching" : "play.connecting")} steps={launchSteps} failure={launchFailure}
                    onCancel={cancelBeforeSession} />
            </div>
        );
    }

    return (
        <GamepadProvider>
            <PlayShell
                key={session.id}
                leaveRef={leaveRef}
                backRef={backRef}
                user={shellUser}
                token={token}
                session={session}
                game={game}
                setTerminateReason={setTerminateReason}
                onTerminate={onTerminate}
                reportPlaying={reportPlaying}
                reportIdle={reportIdle}
                onWatchingChange={handleWatchingChange}
                wantsPlay={wantsPlay}
                onPlayIntentSent={dropPlayIntent}
                launchSteps={launchSteps}
                launchId={launchId}
                watchOnly={watchOnly}
                hostName={federatedHost?.hostname || ""}
            />
        </GamepadProvider>
    );
}
