import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import NavRow from "../../../bricks/NavRow.jsx";
import { offersOrientation } from "../../../bricks/OrientationRows.jsx";
import { Rows } from "../../../bricks/Rows.jsx";
import { SelectRow } from "../../../bricks/SelectRow.jsx";
import { SwitchRow } from "../../../bricks/SwitchRow.jsx";
import { probeNetworkAndSuggestPreset } from "../../../engine/stream/shared/libs/network-probe.js";
import { can, skipsFramesNote } from "../../../libs/capabilities.js";
import { useData } from "../../../libs/data.jsx";
import { parseFederatedId } from "../../../libs/federated-host.js";
import { formatLatency, formatRate } from "../../../libs/format.js";
import { fullscreenState, offersFullscreen } from "../../../libs/fullscreen.js";
import { chooseOrientation } from "../../../libs/orientation.js";
import { useScreenOrientation } from "../../../libs/screen-orientation.js";
import { offeredOf, PICTURE_FILTERS, resolutionLabel, savePictureFilter, sizeOption, streamOptionsOf, streamSizesOf } from "../../library/GameSettings.jsx";
import { usePlayMenu } from "./shared.js";

// LE FLUX DE CET ÉCRAN (chantiers 31 et 58) : automatique, ou l'un des flux de la partie — le sien, puis ses paliers, plus petits, à la
// même cadence, lus dans le canal de contrôle (rien d'inventé ici).
const streamLabel = (t, stream) => t("play.video.stream", { height: stream.height, fps: stream.fps });

// Le flux reçu, dans l'en-tête du panneau : sa taille, puis sa cadence.
export function useStreamFacts(switches) {
    const { t } = useTranslation();
    const stream = switches.videoStreams[switches.videoCurrent];

    return stream ? [`${stream.height}p`, t("play.video.rate", { fps: stream.fps })] : [];
}

// Pourquoi une partie n'a qu'un flux : déjà au plus petit (streamex), l'image encodée par la console (Remote Play), ou un type
// de partie sans paliers (le rétro, le téléphone).
const singleReason = (platform) => (platform === "streamex" ? "single" : platform === "remoteplay" ? "singleConsole" : "singleKind");

// Le plus grand flux de la partie que la mesure permet.
const streamFitting = (streams, resolution) => {
    const height = parseInt(resolution, 10);
    const index = streams.findIndex((stream) => stream.height <= height);

    return index >= 0 ? index : streams.length - 1;
};

// LA ROTATION DE L'ÉCRAN (`#891`) : à gauche (−90°), non, à droite (+90°) — les orientations de Réglages › Application
// (libs/screen-orientation.js). Le demi-écran compte pour l'écran droit ; il n'y a pas d'écran à l'envers. POUR CETTE PARTIE SEULEMENT
// (`#906`) : rien n'est gardé, la partie quittée rend l'orientation des réglages (Play.jsx). Refusée par l'écran, un avis le dit.
const TURNS = ["landscape", "auto", "landscape-reverse"];
const TURN_NAMES = { landscape: "play.rotate.left", auto: "play.rotate.none", "landscape-reverse": "play.rotate.right" };

export function StreamPanel() {
    const { t } = useTranslation();
    const { session, switches, set, context, then, act, watchOnly } = usePlayMenu();
    const turnsTheApp = can("screenOrientation");
    const orientation = useScreenOrientation();
    const { quality, probe } = useQuality();
    const turned = TURNS.includes(orientation) ? orientation : "auto";
    const measures = switches.isResourceMonitoringVisible ? "panel" : switches.isCompactStatsVisible ? "compact" : "none";
    const turn = (target) => chooseOrientation(target, turnsTheApp, { forGame: true }).then((applied) => act(() => !applied
        && context.toast.open(t(turnsTheApp ? "settings.orientationFailed" : "settings.orientationRefused"), { variant: "warning" })));

    return (
        <Rows>
            {quality}
            {/* LE FILTRE DE L'IMAGE D'UN JEU RÉTRO (#929) : le même choix que dans « Réglages du flux » de la console, gardé dans ce
                navigateur et appliqué tout de suite, sans relancer la partie. */}
            {session.platform === "retrogaming" && (
                <SelectRow id="pv-filter" label={t("play.video.pictureTitle")} value={switches.pictureFilter}
                    options={PICTURE_FILTERS.map((filter) => ({ value: filter, label: t(`gear.filters.${filter}`) }))} onChange={then((filter) => {
                        savePictureFilter(session.consoleId, filter);
                        set({ pictureFilter: filter });
                    })} />
            )}
            {!watchOnly && offersOrientation(turnsTheApp) && <SelectRow id="pm-rotate" label={t("play.rotate.label")} value={turned}
                options={TURNS.map((name) => ({ value: name, label: t(TURN_NAMES[name]) }))} onChange={turn} />}
            {!watchOnly && <SelectRow id="pm-measures" label={t("play.stats.label")} value={measures}
                options={["none", "compact", "panel"].map((name) => ({ value: name, label: t(`play.stats.${name}`) }))}
                onChange={then((next) => set({ isResourceMonitoringVisible: next === "panel", isCompactStatsVisible: next === "compact" }))} />}
            <SwitchRow id="pm-fullscreen" label={t("play.fullscreen.label")} note={offersFullscreen() ? null : t(`play.fullscreen.${fullscreenState()}`)}
                checked={fullscreenState() === "already" || (offersFullscreen() && Boolean(switches.isFullscreen))}
                disabled={!offersFullscreen()} onChange={then((on) => set({ isFullscreen: on }))} />
            {can("castToTv") && !watchOnly && switches.castApplicationId && <SwitchRow id="pm-cast" label={t("play.cast.label")} help={t("play.cast.help")} checked={Boolean(switches.isChromeCasting)}
                onChange={then((on) => set({ isChromeCasting: on }))} />}
            {probe}
        </Rows>
    );
}

