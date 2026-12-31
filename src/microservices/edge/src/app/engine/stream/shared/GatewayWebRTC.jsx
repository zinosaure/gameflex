import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { gameNotices } from "../../../shell/Toasts.jsx";
import {
    gatewayViewerOffer,
    gatewayViewerDelete,
} from "../../api/gateway.js";
import { applyReceiverLatencyHints } from "../../libs/webrtc-latency-hints.js";
import { scanWebRTCReport, rateDeltas, nextCounters } from "../libs/webrtc-stats.js";
import { ICE_SERVERS, NO_POSTER, answerGatewayOffer, applyLowLatencyAnswerSdp } from "./gateway-helpers.js";
import { plausibleAspect, useGamePixels } from "./hooks/use-game-pixels.js";
import { CrtPicture } from "./CrtPicture.jsx";
import { streamHostOrigin } from "../../../libs/server-base.js";
import { forgetPeer, noteReceived, transportBytes } from "../../../libs/received-bytes.js";

// GatewayVideoScreen — the ONE way any platform (retro-gaming, streamex,
// remote-play) pulls video/audio from gateway-webrtc. Extracted from
// use-retro-streaming-connection.js (the cleanest of the three duplicated
// implementations this replaces) — see docs/wiggly-rolling-plum plan
// "Composant GatewayVideoScreen partagé" for the full context on why three
// near-identical copies of this existed.
//
// The negotiation is two-step, not one, and that's why this is an
// IMPERATIVE-handle component (a ref), not a plain declarative
// `<GatewayVideoScreen sessionId />`:
//   1. createViewer(...) asks the gateway for a viewer+offer SDP. This can
//      happen the moment a platform knows its sessionId — no dependency on
//      anything else. The viewerId it returns has to ride the PLATFORM's
//      own "start"/"join"/session-open message (the child needs it to map
//      gateway input to the right port/pad), so the caller needs it back
//      before attach().
//   2. attach() finishes the job (RTCPeerConnection, ontrack, the ICE
//      loop, the answer) — only once the platform's own protocol has
//      acknowledged the session is ready to receive media (retro's
//      "started" message, streamex's "session" message, etc.). Calling it
//      before that ack would just mean setRemoteDescription-ing an offer
//      the child hasn't necessarily finished registering yet.
//
// What this component does NOT know about: save-states, cheats, slots,
// chain-window, PS5 control hand-off — anything past "get me the pixels
// and a way to send/receive DataChannel bytes" belongs to each platform's
// own (much smaller) hook layered on top via onMessage/sendMessage.

// How long frames may stop advancing before the picture is called dead. Well
// above a stutter, well below the patience of someone staring at a frozen
// screen wondering whether it is them.
const VIDEO_SILENCE_MS = 6000;

// LE NAVIGATEUR LAISSE-T-IL PARTIR UN SON MAINTENANT ? Un son vide, joué sans être muet, répond (#761) : sa promesse
// échoue en NotAllowedError s'il faut d'abord un geste, sans rien écrire en console ni toucher à l'élément de la partie.
// Démuter celui-ci pour voir le ferait pauser par Chrome. Une autre erreur ne dit rien de la politique : on tente.
const SILENT_WAV = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";

function soundAllowed() {
    return new Audio(SILENT_WAV).play().then(() => true, (error) => error?.name !== "NotAllowedError");
}

// UN FLUX DONT LA PASSERELLE NE SAIT PAS ENCORE LA TAILLE OU LA CADENCE (#759) : le panneau « Vidéo » d'une partie
// rétro disait « 0p · 0 images/s ». La passerelle les lit désormais dans le flux lui-même ; avant sa première image clé,
// celui que ce spectateur reçoit prend ce que dit son décodeur (getStats). Les autres restent tels quels.
async function withReceivedSize(peer, quality) {
    const received = quality.streams[quality.current];

    if (!received || (received.height > 0 && received.fps > 0) || !peer) {
        return quality;
    }
    let video = null;

    try {
        (await peer.getStats()).forEach((entry) => {
            if (entry.type === "inbound-rtp" && entry.kind === "video") {
                video = entry;
            }
        });
    } catch {
        return quality;
    }
    const filled = {
        ...received,
        width: received.width > 0 ? received.width : video?.frameWidth || 0,
        height: received.height > 0 ? received.height : video?.frameHeight || 0,
        fps: received.fps > 0 ? received.fps : Math.round(video?.framesPerSecond || 0),
    };

    return { ...quality, streams: quality.streams.map((stream, index) => (index === quality.current ? filled : stream)) };
}

// LES PISTES DE VOIX que la passerelle prévoit dans chaque page de jeu (gatewaystreams.VoiceSlots), `voice-0` à
// `voice-7` ; voiceSlotOf rend le numéro de celle d'un événement `track`, null pour le jeu.
const VOICE_SLOTS = 8;

function voiceSlotOf(event) {
    const match = /^voice-(\d+)$/.exec(event.streams?.[0]?.id || "");
    const slot = match ? Number(match[1]) : null;

    return slot !== null && slot < VOICE_SLOTS ? slot : null;
}

const GatewayWebRTC = forwardRef(function GatewayWebRTC(
    {
        sessionId,
        muted = false,
        keepMuted = false,
        // LA PS5 N'A QU'UNE SOURCE, ET ELLE NE S'INITIALISE QU'UNE FOIS.
        //
        // Retro-gaming et streamex servent deux pistes indépendantes, et on
        // les met sur DEUX éléments exprès : le tampon du son ajoute de la
        // latence à l'image, et on préfère un son légèrement décalé à une
        // vidéo en retard.
        //
        // La console, elle, envoie l'image et le son ENSEMBLE — seul l'input
        // passe ailleurs. Le tampon entre elle et la passerelle devait les
        // découper en deux sources ; ça n'a jamais été fait. Les répartir
        // quand même sur deux éléments condamne la vidéo : la console
        // n'initialise son flux qu'UNE fois, et si le son arrive le premier,
        // l'image n'a plus de seconde chance (expliqué par l'utilisateur le
        // 2026-09-07, après que l'image a cessé d'arriver sur navigateur
        // mobile).
        //
        // D'où un seul élément pour remote-play. Le coût est connu et
        // documenté — Chrome asservit la vidéo à l'horloge audio, environ une
        // seconde de latence d'entrée perçue — et il a été payé une première
        // fois le 2026-08-24 en croyant s'en débarrasser gratuitement. Tant
        // que le tampon ne découpe pas, c'est le prix de l'image.
        combinedAudioVideo = false,
        // Appelée UNE fois, à la première image décodée. Distincte de
        // `onFirstVideoTrack`, qui ne dit que « la piste est arrivée » — une
        // piste peut arriver et ne jamais rien rendre, et c'est exactement le
        // cas qu'il fallait pouvoir distinguer.
        onFirstPicture = null,
        // host — `{origin, token}` de l'hôte du flux, quand ce n'est pas
        // celui que la page vise : une vignette du tableau de bord montre la
        // partie d'un serveur fédéré, diffusée par SON gateway. Absent, tout
        // suit la page.
        host = null,
        onConnectionStateChange,
        onStatsUpdate,
        onMessage,
        children,
        // onFirstVideoTrack — fires once, the first time a video track is
        // attached (remote-play requests an initial keyframe off this;
        // retro/streamex have no equivalent need).
        onFirstVideoTrack = null,
        // Called with true when frames STOP arriving on a stream that was
        // playing, and false when they come back. Lives here because this
        // component owns the <video>: the stats panel measures the same thing,
        // but only while a debug panel is open, and whether the picture is
        // alive must not depend on someone having opened a panel.
        onVideoSilent = null,
        // Fit the whole picture inside the box the caller sized, rather than
        // sizing on width alone. See the style below.
        // onIceConnectionStateChange — wired to pc.oniceconnectionstatechange.
        // Only remote-play's own SignalR-driven ICE-restart-on-disconnect
        // logic (10s of failed/disconnected before it asks the PS5 for a
        // fresh offer) needs this; connectionState already covers
        // retro/streamex's needs.
        onIceConnectionStateChange = null,
        // onQuality — l'état des paliers (chantier 58), dit par la passerelle
        // sur le canal « control » : `{streams, current, want}`.
        onQuality = null,
        // onPhase — ce spectateur attend-il encore le jeu ? Dit sur le même
        // canal, AVANT la qualité (gatewaystreams/hold.go) : `hold` (l'image
        // de l'origine), `switch` (l'attente de l'image clé du jeu), puis
        // `live`. Second argument : `loading` quand la partie envoie des
        // images mais ne montre encore rien. Troisième : `minutes` quand
        // l'hôte prévient que le démarrage se compte en minutes (Box64 au
        // téléphone, #521). La passerelle d'un serveur ami d'avant le
        // chantier 114 dit aussi `play` (l'intro qu'elle jouait) ; plus
        // ancienne encore, elle ne dit rien.
        onPhase = null,
        // LA VOIX (chantier 71, gatewaystreams/voice.go) : `voices`, la page de jeu négocie la voix — ses pistes de voix
        // ont chacune leur <audio> ; `voicesMuted`, « Entendre les autres » coupé chez elle (la passerelle ne les lui
        // envoie plus non plus).
        voices = false,
        voicesMuted = false,
        // LE FILTRE DE L'IMAGE D'UN JEU RÉTRO sur cet écran (#929) : « sharp », « smooth » ou « crt ». La page de jeu le
        // passe ; une vignette garde les pixels nets.
        pictureFilter = "sharp",
    },
    ref,
) {
    const videoRef = useRef(null);
    const audioRef = useRef(null);
    // La piste du micro (micTransceiverOf), le micro qu'on y branche (setMicrophone), et les <audio> des voix.
    const micTransceiverRef = useRef(null);
    const micTrackRef = useRef(null);
    const voiceElementsRef = useRef([]);
    const pcRef = useRef(null);
    // Keyed by DataChannel label — "input" is the one every platform uses
    // today; remote-play also opens its own "keepalive" ping/pong channel
    // alongside it (see sendMessage/onMessage's label param below).
    const dataChannelsRef = useRef(new Map());
    const gatewayRef = useRef(null);
    const detachAudioPlayRetryRef = useRef(null);
    const detachVideoPlayRetryRef = useRef(null);
    const hasVideoTrackRef = useRef(false);
    const combinedAudioVideoRef = useRef(combinedAudioVideo);
    combinedAudioVideoRef.current = combinedAudioVideo;
    const onFirstPictureRef = useRef(onFirstPicture);
    onFirstPictureRef.current = onFirstPicture;

    // Kept as refs, not effect deps — attach()/ontrack are wired once per
    // connection attempt and must always call the LATEST callback/prop
    // without tearing down and re-running the whole negotiation whenever a
    // parent re-render hands in a fresh closure (same pattern already used
    // elsewhere in this codebase, e.g. handleStreamHealthCheck's refs).
    const onConnectionStateChangeRef = useRef(onConnectionStateChange);
    onConnectionStateChangeRef.current = onConnectionStateChange;
    const onStatsUpdateRef = useRef(onStatsUpdate);
    onStatsUpdateRef.current = onStatsUpdate;
    const onMessageRef = useRef(onMessage);
    onMessageRef.current = onMessage;
    const onQualityRef = useRef(onQuality);
    onQualityRef.current = onQuality;
    const qualitySequenceRef = useRef(0);
    // Les proportions des pixels du jeu dans le flux reçu (#908, useGamePixels), 0 : le flux tel qu'il est.
    const [gameAspect, setGameAspect] = useState(0);
    // Les pixels du flux par pixel du jeu (#929), 0 inconnu : l'écran cathodique y lit les lignes du jeu.
    const [gameScale, setGameScale] = useState(0);
    const gamePixels = useGamePixels(videoRef, gameAspect, pictureFilter);
    const onPhaseRef = useRef(onPhase);
    onPhaseRef.current = onPhase;
    const keepMutedRef = useRef(keepMuted);
    keepMutedRef.current = keepMuted;
    const onFirstVideoTrackRef = useRef(onFirstVideoTrack);
    onFirstVideoTrackRef.current = onFirstVideoTrack;
    const videoSilenceTimerRef = useRef(null);
    // Le rappel « une image vient d'être affichée » se réarme lui-même : il
    // faut donc de quoi l'annuler, sinon il survit à la piste qu'il observait.
    const detachFrameCallbackRef = useRef(null);
    // L'origine chez qui vit le viewer courant — null quand c'est le nôtre.
    const viewerHostRef = useRef(null);
    // LE DERNIER VIEWER DE CE COMPOSANT, gardé après qu'il est rendu : le
    // suivant le cite (`resume`), et la passerelle le remet aussitôt dans le
    // jeu s'il y était arrivé. Un nouveau composant — une page qu'on ouvre —
    // n'en a pas.
    const lastViewerIdRef = useRef(null);
    // Lu au moment de négocier, pas en dépendance : l'appelant construit
    // l'objet dans son rendu.
    const hostRef = useRef(host);
    hostRef.current = host;
    // Le socket de négociation du viewer courant, le temps qu'elle dure.
    const signalSocketRef = useRef(null);
    const onVideoSilentRef = useRef(onVideoSilent);
    onVideoSilentRef.current = onVideoSilent;
    const onIceConnectionStateChangeRef = useRef(onIceConnectionStateChange);
    onIceConnectionStateChangeRef.current = onIceConnectionStateChange;
    // L'avis « Touchez l'écran pour activer le son » passe par les avis de
    // toute l'interface (shell/Toasts.jsx), et l'écoute du premier geste se
    // retire avec lui (#761).
    const { t } = useTranslation();
    const tRef = useRef(t);
    tRef.current = t;
    const toastRef = useRef(gameNotices.toast);
    const detachSoundGestureRef = useRef(null);

    const [isStatsEnabled, setIsStatsEnabled] = useState(false);
    const previousStatsRef = useRef(null);
    const statsIntervalRef = useRef(null);

    const setStatsMonitoring = useCallback((enabled) => {
        setIsStatsEnabled(enabled);
    }, []);

    useEffect(() => {
        if (!isStatsEnabled) {
            if (statsIntervalRef.current !== null) {
                clearInterval(statsIntervalRef.current);
                statsIntervalRef.current = null;
            }

            previousStatsRef.current = null;
            onStatsUpdateRef.current?.(null);

            return undefined;
        }

        const tick = async () => {
            const peer = pcRef.current;
            if (!peer) {
                return;
            }

            try {
                const report = await peer.getStats();
                const harvested = scanWebRTCReport(report);
                const now = performance.now();
                const previous = previousStatsRef.current;

                let downloadKbps = null;
                let uploadKbps = null;
                let videoKbps = null;
                let fps = null;

                if (previous) {
                    const rates = rateDeltas(previous, now, harvested);
                    if (rates) {
                        downloadKbps = rates.downloadKbps;
                        uploadKbps = rates.uploadKbps;
                        videoKbps = rates.videoBitrateKbps;
                        fps = rates.fps;
                    }
                }
                previousStatsRef.current = nextCounters(now, harvested, previous?.framesDecoded);

                onStatsUpdateRef.current?.({
                    downloadKbps: downloadKbps != null && downloadKbps >= 0 ? downloadKbps : null,
                    uploadKbps: uploadKbps != null && uploadKbps >= 0 ? uploadKbps : null,
                    // LA PISTE VIDÉO SEULE, celle que ce spectateur reçoit (#759) : c'était tout le débit descendant,
                    // son et contrôle compris — la même valeur que la ligne du dessus.
                    videoBitrateKbps: videoKbps,
                    fps: fps != null && Number.isFinite(fps) ? fps : null,
                    resolution:
                        harvested.frameWidth && harvested.frameHeight
                            ? { width: harvested.frameWidth, height: harvested.frameHeight }
                            : null,
                    latencyMs: harvested.latencyMs ?? null,
                });
            } catch {
                // getStats can throw mid-renegotiation — a skipped tick is fine
            }
        };

        tick();
        statsIntervalRef.current = setInterval(tick, 1000);

        return () => {
            if (statsIntervalRef.current !== null) {
                clearInterval(statsIntervalRef.current);
                statsIntervalRef.current = null;
            }
        };
    }, [isStatsEnabled]);

    const cleanup = useCallback(() => {
        detachAudioPlayRetryRef.current?.();

        signalSocketRef.current?.close();
        signalSocketRef.current = null;

        if (gatewayRef.current) {
            gatewayViewerDelete(gatewayRef.current.sessionId, gatewayRef.current.viewerId, viewerHostRef.current);
            gatewayRef.current = null;
        }

        for (const channel of dataChannelsRef.current.values()) {
            channel.close();
        }

        dataChannelsRef.current.clear();
        hasVideoTrackRef.current = false;
        setGameAspect(0);
        setGameScale(0);

        if (pcRef.current) {
            forgetPeer(pcRef.current);
            pcRef.current.close();
            pcRef.current = null;
        }

        detachVideoPlayRetryRef.current?.();
        clearInterval(videoSilenceTimerRef.current);
        detachFrameCallbackRef.current?.();
        if (videoRef.current?.srcObject) {
            videoRef.current.srcObject.getTracks().forEach((tr) => tr.stop());
            videoRef.current.srcObject = null;
        }

        if (audioRef.current?.srcObject) {
            audioRef.current.srcObject.getTracks().forEach((tr) => tr.stop());
            audioRef.current.srcObject = null;
        }
    }, []);

    useEffect(() => () => cleanup(), [cleanup]);

    // Step 1 — see the component doc above.
    //
    // sessionId param — an override for the `sessionId` prop, for a caller
    // whose session id isn't known until partway through its OWN connect
    // flow (remote-play's owner offer only learns it from
    // streamingService.createOffer's response, deep inside connect() —
    // unlike retro/streamex, which always know it up front and never pass
    // this). Falls back to the prop, so retro/streamex are unaffected.
    const createViewer = useCallback(
        async ({ hasInput = false, username, sessionId: sessionIdOverride, quality = null, preview = false, voice = false } = {}) => {
            const effectiveSessionId = sessionIdOverride ?? sessionId;
            // One component instance owns ONE viewer at a time: a platform
            // reconnect calls createViewer again on the SAME mounted
            // component (retro's spectate→start transition, a retry loop),
            // and the gateway keeps a viewer's bridge + UDP ICE socket
            // until it is explicitly deleted — overwriting the ref without
            // deleting leaked a socket per reconnect, and the gateway's
            // ICE port range filled up completely (9201-9300, 2026-08-24:
            // no video anywhere until the gateway was restarted). Release
            // the superseded viewer first.
            if (gatewayRef.current) {
                signalSocketRef.current?.close();
                signalSocketRef.current = null;
                gatewayViewerDelete(gatewayRef.current.sessionId, gatewayRef.current.viewerId, viewerHostRef.current);
                gatewayRef.current = null;
            }

            let gateway = null;

            try {
                // L'hôte de CE viewer, retenu au moment où il naît : c'est
                // chez lui qu'il faudra le rendre, et la page aura peut-être
                // déjà rendu son adresse à ce moment-là (voir
                // gatewayViewerDelete).
                viewerHostRef.current = hostRef.current?.origin || streamHostOrigin();
                gateway = await gatewayViewerOffer(effectiveSessionId, !!hasInput, username, hostRef.current?.origin || null, {
                    quality, preview, resume: lastViewerIdRef.current, voice,
                });
            } catch {
                gateway = null;
            }

            if (!gateway?.viewerId) {
                gatewayRef.current = null;
                return null;
            }

            gatewayRef.current = {
                sessionId: effectiveSessionId,
                viewerId: gateway.viewerId,
                sdp: gateway.sdp
            };
            lastViewerIdRef.current = gateway.viewerId;

            return { viewerId: gateway.viewerId, sdp: gateway.sdp };
        },
        [sessionId],
    );

    // Step 2 — see the component doc above. Uses the SAME offer SDP
    // createViewer already got (the platform's own "started"/ack message
    // never carries a fresh one) — nothing to pass in.
    const attach = useCallback(async () => {
        const gateway = gatewayRef.current;
        if (!gateway) {
            onConnectionStateChangeRef.current?.("failed");
            return false;
        }

        if (pcRef.current) {
            forgetPeer(pcRef.current);
            pcRef.current.close();
            pcRef.current = null;
        }

        // One PeerConnection shape for every platform. A relay-only policy
        // and per-platform constructor options used to be opt-in props that
        // only remote-play passed; both were dropped (2026-08-24), and
        // max-bundle / rtcp-mux are Chrome's own defaults anyway.
        const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
        pcRef.current = pc;

        pc.ontrack = (event) => {
            // See webrtc-latency-hints.js's doc — without this the browser's
            // own jitter buffer can hold video back by a couple of
            // seconds before settling.
            applyReceiverLatencyHints(event.receiver);

            // UNE VOIX (chantier 71) : sa piste `voice-N` sur son propre <audio>, jamais mêlée au son du jeu.
            const voiceSlot = voiceSlotOf(event);
            if (voiceSlot !== null) {
                const element = voiceElementsRef.current[voiceSlot];
                if (element) {
                    element.srcObject = new MediaStream([event.track]);
                    element.play().catch(() => { });
                }

                return;
            }

            if (event.track.kind === "video") {
                const video = videoRef.current;
                if (!video) {
                    // The <video> unmounted while a track was still in flight
                    // (SessionStream → StreamingShell transition, viewer
                    // cleanup) — the track belongs to a peer being torn down,
                    // there is nothing to attach it to.
                    return;
                }
                const stream = video.srcObject || new MediaStream();
                stream.addTrack(event.track);

                if (video.srcObject !== stream) {
                    video.srcObject = stream;
                }

                // …and ASK it to play. autoPlay alone is a request the
                // browser may refuse, and nothing here ever checked. The audio
                // path has had this retry for months; the video path relied on
                // an attribute and lost the argument silently.
                const attemptVideoPlay = () => {
                    if (video.paused) {
                        video.play().catch(() => { });
                    }
                };

                attemptVideoPlay();
                detachVideoPlayRetryRef.current?.();
                video.addEventListener("canplay", attemptVideoPlay);
                video.addEventListener("waiting", attemptVideoPlay);
                detachVideoPlayRetryRef.current = () => {
                    video.removeEventListener("canplay", attemptVideoPlay);
                    video.removeEventListener("waiting", attemptVideoPlay);
                    detachVideoPlayRetryRef.current = null;
                };

                if (!hasVideoTrackRef.current) {
                    hasVideoTrackRef.current = true;
                    onFirstVideoTrackRef.current?.();
                }

                // Is the picture still MOVING? A dead source keeps the track,
                // the connection and the last frame's dimensions — which is
                // why a console someone switched off still reads 1920x1080
                // while the frame counter, the bitrate and the FPS all sit at
                // zero (reported live 2026-08-25). Only the count of decoded
                // frames tells the difference between a still picture and a
                // stopped one.
                //
                // Polled rather than event-driven on purpose: a MediaStream
                // does not reliably fire `waiting` when its remote peer simply
                // stops sending, and silence is the one thing that emits
                // nothing by definition.
                clearInterval(videoSilenceTimerRef.current);
                // DEUX TÉMOINS, PAS UN.
                //
                // Le compteur d'images décodées est le plus précis — et il
                // n'est pas fiable partout. Sur le navigateur d'un téléphone,
                // il se fige alors que la lecture continue : la page annonçait
                // alors « la console a cessé d'envoyer la vidéo » par-dessus
                // un jeu manifestement en train de tourner, puis quittait la
                // partie vingt-cinq secondes plus tard (signalé en jouant à
                // Crash Team Racing, 2026-09-08 — capture à l'appui).
                //
                // `currentTime` est le second témoin : un élément média qui
                // lit avance son horloge, sur tous les navigateurs, sans
                // exception ni préfixe. Il est moins fin — il avance aussi
                // pendant une image figée — mais c'est exactement ce qu'on
                // veut ici : la question n'est pas « l'image bouge-t-elle ? »
                // mais « la console envoie-t-elle encore quelque chose ? ».
                //
                // On ne déclare le silence que si les DEUX se taisent. Un
                // faux positif coûte une partie ; un faux négatif coûte
                // quelques secondes d'écran noir avant que le vrai signal
                // (la connexion qui tombe) ne prenne le relais.
                const readFrames = () => video.getVideoPlaybackQuality?.().totalVideoFrames
                    ?? video.webkitDecodedFrameCount
                    ?? 0;
                const readClock = () => (Number.isFinite(video.currentTime) ? video.currentTime : 0);

                let lastFrames = readFrames();
                let lastClock = readClock();
                let lastAdvanceAt = Date.now();

                // LE TÉMOIN QUI RÉPOND VRAIMENT À LA QUESTION POSÉE.
                //
                // Les deux témoins ci-dessus sont côté AFFICHAGE : le compteur
                // d'images décodées de l'élément, et son horloge. Ils se
                // taisent aussi quand c'est le navigateur qui arrête de
                // présenter — onglet en arrière-plan, compositeur qui bride,
                // plateforme qui ne tient pas ces compteurs à jour. Le message
                // qu'on affiche alors accuse la console d'avoir cessé
                // d'émettre, ce qui est un tout autre diagnostic.
                //
                // Vu en vrai le 2026-09-10 : « la console a cessé d'envoyer la
                // vidéo » par-dessus une partie PSP qui tournait, panneau de
                // statistiques à l'appui — 1435 kbps en réception, 60 images
                // par seconde décodées, 60 en émulation.
                //
                // Le récepteur, lui, sait ce qui ARRIVE. S'il avance, la
                // console émet : quoi qu'il arrive à l'écran, ce message-là est
                // faux. On lui donne donc un droit de veto.
                let inboundFrames = -1;
                let inboundBytes = -1;
                let inboundAdvanceAt = Date.now();
                // Tant qu'aucun relevé n'a abouti, le récepteur ne vote pas :
                // sans statistiques (vieux navigateur, connexion fermée), on
                // retombe sur les témoins de l'élément plutôt que de ne plus
                // jamais rien signaler.
                let inboundSeen = false;

                const sampleInbound = async () => {
                    const peer = pcRef.current;
                    if (!peer?.getStats) {
                        return;
                    }
                    try {
                        let frames = 0;
                        let bytes = 0;
                        const report = await peer.getStats();
                        report.forEach((entry) => {
                            const isVideo = entry.kind === "video" || entry.mediaType === "video";
                            if (entry.type === "inbound-rtp" && isVideo) {
                                frames += entry.framesDecoded || 0;
                                bytes += entry.bytesReceived || 0;
                            }
                        });
                        // Les données de la partie (libs/received-bytes.js), du même relevé.
                        noteReceived(peer, transportBytes(report));
                        inboundSeen = true;
                        if (frames > inboundFrames || bytes > inboundBytes) {
                            inboundFrames = frames;
                            inboundBytes = bytes;
                            inboundAdvanceAt = Date.now();
                        }
                    } catch {
                        // Un relevé raté n'est pas une preuve de silence.
                    }
                };
                // NOTHING is reported until the picture has moved at least
                // once. A stream that has not started yet is silent too, and
                // calling that a stopped console is what happened to remote-
                // play: a PS5 waits seconds for its first IDR, so the counter
                // sat at zero long enough to trip this, while retro and
                // streamex decode within a second and never did (reported live
                // 2026-08-25). Silence BEFORE the first frame is a wait, and
                // the page already has a phase for that.
                let seenMotion = false;
                let reportedSilent = false;

                // UN TROISIÈME TÉMOIN, ET LE SEUL QUI NE DÉDUISE RIEN.
                //
                // Les deux autres comptent ou chronomètrent, et se trompent
                // chacun à leur façon : le compteur d'images se fige sur
                // certains navigateurs de téléphone, et l'horloge d'un élément
                // média avance ou non selon l'implémentation quand la source
                // est un MediaStream. Le faux message est revenu malgré les
                // deux réunis (signalé le 2026-09-09, capture d'un jeu
                // manifestement en train de tourner).
                //
                // `requestVideoFrameCallback` ne répond pas à la même
                // question : le navigateur appelle ce rappel QUAND IL VIENT
                // D'AFFICHER UNE IMAGE. Il n'y a rien à comparer, rien qui
                // puisse se figer — si le rappel arrive, une image est passée
                // à l'écran. C'est exactement la question posée, et cette API
                // existe pour elle.
                //
                // Les deux anciens témoins restent, en repli, pour les
                // navigateurs qui ne l'ont pas : un témoin imparfait vaut
                // mieux que pas de témoin.
                //
                // ET LA PREMIÈRE IMAGE LÈVE TOUT VERDICT DE SILENCE, y compris
                // celui d'un attachement PRÉCÉDENT. `reportedSilent` est propre
                // à cet attachement : quand l'ancien avait annoncé le silence
                // pendant une reconnexion (la reprise de manette coupe le flux
                // plus de six secondes), le nouveau ne le levait jamais — le
                // message « stopped sending video » restait sur un jeu qui
                // tournait, et la page quittait la partie vingt-cinq secondes
                // plus tard (vu sur l'écran fixe de Spider-Man 3, PS3,
                // 2026-10-08).
                const markPresented = () => {
                    lastAdvanceAt = Date.now();
                    if (!seenMotion) {
                        seenMotion = true;
                        onFirstPictureRef.current?.();
                        onVideoSilentRef.current?.(false);
                    }
                    if (reportedSilent) {
                        reportedSilent = false;
                        onVideoSilentRef.current?.(false);
                    }
                };

                detachFrameCallbackRef.current?.();
                if (typeof video.requestVideoFrameCallback === "function") {
                    let handle = null;
                    const onPresented = () => {
                        markPresented();
                        handle = video.requestVideoFrameCallback(onPresented);
                    };
                    handle = video.requestVideoFrameCallback(onPresented);
                    detachFrameCallbackRef.current = () => {
                        if (handle !== null) {
                            video.cancelVideoFrameCallback?.(handle);
                            handle = null;
                        }
                        detachFrameCallbackRef.current = null;
                    };
                }

                videoSilenceTimerRef.current = setInterval(() => {
                    // A PAUSED element decodes nothing — of course the counter
                    // stops. Calling that a dead console accused the source of
                    // a choice the viewer made, put "the console has stopped
                    // sending video" on screen and then left the session ten
                    // seconds later (reported live 2026-08-25). This became
                    // reachable the day `controls` was added to the element:
                    // pausing went from impossible to one click.
                    //
                    // The clock is pushed forward rather than merely skipped,
                    // so resuming does not immediately fire on a timestamp
                    // from before the pause.
                    // Lancé sans attendre : son résultat sert au tour suivant,
                    // et un relevé lent ne doit pas décaler l'horloge de ce
                    // détecteur.
                    void sampleInbound();

                    if (video.paused || video.ended) {
                        lastFrames = readFrames();
                        lastClock = readClock();
                        lastAdvanceAt = Date.now();
                        if (reportedSilent) {
                            reportedSilent = false;
                            onVideoSilentRef.current?.(false);
                        }

                        return;
                    }

                    const frames = readFrames();
                    const clock = readClock();
                    const now = Date.now();

                    if (frames > lastFrames || clock > lastClock) {
                        lastFrames = frames;
                        lastClock = clock;
                        lastAdvanceAt = now;
                        // LA PREMIÈRE IMAGE RÉELLEMENT DÉCODÉE — pas la piste
                        // qui arrive, pas la connexion qui s'établit. C'est le
                        // seul événement qui prouve qu'il y a une image, et le
                        // seul sur lequel un appelant puisse renoncer à
                        // réessayer.
                        if (!seenMotion) {
                            onFirstPictureRef.current?.();
                            // Lève le verdict d'un attachement précédent —
                            // voir markPresented.
                            onVideoSilentRef.current?.(false);
                        }
                        seenMotion = true;
                    }

                    // LE RÉCEPTEUR TRANCHE, DANS LES DEUX SENS, QUAND IL RÉPOND.
                    //
                    // Il n'avait qu'un veto : des octets qui arrivent encore
                    // veulent dire que la source émet, et l'écran a un autre
                    // problème. Mais l'inverse manquait — un témoin de
                    // l'élément qui avance suffisait à tout taire. Sur le S25
                    // (2026-10-17, #397), la connexion d'une partie PSP est
                    // tombée quand le réseau mobile a changé les adresses du
                    // téléphone : plus un octet reçu, et pourtant aucun silence
                    // déclaré, donc aucune reprise — « Waiting for the video… »
                    // jusqu'à ce que le joueur quitte. L'horloge de l'élément y
                    // continuait d'avancer, comme le décrit le second témoin.
                    // Reproduit dans l'émulateur en lui faisant faire de même.
                    //
                    // La source ne se tait jamais d'elle-même : le moteur
                    // envoie chaque trame, la capture X une image toutes les
                    // 400 ms au moins sur un écran fixe, les serveurs à cadence
                    // fixe. Un récepteur muet est donc une connexion morte.
                    //
                    // Sans relevé abouti (vieux navigateur), les témoins de
                    // l'élément décident seuls, comme avant.
                    const quiet = inboundSeen
                        ? now - inboundAdvanceAt > VIDEO_SILENCE_MS
                        : now - lastAdvanceAt > VIDEO_SILENCE_MS;

                    if (!quiet) {
                        if (reportedSilent) {
                            reportedSilent = false;
                            onVideoSilentRef.current?.(false);
                        }

                        return;
                    }

                    // Long enough that a hiccup or a tab in the background is
                    // not called a dead console.
                    if (!seenMotion || reportedSilent) {
                        return;
                    }

                    reportedSilent = true;
                    onVideoSilentRef.current?.(true);
                }, 2000);

                return;
            }

            // Le son sur SON PROPRE élément par défaut — deux pistes
            // indépendantes, deux horloges, pas de latence importée. En mode
            // combiné il rejoint l'élément vidéo, parce que la source d'en
            // face n'en fait qu'une (voir combinedAudioVideo, plus haut).
            // Politique d'autoplay identique dans les deux cas : démarrer
            // muet, jouer, remonter le volume une fois la lecture partie.
            const target = combinedAudioVideoRef.current ? videoRef.current : audioRef.current;

            if (!target) {
                return;
            }

            // Mute BEFORE handing the element a stream. autoPlay fires as
            // soon as srcObject lands, and an UNMUTED autoplay with no user
            // activation is blocked outright. Muted autoplay is allowed — for
            // a <video> only: Chrome refuses it to an <audio> (mesuré le
            // 2026-11-17, #761), which then waits for a gesture below.
            const originalVolume = target.volume;
            const targetVolume = originalVolume > 0 ? originalVolume : 1;
            target.muted = true;
            target.volume = 0;

            const stream = target.srcObject || new MediaStream();
            stream.addTrack(event.track);

            if (target.srcObject !== stream) {
                target.srcObject = stream;
            }

            // LE SON ATTEND LE PREMIER GESTE (#761). Sans geste sur la page —
            // une page rechargée, un spectateur qui ouvre un lien —, Chrome ne
            // laisse partir aucun son : l'<audio> reste en pause, et rien ne
            // le relançait. Le son ne revenait qu'en quittant la partie pour
            // la reprendre, le clic de « Reprendre » valant geste. L'élément
            // reste donc muet, à son VOLUME (un interrupteur qui le démute
            // plus tard doit s'entendre), un avis le dit, et le premier
            // toucher, clic ou touche du clavier n'importe où sur la page
            // relance le son ; l'écoute part avec lui. Une manette physique
            // ne compte pas : l'API Gamepad ne vaut pas geste pour le
            // navigateur.
            const waitForGesture = () => {
                target.volume = targetVolume;

                if (detachSoundGestureRef.current) {
                    return;
                }
                const noticeId = keepMutedRef.current ? null : toastRef.current?.open?.(tRef.current("play.sound.tapToEnable"), { duration: 0 });
                const gestures = ["pointerup", "touchend", "mousedown", "keydown", "click"];
                const onGesture = () => {
                    if (navigator.userActivation && !navigator.userActivation.isActive) {
                        return;
                    }
                    detachSoundGestureRef.current?.();

                    // Une <audio> en pause rejoue : « playing » démute.
                    if (target.paused) {
                        target.play().catch(() => { });

                        return;
                    }

                    if (!keepMutedRef.current) {
                        unmuteWithFade();
                    }
                };
                gestures.forEach((name) => window.addEventListener(name, onGesture, true));
                detachSoundGestureRef.current = () => {
                    gestures.forEach((name) => window.removeEventListener(name, onGesture, true));

                    if (noticeId != null) {
                        toastRef.current?.close?.(noticeId);
                    }
                    detachSoundGestureRef.current = null;
                };
            };

            // Le filet, quand le navigateur refuse quand même : reprendre
            // muet (une vidéo muette n'est jamais bloquée) et attendre le
            // geste.
            const resumeMutedAfterAutoplayBlock = () => {
                target.muted = true;
                target.play().catch(() => { });
                waitForGesture();
            };

            const unmuteWithFade = () => {
                target.volume = 0;
                target.muted = false;
                const unmutePlay = target.play();

                if (unmutePlay && typeof unmutePlay.catch === "function") {
                    unmutePlay.catch(() => resumeMutedAfterAutoplayBlock());
                }

                // Chrome's pause path rejects NO promise — it just
                // pauses the element. Watch for that pause within a
                // short window (a later user-driven pause must not be
                // mistaken for the block) and fall back the same way.
                const onPausedAfterUnmute = () => {
                    window.clearTimeout(pauseWatchTimeout);
                    target.removeEventListener("pause", onPausedAfterUnmute);
                    resumeMutedAfterAutoplayBlock();
                };
                target.addEventListener("pause", onPausedAfterUnmute);
                const pauseWatchTimeout = window.setTimeout(() => {
                    target.removeEventListener("pause", onPausedAfterUnmute);
                }, 800);

                const startTime = performance.now();
                const fadeDurationMs = 500;
                const fadeIn = (timestamp) => {
                    const progress = Math.min(1, (timestamp - startTime) / fadeDurationMs);
                    target.volume = Math.max(0, Math.min(1, targetVolume * progress));

                    if (progress < 1) {
                        requestAnimationFrame(fadeIn);
                    }
                };
                requestAnimationFrame(fadeIn);
            };

            const attemptPlay = () => {
                if (target.paused) {
                    target.play().catch((error) => {
                        if (error?.name === "NotAllowedError") {
                            waitForGesture();
                        }
                    });
                }
            };

            detachAudioPlayRetryRef.current?.();
            detachAudioPlayRetryRef.current = () => {
                target.removeEventListener("canplay", attemptPlay);
                target.removeEventListener("waiting", attemptPlay);
                detachSoundGestureRef.current?.();
                detachAudioPlayRetryRef.current = null;
            };

            let hasStartedPlaying = false;
            target.addEventListener(
                "playing",
                () => {
                    if (hasStartedPlaying) {
                        return;
                    }

                    hasStartedPlaying = true;

                    if (keepMutedRef.current) {
                        // Stay muted, but put the VOLUME back: ontrack zeroed
                        // it for the fade-in that we are skipping here, and a
                        // caller that later unmutes (the user flipping the
                        // sound switch) would otherwise get a perfectly
                        // unmuted element playing at volume 0.
                        target.volume = targetVolume;

                        return;
                    }

                    // NE PAS TENTER CE QUE LE NAVIGATEUR VA REFUSER : démuter
                    // sans geste un élément démarré en lecture automatique le
                    // fait PAUSER par Chrome, avec un avertissement en console
                    // (signalé comme une erreur le 2026-09-10). On le demande
                    // d'abord à un son vide (soundAllowed). La question ne se
                    // pose plus à `navigator.userActivation` : il disait non
                    // aussi dans l'application, dont la WebView laisse partir
                    // le son sans geste — et le son y restait coupé (#761).
                    soundAllowed().then((allowed) => (allowed ? unmuteWithFade() : waitForGesture()));
                },
                { once: true },
            );

            target.addEventListener("loadedmetadata", attemptPlay, { once: true });
            target.addEventListener("canplay", attemptPlay);
            target.addEventListener("waiting", attemptPlay);
            attemptPlay();
        };

        // A device-streaming platform (remote-play — PS5 today, other
        // consoles later) can open more than one labeled channel (e.g. a
        // "keepalive" ping/pong channel alongside "input") — retro/streamex
        // only ever open one ("input"), so onMessageRef's default label
        // param keeps their call sites unchanged.
        pc.ondatachannel = (event) => {
            const { channel } = event;
            dataChannelsRef.current.set(channel.label, channel);
            channel.onclose = () => dataChannelsRef.current.delete(channel.label);
            // LE CANAL DE CONTRÔLE DES PALIERS (chantiers 31 et 58) : les flux
            // de la partie, celui que reçoit ce spectateur, celui qu'il a demandé.
            if (channel.label === "control") {
                channel.onmessage = (msg) => {
                    try {
                        const state = JSON.parse(msg.data);
                        if (state?.type === "quality") {
                            const sequence = ++qualitySequenceRef.current;
                            const quality = { streams: Array.isArray(state.streams) ? state.streams : [], current: state.current || 0, want: state.want || 0 };
                            const received = quality.streams[quality.current];
                            setGameAspect(plausibleAspect(received?.aspect) ? received.aspect : 0);
                            setGameScale(Number.isInteger(received?.scale) && received.scale > 0 ? received.scale : 0);
                            withReceivedSize(pcRef.current, quality).then((known) => {
                                // Un état plus récent est arrivé pendant la lecture des statistiques.
                                if (sequence === qualitySequenceRef.current) {
                                    onQualityRef.current?.(known);
                                }
                            });
                        } else if (state?.type === "intro") {
                            onPhaseRef.current?.(state.phase, state.game || null, state.expect || null);
                        }
                    } catch {
                        // Un message illisible ne dit rien.
                    }
                };

                return;
            }
            channel.onmessage = (msg) => onMessageRef.current?.(msg.data, channel.label);
        };

        pc.onconnectionstatechange = () => {
            onConnectionStateChangeRef.current?.(pc.connectionState);
        };

        pc.oniceconnectionstatechange = () => {
            onIceConnectionStateChangeRef.current?.(pc.iceConnectionState);
        };

        // LA NÉGOCIATION SUR UN SEUL SOCKET — voir answerGatewayOffer. Le
        // socket se garde le temps qu'elle dure, pour être fermé si la page
        // s'en va avant.
        const negotiated = await answerGatewayOffer(pc, gateway, hostRef.current?.origin || null, (socket) => {
            signalSocketRef.current?.close();
            signalSocketRef.current = socket;
            socket.addEventListener("close", () => {
                if (signalSocketRef.current === socket) {
                    signalSocketRef.current = null;
                }
            });
        });
        // LE MICRO SURVIT À UNE NÉGOCIATION REPRISE : déjà ouvert, il se rebranche sur la nouvelle piste.
        micTransceiverRef.current = negotiated?.mic ?? null;
        if (micTransceiverRef.current && micTrackRef.current) {
            micTransceiverRef.current.sender.replaceTrack(micTrackRef.current).catch(() => { });
        }

        return true;
    }, []);

    // label — defaults to "input" (the one channel retro/streamex ever
    // open); a device-streaming platform opening a second channel (e.g.
    // "keepalive") passes its own label. A message for a channel that
    // isn't open yet/anymore is silently dropped, same as before.
    // Rend VRAI quand le message est réellement parti.
    //
    // Il ne rendait rien, et un canal fermé était donc indistinguable d'un
    // envoi réussi. L'appelant qui avait un second chemin (le WebSocket de sa
    // plateforme) ne pouvait pas savoir qu'il fallait le prendre : il rendait
    // la main en croyant avoir envoyé. C'est ce qui a coûté toute une soirée
    // de manette morte sur streamex (2026-09-07) — le canal n'était pas
    // ouvert, le WebSocket l'était, et personne ne le lui a demandé.
    const sendMessage = useCallback((data, label = "input") => {
        const channel = dataChannelsRef.current.get(label);

        if (channel?.readyState !== "open") {
            return false;
        }

        channel.send(data);

        return true;
    }, []);

    // renegotiate — for a device pushing a FRESH offer outside the normal
    // gateway ICE-restart-on-disconnect path (a console's own signaling
    // channel telling the browser "here's a new offer, the network
    // changed"). Applies it to the SAME RTCPeerConnection this component
    // already owns, re-applies latency hints to the resulting receivers
    // (a plain renegotiation doesn't refire ontrack for tracks that
    // already existed), and returns the answer SDP for the caller to push
    // back wherever the offer came from — NOT the negotiation socket, since
    // this offer didn't come from the gateway's own viewer-offer route.
    // Retro/streamex have no such path and never call this.
    const renegotiate = useCallback(async (offerSdp) => {
        const pc = pcRef.current;

        if (!pc) {
            return null;
        }

        await pc.setRemoteDescription({ type: "offer", sdp: offerSdp });
        const answer = await pc.createAnswer();
        const answerSdp = applyLowLatencyAnswerSdp(answer.sdp);
        await pc.setLocalDescription({ type: answer.type, sdp: answerSdp });
        pc.getReceivers().forEach((receiver) => applyReceiverLatencyHints(receiver));

        return answerSdp;
    }, []);

    // setQuality — demander à la passerelle un flux pour ce spectateur (0 celui
    // de la partie, puis ses paliers, chantier 58) ; il basculera sur sa
    // prochaine image clé.
    const setQuality = useCallback(
        (want) => sendMessage(JSON.stringify({ type: "quality", want }), "control"),
        [sendMessage],
    );

    // getRawStats — an escape hatch for a caller that needs getStats()
    // continuously (remote-play's network-loss sampling for bitrate
    // adaptation runs regardless of whether the debug panel is open,
    // unlike setStatsMonitoring's own gated polling above). Returns null
    // if there's no live peer connection yet.
    const getRawStats = useCallback(() => pcRef.current?.getStats() ?? null, []);

    // setMicrophone — le micro de la page sur sa piste (chantier 71) : une piste de getUserMedia, ou null pour le couper.
    // Sans renégocier (`replaceTrack`). Rend faux quand la page ne négocie pas la voix.
    const setMicrophone = useCallback(async (track) => {
        micTrackRef.current = track || null;
        const transceiver = micTransceiverRef.current;

        if (!transceiver) {
            return false;
        }
        await transceiver.sender.replaceTrack(track || null);

        return true;
    }, []);

    useImperativeHandle(
        ref,
        () => ({
            createViewer,
            attach,
            cleanup,
            sendMessage,
            setStatsMonitoring,
            renegotiate,
            getRawStats,
            setQuality,
            setMicrophone,
            // Real DOM access for callers that need actual browser APIs a
            // data callback can't provide (e.g. Blackscreen.jsx's
            // usePictureInPictureOnHide calling video.requestPictureInPicture()
            // directly) — a getter so it always reflects the current node,
            // not a stale one captured when the handle object was built.
            get videoElement() {
                return videoRef.current;
            },
            // viewerId of the viewer this component currently owns, or null.
            // The PAGE creates the viewer now (one per page, from the
            // sessionId alone — see SessionStream), so a platform hook that
            // must put its own viewerId on the wire (retro's start/join/
            // spectate message, streamex's WS query) reads it from here
            // instead of calling createViewer a second time and tearing the
            // video back down.
            get viewerId() {
                return gatewayRef.current?.viewerId ?? null;
            },
            get iceConnectionState() {
                return pcRef.current?.iceConnectionState ?? null;
            },
        }),
        [createViewer, attach, cleanup, sendMessage, setStatsMonitoring, renegotiate, getRawStats, setQuality, setMicrophone],
    );

    return (
        <div>
            <video
                ref={videoRef}
                autoPlay
                playsInline
                // Rien tant qu'aucune image n'est là, pas l'affiche de la
                // WebView d'Android (NO_POSTER).
                poster={NO_POSTER}
                // ALWAYS muted, and that costs nothing: the sound is on the
                // <audio> sibling below, so this element never carries an
                // audio track. It used to follow the mute switch, which meant
                // that with sound on it was an UNMUTED element trying to
                // autoplay without a user gesture — blocked outright. The
                // stream then arrived, the bytes counted up, and the element
                // sat paused: the black screen at the start of every session,
                // which a manual play() fixed and which is why poking another
                // tab sometimes "woke it up" (found by the user, 2026-08-25).
                // EN MODE COMBINÉ, C'EST CET ÉLÉMENT QUI PORTE LE SON — le
                // museler pour toujours le supprimerait purement et
                // simplement. Sinon il reste muet en permanence, sans que ça
                // coûte quoi que ce soit : la piste audio est sur l'élément
                // voisin.
                muted={combinedAudioVideo ? muted : true}
                style={{
                    width: "100%",
                    minWidth: "100%",
                    maxWidth: "100vw",
                    minHeight: "100%",
                    maxHeight: "var(--gameflex-visible-height)",
                    alignSelf: "flex-start",
                    objectFit: "contain",
                    // THE WHOLE PICTURE IN ITS BOX — the caller gave this element a box with a
                    // real height (a fullscreen surface, a thumbnail) and
                    // wants the WHOLE picture inside it. Without a height the
                    // element only obeys its width, so a 4:3 game on a 16:9
                    // screen computes taller than the screen and the surface
                    // clips it: picture off the top and bottom, and a video
                    // that looks zoomed (reported live 2026-08-25 in
                    // fullscreen). `contain` letterboxes instead of cropping —
                    // black bars are the honest answer to a shape mismatch.
                    // LES PIXELS DU JEU (#908) : ses proportions et des pixels nets, quand le flux les porte.
                    ...gamePixels,
                }}
            />
            {/* L'ÉCRAN CATHODIQUE (#929), par-dessus la vidéo, que le doigt traverse. */}
            {pictureFilter === "crt" && <CrtPicture videoRef={videoRef} aspect={gameAspect} scale={gameScale} />}
            {audioRef && <audio ref={audioRef} autoPlay muted={muted} />}
            {voices && Array.from({ length: VOICE_SLOTS }, (_, slot) => (
                <audio key={`voice-${slot}`} ref={(element) => { voiceElementsRef.current[slot] = element; }} autoPlay muted={voicesMuted} data-voice={slot} />
            ))}
            {children}
        </div>
    );
});

export { GatewayWebRTC };