// LA TAILLE DU FLUX D'UNE PARTIE RÉTRO CHANGE EN PLEINE PARTIE (`#93` ; le porteur, 2026-12-08 : « Je n'avais pas la possibilité de baisser
// la qualité de l'image quand j'étais en 1080p@60 ») : un seul flux, que le propriétaire redimensionne (`resize`, déclaré par la partie :
// le téléphone ne le sait pas encore) ; les autres le reçoivent à la nouvelle taille. Les tailles sont celles que la console propose
// chez le serveur de la partie (chantier 108, streamSizesOf) : celui d'ici, ou le serveur ami d'une partie fédérée (`srvN:` dans
// l'adresse de la page). LA RÉSOLUTION CHOISIE EST UN PLAFOND (#908) : un jeu plus petit part à sa taille.
//
// LE TEST DE VITESSE, EN PARTIE AUSSI (#843) : la latence et le débit vers le serveur de la partie, puis le plus grand flux qu'ils
// permettent. Une partie qui n'a qu'un flux ne montre que les chiffres. Le flux en cours occupe une part du réseau pendant la mesure : le
// débit lu est ce qui reste à côté de lui.
//
// Deux lignes, posées à part (`quality`, `probe`) : le test, un geste, vient après tous les réglages du panneau.
function useQuality() {
    const { t } = useTranslation();
    const { sessionId } = useParams();
    const { session, switches, set, extra, then } = usePlayMenu();
    const { consoles, servers } = useData();
    const [probing, setProbing] = useState(false);
    const [measured, setMeasured] = useState("");
    const { platform, consoleId } = session;
    const sizes = streamSizesOf((consoles || []).find((entry) => entry.id === consoleId) || { id: consoleId }, parseFederatedId(sessionId)?.serverId ?? null, servers);
    const streams = switches.videoStreams;
    const single = streams.length < 2;
    const resizes = single && Boolean(extra.resize) && streams.length === 1;
    const sizeName = (resolution) => (resolution === "console" ? resolutionLabel(t, resolution) : `${parseInt(resolution, 10)}p`);

    const detect = async () => {
        setProbing(true);

        try {
            const { latencyMs, throughputKbps, suggestion } = await probeNetworkAndSuggestPreset();
            const found = [t("gear.probeLatency", { latency: formatLatency(latencyMs) }), t("gear.probeThroughput", { throughput: formatRate(throughputKbps) })];

            if (!suggestion) {
                setMeasured(t("gear.probeUnreachable"));
            } else if (resizes) {
                const resolution = offeredOf(sizes, suggestion.resolution, false);
                extra.resize(resolution);
                setMeasured([...found, t("play.video.probeStream", { stream: sizeName(resolution) })]);
            } else if (single) {
                setMeasured(found);
            } else {
                const index = streamFitting(streams, suggestion.resolution);
                set({ videoQuality: String(index) });
                setMeasured([...found, t("play.video.probeStream", { stream: streamLabel(t, streams[index]) })]);
            }
        } catch {
            setMeasured(t("gear.probeFailed"));
        }
        setProbing(false);
    };
    const choices = resizes ? streamOptionsOf("resolution", false, sizes).map((resolution) => sizeOption(resolution, sizeName(resolution), resolution, t))
        : single ? streams.map((stream) => ({ value: "0", label: streamLabel(t, stream) }))
            : [{ value: "auto", label: t("play.video.autoShort") }, ...streams.map((stream, index) => sizeOption(String(index), `${stream.height}p`, `${stream.height}p`, t))];
    const value = resizes ? (streams[0].ceiling ? `${streams[0].ceiling}p` : "console") : single ? "0" : switches.videoQuality;
    const choose = then((next) => (resizes ? extra.resize(next) : set({ videoQuality: next })));
    const received = streams[switches.videoCurrent];
    const note = (received && skipsFramesNote(`${received.height}p`, t)) || (single && !resizes ? t(`play.video.${singleReason(platform)}`) : null);

    return {
        quality: choices.length > 0 && <SelectRow id="pv-quality" label={t("play.video.streamTitle")} value={value} options={choices} onChange={choose} disabled={single && !resizes}
            note={note} />,
        probe: <NavRow id="pv-probe" label={t("gear.autoDetect")} help={probing ? t("submit.probe.measuring") : measured || t("play.video.probeHelp")} opens="action" icon="bi-wifi" pending={probing}
            onOpen={detect} />,
    };
}
