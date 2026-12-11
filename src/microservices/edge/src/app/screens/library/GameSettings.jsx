import React, { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { consoleDefaults, downloadGameCheats, fetchServer, gameCheats, gamePreset, listBios, listCores, listStreamexSaves, listUserStates, readToken, romSource, saveRAMOf,
    stateThumbnailPath } from "../../libs/api.js";
import { counted, dateTime, day, fact, formatLatency, formatRate, formatSize, serverNamed, STATUS_VARIANT, statusOf, timeOf } from "../../libs/format.js";
import { cheatServerFile } from "../../libs/cheats.js";
import { discName } from "../../libs/games.js";
import { sourcesOf } from "../../libs/metadata.js";
import { splitTitle } from "../../libs/visuals.js";
import { autoBitrateOf, probeNetworkAndSuggestPreset } from "../../engine/stream/shared/libs/network-probe.js";
import { CLIENT, clientAccounts } from "../../libs/client.js";
import { federationSession, needsFederatedSignIn, peerOrigin, useFederationSession } from "../../libs/federation.js";
import { accountChoices, ClientAccountSection, FederatedRefusal, FederatedTokenForm } from "../access/FederatedAccount.jsx";
import { federatedAccountPath } from "../../settings/profile/Federation.jsx";
import { allows, hostRefusal, useAuth, useData } from "../../libs/data.jsx";
import { isFavorite, setFavorite, useFavorites } from "../../libs/favorites.js";
import { focusElement } from "../../libs/input.js";
import { toast } from "../../shell/Shell.jsx";
import SidePanel from "../../shell/SidePanel.jsx";
import { FormButton } from "../../ui/Forms.jsx";
import { GameBanner } from "./HeroArt.jsx";
import { gameSettingsPath } from "../../settings/consoles/Games.jsx";
import { ButtonSection, useFormReply } from "../../bricks/ButtonSection.jsx";
import { ChoiceRow } from "../../bricks/ChoiceRow.jsx";
import { DangerSection } from "../../bricks/DangerSection.jsx";
import { EmptyState } from "../../bricks/EmptyState.jsx";
import { GameFacts } from "../../bricks/GameFacts.jsx";
import { InfoRow } from "../../bricks/InfoRow.jsx";
import { Loading } from "../../bricks/Loading.jsx";
import NavRow from "../../bricks/NavRow.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { SelectRow } from "../../bricks/SelectRow.jsx";
import { SwitchRow } from "../../bricks/SwitchRow.jsx";
import { useConfirm } from "../../bricks/use-confirm.jsx";
import { paramInLanguage } from "../../settings/consoles/params/Emulator.jsx";
import { originView } from "../../bricks/Origin.jsx";
import { useDevicePads } from "../../engine/libs/gamepad-presence.js";
import {
    ARROWS, DIRECTIONS, KEY_TARGETS, KEYBOARD_MOUSE_CONSOLES, MOUSE_SPEEDS, MOUSE_TARGETS, mouseSpeedOf, NO_BUTTON, PAD_TARGETS, padButtonsOf,
    padMappingOf, PC_LAYOUT_PADS, savePadMapping, stickKeyFallback, stickKeyOf, stickModeOf, STICK_MODES, STICKS, withChoice,
} from "../../engine/stream/streamex/pad-mapping.js";
import { padKind } from "../../libs/glyphs.js";

// L'ENGRENAGE D'UN JEU : « Informations et réglages » — ce que la fiche verrouillée
// montrait, et les réglages de la fiche d'un jeu de la webapp (GameDetailPanel.jsx),
// recopiés et rien de plus : le disque, l'émulateur, le BIOS, les réglages du flux, les
// sauvegardes — et, dans « Plus », le jeu parmi mes favoris (le porteur, 2026-11-16 : il
// remplace le téléchargement de la ROM, parti au Catalogue des Réglages). Puis « Continuer » :
// le choix de l'état à reprendre.
//
// OÙ VIT CHAQUE RÉGLAGE, ET COMMENT IL ATTEINT LE LANCEMENT. Jouer ouvre toujours
// la page du jeu de la webapp (`?game=`), une autre origine : le launcher n'écrit
// pas son stockage. Ce qui est réglé ici voyage donc dans le lien
// (`core`, `bios`, `resolution`, `frameRate`, `bitrate`, `state`), que la page lit
// (Games.jsx, `presetFromAddress`) et passe au lancement. L'émulateur et le BIOS ne
// sont gardés nulle part ailleurs (un choix de la fiche, pour un lancement) ; la fiche
// part du défaut de la console, que l'administrateur règle (chantier 53) ;
// le flux est retenu par console dans CE navigateur, comme la webapp le fait chez elle.

// Le choix de l'émulateur et du BIOS, par jeu, pour la page (la webapp ne les garde pas non plus).
const choices = new Map();

export const choiceOf = (gameKey) => choices.get(gameKey) || {};

export const setChoice = (gameKey, change) => choices.set(gameKey, { ...choiceOf(gameKey), ...change });

// LE PRÉRÉGLAGE DU JEU (chantier 95 ; le porteur, 2026-12-01 : « il faut que dans préréglage des jeux on puisse avoir le
// formulaire du patch du jeu afin de voir/choisir le mode qu'on veut ») : ce que ce lancement change à sa fiche, pour le
// cœur choisi — seulement ce qui diffère de ce que le jeu lancerait (`values` par paramètre, `mods` par nom). Comme
// l'émulateur et le BIOS, rien ne s'enregistre ; le kernel le revalide au lancement. Un autre cœur, ou rien de changé : null.
export const presetChoicesOf = (game, core) => {
    const chosen = choiceOf(game.key).preset;

    if (!chosen || chosen.core !== core) {
        return null;
    }

    return Object.keys(chosen.values).length || Object.keys(chosen.mods).length ? { values: chosen.values, mods: chosen.mods } : null;
};

// LE FLUX QUE L'UTILISATEUR CHOISIT, par console, DANS CE NAVIGATEUR — jamais au compte ni au serveur (le porteur,
// 2026-11-16 : « le choix de flux doit être par navigateur car jouer sur un téléphone dans un bus avec des données
// mobiles n'est pas le même débit que joué sur son ordinateur sur le même réseau à la maison »). Le navigateur ne
// garde que ce qu'il a touché. La clé est celle d'une console à jeux (`ps5`, `snes`…) ou d'une console Remote Play,
// une par appareil (`device-…`, l'identifiant de son écran, Platforms.jsx), qu'elle soit d'ici ou d'un serveur
// fédéré (le porteur, 2026-11-16 : « C'est l'utilisateur qui choisit. »). Chaque lancement envoie le flux entier
// (`streamOf` : le choix, et le défaut pour le reste), son débit « Auto » mesuré à ce moment-là
// (network-probe.js, `withNetworkBitrate`) ; le kernel le revalide.
const STREAM_KEY = (key) => `gameflex-edge-stream:${key}`;

const streamChoiceOf = (key) => {
    try {
        return JSON.parse(localStorage.getItem(STREAM_KEY(key)) || "{}") || {};
    } catch {
        return {};
    }
};

const saveStreamChoice = (key, value) => {
    try {
        localStorage.setItem(STREAM_KEY(key), JSON.stringify(value));
    } catch {
        // Sans stockage, le choix ne vaut que pour cette page.
    }
};

// L'échelle unique du flux (StreamSettings.jsx de la webapp), et ses défauts quand rien n'est choisi : 720p à 60, le
// débit « Auto », pour TOUTES les consoles — les jeux comme le Remote Play, d'ici comme d'un serveur fédéré (le
// porteur, 2026-11-23 : « Tu peux mettre pour tous le stream settings par défaut : 720p@60 » ; 540p à 30 depuis le
// 2026-11-16). Les deux kernels ont le même (`consoles.DefaultStreamResolution`).
// 1440p ET 120 (le porteur, 2026-11-26 : « on devrait aussi proposer le flux 1440p et 120fps ») ; leurs débits avec eux.
const STREAM_OPTIONS = {
    // 360p RETIRÉ (le porteur, 2026-11-30 : « on ne fait plus de 360p ») : quatre choix, en choix segmenté comme la
    // cadence.
    resolution: ["540p", "720p", "1080p", "1440p"],
    frameRate: ["30", "60", "120"],
    bitrate: ["auto", "2000", "4000", "8000", "15000", "25000", "40000"],
};
// LE REMOTE PLAY S'ARRÊTE À 1080p, 60 ET 15 Mbps : une PlayStation n'ouvre que ses modes (consoles.RemotePlayResolution,
// côté kernel) — ses choix s'arrêtent là aussi.
const REMOTE_PLAY_LIMITS = { resolution: "1080p", frameRate: "60", bitrate: "15000" };
export const streamOptionsOf = (name, remotePlay) => (remotePlay
    ? STREAM_OPTIONS[name].slice(0, STREAM_OPTIONS[name].indexOf(REMOTE_PLAY_LIMITS[name]) + 1)
    : STREAM_OPTIONS[name]);
const STREAM_DEFAULTS = { resolution: "720p", frameRate: "60", bitrate: "auto" };
const streamLabel = (name, value) => (name === "frameRate" ? `${value} FPS` : name === "bitrate" ? (value === "auto" ? "Auto" : `${Number(value) / 1000} Mbps`) : value);

// Le flux d'une console dans ce navigateur : son choix, et le défaut pour ce qu'il n'a pas touché — ce que sa tuile
// résume et ce que son lancement envoie.
// Un choix retenu qui n'est plus à l'échelle (un « 360p » d'avant le 2026-11-30) vaut le défaut.
export const streamOf = (key) => {
    const chosen = streamChoiceOf(key) || {};

    return Object.fromEntries(Object.entries(STREAM_DEFAULTS).map(([name, fallback]) => [name, STREAM_OPTIONS[name].includes(chosen[name]) ? chosen[name] : fallback]));
};

// LE FILTRE DE L'IMAGE D'UN JEU RÉTRO (#929 ; le porteur, 2026-12-09 : par console, comme le flux ; « Pixels nets » par
// défaut ; le rétro seulement) : comment CET ÉCRAN dessine les pixels du jeu, que la partie envoie à deux fois sa taille
// (#908). Gardé avec le flux de la console, dans ce navigateur, mais jamais envoyé au lancement : le serveur n'en sait
// rien, c'est la page qui dessine (engine/stream/shared/hooks/use-game-pixels.js, CrtPicture.jsx). La page de la TV
// (le Chromecast) prend celui du téléphone qui l'envoie, par son lien (`?filter=`).
export const PICTURE_FILTERS = ["sharp", "smooth", "crt"];
export const pictureFilterOf = (key) => {
    const chosen = streamChoiceOf(key).filter;

    return PICTURE_FILTERS.includes(chosen) ? chosen : "sharp";
};
export const savePictureFilter = (key, filter) => saveStreamChoice(key, { ...streamChoiceOf(key), filter });
// La ligne du filtre, la même dans « Réglages du flux » et dans le panneau Vidéo du menu d'une partie.
export function PictureFilterRow({ id, value, onChange }) {
    const { t } = useTranslation();

    return (
        <ChoiceRow id={id} label={t("gear.filter")} help={t("gear.filterHelp")} value={value} onChange={onChange}
            options={PICTURE_FILTERS.map((filter) => [filter, t(`gear.filters.${filter}`)])} />
    );
}

// Le résumé d'un flux, sous sa ligne : « 720p · 60 FPS · Auto ».
export const streamSummaryOf = (stream,
    t) => [fact(t("gear.resolution"), stream.resolution), fact(t("facts.fps"), counted(t, "fps", stream.frameRate)), fact(t("gear.bitrate"), streamLabel("bitrate", stream.bitrate))];

// LES CHAMPS DU FLUX — chacun en choix segmenté jusqu'à quatre choix, en sélecteur au-delà (bricks/). Des lignes de
// `Rows`, que StreamPanel complète de son bouton.
function StreamFields({ values, onChange, remotePlay }) {
    const { t } = useTranslation();

    return ["resolution", "frameRate", "bitrate"].map((name) => {
        const options = streamOptionsOf(name, remotePlay);
        const common = { key: name, id: name, label: t(`gear.${name}`), help: t(`gear.${name}Help`), value: values[name], onChange: (value) => onChange(name, value) };

        return options.length > 4
            ? <SelectRow {...common} options={options.map((value) => ({ value, label: streamLabel(name, value) }))} />
            : <ChoiceRow {...common} options={options.map((value) => [value, streamLabel(name, value)])} />;
    });
}

// L'ÉTAT DE « DÉTECTER LE RÉSEAU », ici et dans le menu de la partie (screens/play/Menu.jsx) : rien de mesuré, la
// mesure en cours, la dernière mesure et son heure, ou pourquoi elle n'a rien donné.
export const probeState = (t, probing, measured) => {
    if (probing) {
        return t("submit.probe.measuring");
    }

    return measured ? measured.failed || t("submit.probe.measured", measured) : t("submit.probe.idle");
};

// LE PANNEAU DU FLUX, LE MÊME PARTOUT : celui de l'engrenage d'un jeu (`choiceKey`, sa console) et celui de l'engrenage
// d'une console Remote Play (son appareil, d'ici ou d'un serveur fédéré ; Platforms.jsx). Chaque choix est retenu
// aussitôt dans ce navigateur (le porteur, 2026-11-14 : « c'était automatiquement sauvegarde au changement ») ; puis
// l'auto-détection (StreamSettings.jsx de la webapp) : la latence et le débit vers le serveur du jeu
// (engine/stream/shared/libs/network-probe.js), qui proposent une définition et une cadence. Ce qui n'est pas choisi
// montre le défaut, le même pour toutes les consoles (`streamOf`) ; `onChanged` : la tuile qui le résume se redessine.
// LE TEST DE VITESSE EST CETTE DÉTECTION (#843 ; le porteur, 2026-12-08 : « Détecter le réseau » montre ses chiffres, en
// plus de régler les champs) : la latence, le débit, et le débit qu'un flux « Auto » en prendrait au lancement. Il
// mesure vers le serveur qui servira la partie, comme le lancement : `serverId`, le serveur fédéré du jeu ou de la
// console, sinon le nôtre.
// `filters` : une console rétro, qui a aussi le filtre de l'image (#929).
export function StreamPanel({ choiceKey, onChanged, onClose, remotePlay = false, serverId = null, filters = false }) {
    const { t, i18n } = useTranslation();
    const { servers } = useData();
    const [, redraw] = useState(0);
    const [probing, setProbing] = useState(false);
    // La dernière mesure, l'état du geste (`#844` ; le porteur, 2026-12-08 : « Rien n'a encore été mesuré », puis
    // « Mesuré à 14:32 : 54 ms, 14.14 Mbps ») ; `failed` : pourquoi elle n'a rien donné.
    const [measured, setMeasured] = useState(null);
    const stream = streamOf(choiceKey);
    // La réussite et l'échec de la mesure se disent sous son bouton (`#917`), jusqu'au prochain choix du panneau.
    const reply = useFormReply(stream);
    const keep = (change) => {
        saveStreamChoice(choiceKey, { ...streamChoiceOf(choiceKey), ...change });
        redraw((value) => value + 1);
        onChanged();
    };
    // Le serveur fédéré se joint par l'adresse de ma session chez lui (peerOrigin : son relais, s'il en a un) ; sans
    // session, pas de chiffre plutôt que celui d'un autre serveur.
    const hostToMeasure = async () => {
        if (!serverId) {
            return null;
        }
        const server = (servers || []).find((entry) => String(entry.id) === String(serverId));
        const opened = server ? await federationSession(server.id) : { ok: false };

        return opened.ok ? { origin: peerOrigin(server, opened.session) } : false;
    };
    const autoDetect = async () => {
        reply.clear();
        setProbing(true);

        try {
            const host = await hostToMeasure();
            const { latencyMs, throughputKbps, suggestion } = host === false ? {} : await probeNetworkAndSuggestPreset(host);

            if (suggestion) {
                setMeasured({ at: timeOf(new Date().toISOString(), i18n.language), latency: formatLatency(latencyMs), throughput: formatRate(throughputKbps) });
                keep({ resolution: suggestion.resolution, frameRate: suggestion.frameRate });
                // Ce que la mesure a trouvé et réglé, une chose par puce (le porteur, 2026-12-09 : « en bullet points »).
                reply.success(t("gear.probeDone"), [
                    t("gear.probeLatency", { latency: formatLatency(latencyMs) }),
                    t("gear.probeThroughput", { throughput: formatRate(throughputKbps) }),
                    t("gear.probeSet", { resolution: suggestion.resolution, frameRate: suggestion.frameRate }),
                    ...(streamOf(choiceKey).bitrate === "auto" ? [t("gear.probeAuto", { bitrate: formatRate(autoBitrateOf(throughputKbps, suggestion.resolution)) })] : []),
                ]);
            } else {
                setMeasured({ failed: t("gear.probeUnreachable") });
                reply.warning(t("gear.probeUnreachable"));
            }
        } catch {
            setMeasured({ failed: t("gear.probeFailed") });
            reply.failed(t("gear.probeFailed"));
        }
        setProbing(false);
    };

    return (
        <SidePanel label={t("gear.stream")} firstKey={`resolution-${stream.resolution}`} onClose={onClose}>
            <Section title={t("gear.stream")} help={t("gear.streamHelp")} sense="modify">
                <Rows>
                    <StreamFields values={stream} remotePlay={remotePlay} onChange={(name, value) => keep({ [name]: value })} />
                    {filters && <PictureFilterRow id="filter" value={pictureFilterOf(choiceKey)} onChange={(filter) => keep({ filter })} />}
                </Rows>
            </Section>
            {/* L'auto-détection règle les champs du groupe d'avant : son bouton suit, dans sa propre section. Un geste, rien à
                comparer : `isReplaced` tel quel. */}
            <ButtonSection state={probeState(t, probing, measured)} reply={reply.view}>
                <FormButton id="gear-probe" type="button" kind="other" isReplaced pending={probing} label={t("gear.autoDetect")} onClick={autoDetect} />
            </ButtonSection>
        </SidePanel>
    );
}

// LES CŒURS ET LES BIOS D'UNE CONSOLE, et son défaut (l'émulateur en service, le BIOS par défaut — chantier 53), lus
// une fois pour la page.
const consoleFacts = new Map();

// LA BASE DE CODES D'UN JEU RÉTRO (`#884`, chantier 102) : ce que son dossier a de libretro-database, et la ligne qui les
// télécharge, ou les retélécharge après confirmation (le porteur, 2026-12-08 : « on peut retélécharger » ; un
// `libretro.txt` supprimé ramène « Télécharger »). Une ligne d'action, pas un bouton : la page n'a qu'un formulaire à
// bouton (`#850`). Dans le préréglage et dans le panneau des codes de la partie ; cachée quand l'émulateur n'applique pas
// de codes. Rien ne s'y active : chaque joueur choisit dans sa partie. `onMessage(texte, échec)` : le toast de la page ;
// `onDownloaded` : après un téléchargement réussi (la partie relit son dossier). LE NOMBRE DE CODES DE LA BASE DANS LE
// SOUS-TITRE DE « RETÉLÉCHARGER », plus de ligne à lui (le porteur, 2026-12-09 : « retirer code de la base dans
// préréglage, tu mettras le nombre de code dans le sous de retélécharger. Par exemple tu peux avoir un sous-titres : 709
// codes dans la base • remplacer les codes par leur dernière version »).
//
// « TÉLÉCHARGER », DEPUIS LIBRETRO OU UN SERVEUR FÉDÉRÉ (le porteur, 2026-12-09 : « il faut aussi rajouter dans la section
// "Base de codes libretro" qui en passant devient "Télécharger". Les liens pour télécharger depuis les fédérations. Tu
// auras donc, télécharger depuis Libreto, télécharger depuis (nom de la fédération) ») : une ligne pour libretro, puis
// une par serveur fédéré de mon registre, sans les interroger à l'ouverture (sa réponse : « Tous mes serveurs ») — un
// serveur sans codes pour ce jeu le dit au geste. Ce qu'un serveur prête, toute sa liste du jeu, va dans
// `server-<id>.txt` ; sa ligne propose de retélécharger quand ce fichier est là. Pas de serveur pour le jeu d'une partie
// fédérée (`host`) : ses codes sont chez son serveur, qui a son propre registre.
export function CheatsSourceSection({ consoleId, reference, core = "", game = null, host = null, onMessage, onDownloaded = null }) {
    const { t } = useTranslation();
    const confirm = useConfirm();
    const { servers } = useData();
    const [state, setState] = useState(undefined);
    // La source en cours de téléchargement : « libretro », ou l'identifiant d'un serveur.
    const [pending, setPending] = useState(null);

    useEffect(() => {
        let cancelled = false;
        setState(undefined);
        gameCheats(consoleId, reference, core, game, host).then((answer) => !cancelled && setState(answer.ok ? answer.data : null));

        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [consoleId, reference, core, game?.disk, host?.origin]);

    if (state === null || (state && !state.supported)) {
        return null;
    }
    // Le fichier d'un serveur dans l'état du dossier (null s'il n'y est pas), et ses codes.
    const serverFile = (data, serverId) => (data?.files || []).find((file) => file.name === cheatServerFile(serverId)) || null;
    const download = async (serverId) => {
        setPending(serverId ?? "libretro");
        const answer = await downloadGameCheats(consoleId, reference, core, game, host, serverId);
        setPending(null);

        if (!answer.ok) {
            onMessage(answer.errorMessage || t("gear.cheats.downloadFailed"), true);

            return;
        }
        setState(answer.data);
        onMessage(t("gear.cheats.downloaded", { count: serverId === null ? answer.data?.libretro || 0 : serverFile(answer.data, serverId)?.count || 0 }), false);
        onDownloaded?.();
    };
    // Une ligne de téléchargement : télécharger, ou retélécharger après confirmation, son nombre de codes dans le sous-titre.
    const sourceRow = ({ id, icon, name, serverId, downloaded, count, help, countKey }) => (
        <NavRow key={id} id={id} icon={icon} label={t(downloaded ? "gear.cheats.redownload" : "gear.cheats.download", { name })}
            help={downloaded ? [fact(t("play.cheats.title"), t(countKey, { count })), fact(t("gear.cheats.redownload", { name }), t("gear.cheats.redownloadHelp"))] : help}
            opens={downloaded ? "confirm" : "action"} pending={pending === (serverId ?? "libretro")} disabled={pending !== null && pending !== (serverId ?? "libretro")}
            onOpen={downloaded
                ? () => confirm({ title: t("gear.cheats.redownloadTitle", { name }), message: t("gear.cheats.redownloadConfirm", { name }),
                    confirmLabel: t("gear.cheats.redownload", { name }), onConfirm: () => download(serverId) })
                : () => download(serverId)} />
    );
    const peers = host ? [] : servers || [];

    return (
        <Section title={t("gear.cheats.sourceTitle")} help={t(peers.length > 0 ? "gear.cheats.sourceHelpServers" : "gear.cheats.sourceHelp")} sense="modify">
            {state === undefined ? <Loading /> : (
                <Rows>
                    {sourceRow({ id: "cs-download", icon: "bi-cloud-download", name: t("gear.cheats.libretro"), serverId: null, downloaded: Boolean(state.downloaded),
                        count: state.libretro || 0, help: t("gear.cheats.downloadHelp"), countKey: "gear.cheats.inBase" })}
                    {peers.map((server) => {
                        const file = serverFile(state, server.id);

                        return sourceRow({ id: `cs-server-${server.id}`, icon: "bi-arrow-left-right", name: serverNamed(server, server.id, t), serverId: server.id,
                            downloaded: file !== null, count: file?.count || 0, help: t("gear.cheats.serverHelp"), countKey: "gear.cheats.inServer" });
                    })}
                </Rows>
            )}
        </Section>
    );
}

export function useConsoleFacts(consoleId) {
    const [facts, setFacts] = useState(() => consoleFacts.get(consoleId) || null);

    useEffect(() => {
        if (consoleFacts.has(consoleId)) {
            setFacts(consoleFacts.get(consoleId));

            return undefined;
        }
        let cancelled = false;
        Promise.all([listCores(consoleId), listBios(consoleId), consoleDefaults(consoleId)]).then(([cores, bios, defaults]) => {
            const found = {
                cores: cores.ok ? cores.data || [] : [],
                bios: bios.ok ? (bios.data || []).map((entry) => (typeof entry === "string" ? entry : entry.name)).filter(Boolean) : [],
                defaults: defaults.ok ? defaults.data?.inUse || {} : {},
            };
            consoleFacts.set(consoleId, found);

            if (!cancelled) {
                setFacts(found);
            }
        });

        return () => {
            cancelled = true;
        };
    }, [consoleId]);

    return facts;
}

// LES SAUVEGARDES DU COMPTE : les états de tout le rétro et les jeux des consoles
// récentes qui en ont une — deux lectures pour la bibliothèque. `null` tant qu'on ne sait pas.
// `host` — au client de la fédération, celles du compte choisi chez le serveur du jeu (`{origin, token}`, sa session ;
// savesHost) : vues, jamais gérées d'ici (chantier 100, idée 8).
export function useUserSaves(host = null) {
    const [saves, setSaves] = useState(null);

    useEffect(() => {
        let cancelled = false;
        Promise.all([listUserStates("", host), listStreamexSaves("", host)]).then(([states, streamex]) => {
            if (!cancelled) {
                setSaves({ states: states.ok ? states.data || [] : [], streamex: streamex.ok ? streamex.data?.games || [] : [] });
            }
        });

        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [host?.origin, host?.token]);

    return saves;
}

// LÀ OÙ SE LISENT LES SAUVEGARDES D'UN JEU FÉDÉRÉ : chez son serveur, avec ma session de là-bas — au client de la
// fédération celle du compte choisi (chantier 100, idée 8 ; le porteur : « Les sauvegardes suivent le compte choisi »).
// PARTOUT, pas seulement au client (le porteur, 2026-12-07, `#873` : « En federation, le continue qui permet de choisir
// les save states ne fonctionne », « On ne le voit pas du tout ») : sur un serveur, le téléphone, un PC et GameFlex OS,
// la partie part aussi chez le pair, sous le compte de là-bas, où sont ses états. Null pour un jeu d'ici, et sans
// session : notre kernel.
export const savesHost = (server, session) => (server && session ? { origin: peerOrigin(server, session), token: session.token } : null);

// La SRAM d'un disque (sa carte mémoire, sa cartouche), pour ce compte : `undefined` tant qu'on ne sait pas.
const sramCache = new Map();

export function useSaveRAM(consoleId, reference, enabled) {
    const key = `${consoleId}|${reference}`;
    const [, redraw] = useState(0);

    useEffect(() => {
        if (!enabled || !reference || sramCache.has(key)) {
            return undefined;
        }
        let cancelled = false;
        sramCache.set(key, undefined);
        saveRAMOf(consoleId, reference).then((answer) => {
            sramCache.set(key, answer.ok ? answer.data : null);

            if (!cancelled) {
                redraw((value) => value + 1);
            }
        });

        return () => {
            cancelled = true;
        };
    }, [key, enabled, consoleId, reference]);

    return sramCache.get(key);
}

// Les cœurs qui peuvent tourner ici, et le choisi : celui de la fiche (pour ce lancement, rien n'est enregistré), sinon
// l'émulateur par défaut de la console (le porteur, 2026-11-13 : « dans la fiche de jeu avant de lancer le jeu on peut
// toujours choisir quel émulateur on veut »), sinon le premier installé, sinon le premier.
//
// CE QUE « JOUER » LANCERA (chantier 91) : un émulateur de la console, ou l'un de ses PORTS — un cœur qui n'est pas un
// émulateur mais le jeu recompilé, que le registre nomme (`console.ports`) et que le kernel ne propose que pour les jeux
// qu'il accepte (`rom.ports`). Tous dans UNE liste (le porteur, 2026-11-30 : « Pour le préréglage il faut que ça soit
// dans un seul selectbox avec les options, par exemple : kytyPS5 (streamex), AstroHybrid (streamex - ports[-mobile]) ») :
// `labelOf` ajoute « ports » (« ports-mobile » pour un port du téléphone) au nom d'un port ; `accepts` dit si le cœur
// peut lancer ce jeu — un port qui n'accepte pas cette copie est grisé. Un port choisi qui ne l'accepte plus revient à
// l'émulateur par défaut.
export const coreChoice = (console, facts, game, rom) => {
    const ports = console.ports || [];
    const portOf = (name) => ports.find((port) => port.core === name);
    const names = console.cores || [];
    const emulators = names.filter((name) => !portOf(name));
    const accepts = (name) => !portOf(name) || (rom?.ports || []).includes(name);
    const labelOf = (name) => {
        const port = portOf(name);

        if (!port) {
            return name;
        }
        const kind = port.mobile ? "ports-mobile" : "ports";

        return name.endsWith(")") ? `${name.slice(0, -1)} - ${kind})` : `${name} (${kind})`;
    };
    const installed = (name) => !facts?.cores?.length || facts.cores.some((core) => core.installed && core.name === name);
    // UN JEU PC INSTALLÉ GARDE L'ÉMULATEUR DE SON INSTALLATION (le porteur, 2026-12-09, « Verrouillé ») : son correctif
    // le désigne (`rom.installedWith`), et le kernel le prend de toute façon. Il en change en se réinstallant.
    const locked = names.includes(rom?.installedWith) ? rom.installedWith : "";
    const chosen = choiceOf(game.key).core;
    const fallback = facts?.defaults?.core;
    const selected = locked || (names.includes(chosen) && accepts(chosen) ? chosen
        : names.includes(fallback) && accepts(fallback) && installed(fallback) ? fallback
            : emulators.find(installed) || emulators[0] || "");

    return { names, hasPorts: ports.length > 0, accepts, labelOf, installed, selected, locked: locked !== "" };
};

// LES BIOS d'une console : ceux qu'elle réclame, ceux qu'elle accepte, puis ceux
// du disque (comme `biosOptions` dans la webapp) ; « Par défaut » en tête.
export const biosChoice = (console, facts, game) => {
    const present = new Set((facts?.bios || []).map((name) => name.toLowerCase()));
    const names = [];
    const seen = new Set();

    for (const name of [...(console.bios || []), ...(console.biosOptional || []), ...(facts?.bios || [])]) {
        if (!seen.has(name.toLowerCase())) {
            seen.add(name.toLowerCase());
            names.push(name);
        }
    }
    const required = console.bios || [];

    return {
        names,
        isPresent: (name) => present.has(name.toLowerCase()),
        missing: required.length > 0 && facts !== null && !required.some((name) => present.has(name.toLowerCase())),
        selected: choiceOf(game.key).bios || "",
        // « Par défaut » : le BIOS par défaut de la console, quand l'administrateur en a choisi un (chantier 53).
        fallback: facts?.defaults?.bios || "",
    };
};

// LE NOM D'UN EMPLACEMENT DE SAUVEGARDE, le même partout (cette fiche, le menu de la partie, Mes sauvegardes) :
// le premier est celui qu'écrit « sauvegarder en partant ».
export const slotName = (slot, t) => (slot === 0 ? t("gear.quitSlot") : t("gear.slot", { slot }));

// Une vignette d'état, chargée avec le jeton (la route le demande) ; d'une copie (`source`), ou
// chez un serveur fédéré (`host`, sous notre compte de là-bas).
export function StateThumbnail({ consoleId, reference, slot, source = "", host = null, version = "" }) {
    const [url, setUrl] = useState(null);

    useEffect(() => {
        let cancelled = false;
        let made = null;
        const token = host ? host.token : readToken();
        const path = `${stateThumbnailPath(consoleId, reference, slot, source)}${version ? `&v=${encodeURIComponent(version)}` : ""}`;
        fetch(host ? `${host.origin}${path}` : path, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
            .then((response) => (response.ok ? response.blob() : null))
            .then((blob) => {
                if (!cancelled && blob && blob.type.startsWith("image/")) {
                    made = URL.createObjectURL(blob);
                    setUrl(made);
                }
            })
            .catch(() => {});

        return () => {
            cancelled = true;

            if (made) {
                URL.revokeObjectURL(made);
            }
        };
    }, [consoleId, reference, slot, source, host, version]);

    return (
        <span className="thumb ratio ratio-4x3 rounded overflow-hidden bg-body-secondary flex-shrink-0">
            {url ? <img className="object-fit-cover" src={url} alt="" /> : <span className="d-flex align-items-center justify-content-center text-body-tertiary"><i className="bi bi-image"></i></span>}
        </span>
    );
}


// « INFORMATIONS ET RÉGLAGES » — l'engrenage.
// LE COMPTE CHEZ LE SERVEUR FÉDÉRÉ D'UN JEU (chantier 20) : on y joue sous son compte de là-bas. Il SE GÈRE DANS RÉGLAGES ›
// PROFIL › FÉDÉRATION (le porteur, 2026-11-16 : « Enleve le lien "oublier mon jeton" car cela ce gére dans
// settings/profile/fédération. Et non pas ici. ») : l'engrenage dit sous quel compte on y joue — sans lien (le porteur,
// 2026-11-16 : « On retire quand on est déjà connecté sur le serveur fédéré. Si on ne l'est pas alors on affiche le
// lien. »). Sans compte, ou avec un jeton refusé, la ligne mène à la page de ce compte, où l'on colle son invitation ou son
// jeton ; une autre raison de ne pas y être se dit (FederatedAccount.jsx). Chacun de ces blocs est son propre groupe,
// titre compris : rien autour, sinon deux intitulés se suivent.
// `server` et `federation` : le serveur du jeu et ma session chez lui, lus une fois par l'engrenage (la ligne Compte s'en
// sert aussi).
// Au client de la fédération, ses comptes connectés : S'authentifier (`onSignIn`, l'écran du code) et Se déconnecter.
function PeerAccount({ server, federation, onSignIn }) {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { session, code, loading } = federation;

    if (!server) {
        return null;
    }
    if (CLIENT) {
        return <ClientAccountSection server={server} federation={federation} onSignIn={onSignIn} />;
    }
    if (session) {
        return <Section title={t("federation.playingAtTitle", { server: server.name })} help={t("federation.playingAtHelp", { name: session.displayName || session.username, server: server.name })} />;
    }
    if (loading) {
        return <Section title={t("gear.peerAccount")} help={t("myFed.accountHelp")} sense="info"><Loading /></Section>;
    }
    if (code === "noFederatedAccount" || code === "accountRefused") {
        return (
            <Section title={t("gear.peerAccount")} help={t(`federation.errors.${code}`, { server: server.name })} sense="info">
                <Rows>
                    <NavRow id="g-peer-account" icon="bi-person-plus" label={t("gear.peerAccountManage")} help={t("gear.peerAccountManageHelp")}
                        onOpen={() => navigate(federatedAccountPath(server.id))} />
                </Rows>
            </Section>
        );
    }

    return <FederatedRefusal server={server} code={code} />;
}

// L'ENGRENAGE EN DIRECTION C (validée par le porteur le 2026-11-13 ; docs/reports/2026-11-13-launcher-modeles/), tel
// que le porteur l'a revu le 2026-11-14 (chantier 53, P12) :
//   - EN TÊTE, LE VISUEL DU JEU (« en premier on va rajouter le background et par dessus le logo/icône du jeu au centre
//     de celui-ci ») : GameBanner, HeroArt.jsx ;
//   - ce qui change ce que « Jouer » lancera, en DEUX tuiles côte à côte (« regrouper "Disc", "Emulator" et "BIOS" dans un
//     seul formulaire. Comme ça on aura préréglage et flux côte à côte. ») : « Préréglage » — l'émulateur, et le disque
//     choisi quand il y en a plusieurs — ouvre UN formulaire, le disque, l'émulateur et le BIOS, ceux qui valent pour la
//     console ; « Flux » ouvre le sien. Chacun s'applique à mesure (rien ne s'enregistre : un choix de lancement) ;
//   - puis les sauvegardes, puis les informations, qu'on consulte, en bas : « Statut » à la place de « Émulateur »
//     (« dans section "Information" remplace la ligne "Emulator" par "Status" ou "State" du jeu »), et « Joueurs » quand
//     une source le sait (« si possible, si on peut avoir l'info, rajouter le nombre de joueurs possible »).
// LA MACHINE QUI FERA TOURNER UNE CONSOLE DE BUREAU, en informations, dans sa section « Serveur » (le porteur, 2026-11-14 :
// « Le message du serveur doit être comme information. Tu créer une section serveur ») — plus en alerte en tête du
// panneau : cet appareil (un disque interne) ou le serveur fédéré du jeu, son GPU, ses cœurs, sa mémoire, tels qu'il les
// déclare (`resources` des capacités, ou de `GET /servers/{id}`) ; l'aide dit si l'émulateur dessine sur ce GPU ou s'il
// tournerait sur le seul processeur. Rien tant qu'on ne les connaît pas. L'avertissement « expérimental » est parti :
// la fiche le dit déjà par sa pastille (le porteur : « Le message expérimental on l'a déjà avec les pastilles »).
// `peer` : les ressources du serveur fédéré du jeu, null tant qu'on ne les a pas.
export function serverInfo(console, rom, capabilities, peer, t) {
    if (console?.method !== "streamex") {
        return null;
    }
    const here = !rom?.peer;
    const resources = here ? capabilities?.resources : peer?.resources;

    if (!resources) {
        return null;
    }
    const phone = here && capabilities?.emulatorPackage === "phone";
    const rows = [
        ["machine", "bi-hdd-rack", t("gear.server.machine"), phone ? t("gear.server.thisPhone") : here ? t("gear.server.thisServer") : peer?.hostname || t("gear.server.thatServer")],
        ["gpu", "bi-gpu-card", t("gear.server.gpu"), resources.gpu || t("gear.server.noGpu")],
        // LA MÉMOIRE VIDÉO, sa ligne à elle (le porteur, 2026-11-14 : « Dans serveur, si tu peux mettre le VRAM aussi »).
        resources.gpu && resources.vramBytes > 0 && ["vram", "bi-display", t("gear.server.vram"), formatSize(resources.vramBytes)],
        // LE PROCESSEUR PAR SON NOM, puis ses cœurs (le porteur, 2026-11-14 : « tu peux aussi rajouter le nom du processus ? »).
        (resources.cpu || resources.cpuThreads > 0) && ["cpu", "bi-cpu", t("gear.server.cpu"),
            [resources.cpu, resources.cpuThreads > 0 ? t("gear.server.threads", { count: resources.cpuThreads }) : ""]],
        resources.memoryBytes > 0 && ["memory", "bi-memory", t("gear.server.memory"), formatSize(resources.memoryBytes)],
    ].filter(Boolean);

    return { help: t(resources.gpu ? "gear.server.rendersOnGpu" : phone ? "gear.server.phoneNoGpu" : "gear.server.noGpuHelp"), rows };
}

// LA MANETTE D'UN JEU PC OU STEAM (chantier 97, puis 98 ; le porteur, 2026-12-05 : « il faut qu'on choisit la disposition qu'on souhaite
// […] et ensuite on fait le mapping. Si une manette physique est déjà connecté alors on fait le mapping seulement ») :
// la disposition (`layoutRow`, le réglage `controller` de la fiche Wine, pour ce lancement), puis ce que chaque bouton
// envoie au jeu — un bouton de la manette, une touche du clavier ou la souris (« On mappe la manette avec les touches du
// clavier. Les sticks avec la souris et les touches aussi ») —, retenu dans ce navigateur pour ce jeu (pad-mapping.js).
// Une manette physique branchée : ses boutons, sous leurs noms, sans la disposition — la manette dessinée ne s'affiche
// pas en partie quand une vraie est là. Puis les sticks : la manette, la souris ou quatre touches, et la vitesse de la
// souris, en choix segmentés (`#883` : « remplace les selectbox de Sticks par des button groups ») ; les quatre touches
// d'un stick restent des listes, quatre-vingts touches n'y tiennent pas. Un jeu Steam (le
// porteur, 2026-12-06 : « Dans préréglage de jeux steam tu as oublié le mappage des touches pour manette comme pour pc
// windows ») : le même mappage, sans disposition — sa partie dessine toujours la Xbox 360.
function PadMappingSections({ consoleId, reference, layout, layoutRow }) {
    const { t } = useTranslation();
    const physical = useDevicePads().find((entry) => entry.enabled);
    const family = physical ? padKind(physical.gamepad) : null;
    const pad = PC_LAYOUT_PADS[layout] || PC_LAYOUT_PADS.xbox;
    const [mapping, setMapping] = useState(() => padMappingOf(consoleId, reference, pad));
    const keep = (next) => {
        savePadMapping(consoleId, reference, pad, next);
        setMapping(next);
    };
    // Les touches, sous le nom qu'elles portent ; un bouton de manette et une touche de même lettre se distinguent.
    const keys = KEY_TARGETS.map(({ code, label, named }) => ({ value: code, label: t("gear.padKey", { name: named ? t(`gear.keys.${code}`) : label }) }));
    const none = { value: NO_BUTTON, label: t("gear.padNoButton") };
    const buttonOptions = [
        { label: t("gear.padGroups.pad"), options: PAD_TARGETS.map(({ code, label }) => ({ value: code, label: t("gear.padButton", { name: label }) })) },
        { label: t("gear.padGroups.keyboard"), options: keys },
        { label: t("gear.padGroups.mouse"), options: MOUSE_TARGETS.map(({ code, name }) => ({ value: code, label: t(`gear.mouse.${name}`) })) },
        none,
    ];
    const directionOptions = [...keys, none];
    const stickRows = (stick) => {
        const mode = stickModeOf(mapping, stick);
        const name = t(`gear.stick.${stick}`);

        return [
            <ChoiceRow key={stick} id={`gm-stick-${stick}`} label={name} value={mode} onChange={(chosen) => keep(withChoice(mapping, `stick-${stick}`, chosen, "pad"))}
                options={STICK_MODES.map((value) => [value, t(`gear.stickMode.${value}`)])} />,
            ...(mode === "keys" ? DIRECTIONS.map((direction) => (
                <SelectRow key={`${stick}-${direction}`} id={`gm-stick-${stick}-${direction}`} label={`${name} ${ARROWS[direction]}`} value={stickKeyOf(mapping, stick, direction)}
                    onChange={(code) => keep(withChoice(mapping, `stick-${stick}-${direction}`, code, stickKeyFallback(stick, direction)))} options={directionOptions} />
            )) : []),
        ];
    };

    useEffect(() => setMapping(padMappingOf(consoleId, reference, pad)), [consoleId, reference, pad]);

    return (
        <>
            <Section title={t("gear.padTitle")} help={t(family ? "gear.padPhysicalHelp" : "gear.padHelp")} sense="play">
                <Rows>
                    {!family && layoutRow}
                    {padButtonsOf(pad, family).map((button) => (
                        <SelectRow key={button.id} id={`gm-${button.id}`} label={button.dpad ? t("gear.padDpad", { arrow: button.label }) : button.label}
                            value={mapping[button.id] || button.fallback} onChange={(code) => keep(withChoice(mapping, button.id, code, button.fallback))} options={buttonOptions} />
                    ))}
                </Rows>
            </Section>
            <Section title={t("gear.sticksTitle")} help={t("gear.sticksHelp")} sense="play">
                <Rows>
                    {STICKS.flatMap(stickRows)}
                    <ChoiceRow id="gm-mouse-speed" label={t("gear.mouseSpeed.label")} help={t("gear.mouseSpeed.help")} value={mouseSpeedOf(mapping)}
                        onChange={(speed) => keep(withChoice(mapping, "mouse-speed", speed, "normal"))}
                        options={Object.keys(MOUSE_SPEEDS).map((value) => [value, t(`gear.mouseSpeed.${value}`)])} />
                </Rows>
            </Section>
            <DangerSection id="gm-reset" icon="bi-arrow-counterclockwise" label={t("gamepads.reset")} help={t("gear.padResetHelp")}
                question={t("gear.padResetConfirm")} disabled={!Object.keys(mapping).length} onConfirm={() => keep({})} />
        </>
    );
}

// LA LIGNE COMPTE D'UN JEU FÉDÉRÉ (chantier 100, idée 5 ; le porteur : « juste entre Provenance et Statut, on verra le nom
// de la personne et entre parenthèses, si possible, la date d'expiration du token. Si personne n'est connecté, alors on verra
// un message comme "connexion requise" et en sous-titre le lien vers /u/pair du serveur fédéré » ; « et aussi un autre
// lien qui ouvre le offcanvas pour se connecter ») : sous quel compte « Jouer » lancera, et jusqu'à quand sa connexion
// vaut. Sans compte : « Connexion requise », en rouge, et le lien qui s'appaire (le formulaire, en panneau). Le lien vers
// `/u/pair` est parti avec lui (chantier 106) : le code se tire du mode appairage du compte, chez le serveur, et le
// formulaire dit où. Une autre raison de ne pas y être (il ne répond pas…) laisse un tiret : la section de son compte,
// plus bas, la dit.
//
// AU CLIENT DE LA FÉDÉRATION (idée 8), dès qu'un compte y est connecté : le sélecteur des comptes connectés chez ce
// serveur, chacun avec son échéance ; « Connexion requise » et le lien dessous quand le compte choisi est refusé.
function accountFact(federation, server, t, language, onPair) {
    const { session, code } = federation;
    const required = (
        <a href="#pair" role="button" data-nav data-key="gt-pair" onClick={(event) => {
            event.preventDefault();
            onPair();
        }}>{t("game.accountPair")}</a>
    );

    if (CLIENT && server && clientAccounts(server.id).accounts.length) {
        return {
            choices: accountChoices(server, t, language, onPair),
            help: needsFederatedSignIn(code) ? <><span className="text-danger">{t("game.accountRequired")}</span>{" • "}{required}</> : null,
        };
    }
    if (session) {
        const until = session.connectionExpiresAt ? t("game.accountUntil", { date: day(session.connectionExpiresAt, language) }) : t("game.accountUntilSignOut");

        return { value: `${session.displayName || session.username} (${until})` };
    }
    if (server && (code === "noFederatedAccount" || code === "accountRefused")) {
        return { value: t("game.accountRequired"), tone: "danger", help: required };
    }

    return { value: null };
}

export function GearPanel({ console, game, rom, metadata, facts, playable, states, sram, streamexSave, disc, discsLocked, onDisc, onChanged, onClose }) {
    const { t, i18n } = useTranslation();
    const { capabilities, servers } = useData();
    const { user, isAdmin } = useAuth();
    const navigate = useNavigate();
    // Les ressources du serveur fédéré d'un jeu de console de bureau, lues à l'ouverture (serverInfo).
    const [peer, setPeer] = useState(null);
    const [presetForm, setPresetForm] = useState(undefined);
    // LE SERVEUR FÉDÉRÉ DU JEU, ET MA SESSION CHEZ LUI, lus une fois : la ligne Compte de la fiche et la section de son compte.
    const peerServer = rom?.peer ? (servers || []).map((entry) => ({ ...entry, name: entry.hostname || entry.link }))
        .find((entry) => String(entry.id) === String(rom.peer)) || null : null;
    const federation = useFederationSession(peerServer ? peerServer.id : null);
    // Les vignettes des sauvegardes du compte choisi, chez son serveur, au client de la fédération (savesHost).
    const thumbnailsHost = useMemo(() => savesHost(peerServer, federation.session),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [peerServer?.link, federation.session]);

    useEffect(() => {
        setPeer(null);

        if (!rom?.peer || console?.method !== "streamex") {
            return undefined;
        }
        let cancelled = false;
        fetchServer(rom.peer).then((answer) => !cancelled && answer.ok && setPeer(answer.data || null));

        return () => {
            cancelled = true;
        };
    }, [rom?.peer, console?.method]);
    const [, redraw] = useState(0);
    const favorites = useFavorites();
    const [marking, setMarking] = useState(false);
    // Le sous-panneau ouvert par une tuile : preset, stream.
    const [sub, setSub] = useState(null);
    const sources = sourcesOf(metadata);
    const cores = coreChoice(console, facts, game, rom);
    const bios = biosChoice(console, facts, game);
    const stream = streamOf(console.id);
    // Le statut du jeu, celui de la liste et de la fiche ; sans statut, il n'a pas été essayé.
    const status = statusOf(rom) || "untested";
    const statusNote = rom?.status?.note || "";
    // Pourquoi la partie ne partirait pas d'ici (les cas de la webapp que le launcher sait voir).
    let noLaunch = "";
    const refused = hostRefusal(console, rom, capabilities, isAdmin);
    const server = serverInfo(console, rom, capabilities, peer, t);

    if (!playable || !allows(user?.consoles, console)) {
        // Le compte ne lance pas cette console, ou l'hôte la refuse (un téléphone : hostRefusal).
        noLaunch = allows(user?.consoles, console) && refused ? refused : "consoleNotGranted";
    } else if (!rom.peer && console.disabled) {
        // Coupée pour tout le serveur (chantier 66, Réglages › Consoles).
        noLaunch = "consoleDisabled";
    } else if (!rom.peer && facts && cores.selected && !cores.installed(cores.selected)) {
        noLaunch = "coreMissing";
    } else if (!rom.peer && bios.missing) {
        noLaunch = "biosMissing";
    }
    // CE QUE L'ENGRENAGE SAIT DU JEU, dans la forme de toute fiche (GameFacts, bricks/). La provenance d'un jeu d'un serveur
    // fédéré : le NOM de ce serveur (le porteur, 2026-11-17 : « Pourquoi la provenance dans GamesSettings ne mets pas le nom
    // du serveur fédéré ? »), comme le dit l'annuaire ; « Un serveur fédéré » le temps qu'il se lise. Le statut, de la
    // couleur de son badge, et SOUS LE BADGE, LE TEXTE DU STATUT (chantier 68 ; le porteur, 2026-11-19 : « rajoute le texte
    // de la status en dessous du badge. Si pas de texte alors tu mets rien »).
    const gameFacts = {
        console: console.name,
        origin: originView(rom, servers, t),
        account: rom.peer ? accountFact(federation, peerServer, t, i18n.language, () => setSub("pair")) : null,
        engine: rom.engine ? t(`gear.engines.${rom.engine}`, { defaultValue: rom.engine }) : "",
        status, statusNote, sizeBytes: rom.sizeBytes,
    };
    const change = (update) => {
        setChoice(game.key, update);
        redraw((value) => value + 1);
        onChanged();
    };
    // AJOUTER À MES FAVORIS, OU EN RETIRER (le porteur, 2026-11-16 : « dans les fiches game info, remplace le bouton
    // download this rom par add to my favorite ») : le jeu par son premier disque — celui que la fiche montre, quel que
    // soit le disque choisi —, et le serveur d'un jeu fédéré. Le favori suit le compte (libs/favorites.js) ; le
    // téléchargement de la ROM est parti dans le Catalogue des Réglages, par le navigateur.
    const first = game.discs[0];
    const favorite = isFavorite(favorites, console.id, first.reference);
    const toggleFavorite = async () => {
        setMarking(true);
        const answer = await setFavorite({ consoleId: console.id, reference: first.reference, serverId: first.peer ?? null, title: first.title }, !favorite);
        setMarking(false);
        toast(answer.ok ? t(favorite ? "favorites.removed" : "favorites.added", { name: splitTitle(first.title).main }) : answer.detail || t("favorites.failed"), answer.ok ? "success" : "danger");
    };
    // Un sous-panneau se referme : la lumière revient sur sa ligne.
    const closeSub = () => {
        const key = `gt-${sub}`;
        setSub(null);
        setTimeout(() => focusElement(document.querySelector(`.npanel [data-key="${CSS.escape(key)}"]`), true), 0);
    };
    // S'APPAIRER A RÉUSSI : le panneau du code se referme de lui-même, la ligne Compte dit désormais sous quel nom on joue.
    // Une NOUVELLE session, pas celle qu'on avait en l'ouvrant : au client de la fédération, on s'y authentifie aussi avec
    // un compte de plus, un autre déjà connecté.
    const pairedFrom = useRef(null);
    useEffect(() => {
        if (sub !== "pair") {
            pairedFrom.current = federation.session?.token || null;
        } else if (federation.session && federation.session.token !== pairedFrom.current) {
            closeSub();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sub, federation.session]);
    // LE PRÉRÉGLAGE, CE QUE « JOUER » LANCERA : ses choix, ceux qui valent pour ce jeu — le disque d'un jeu de plusieurs
    // disques (grisé quand une autre partie tourne), l'émulateur, NOS BIOS pour une partie d'ici (chez un ami, ce sont
    // les siens).
    const pickDisc = game.discs.length > 1;
    const pickBios = !rom.peer && bios.names.length > 0;
    const discLabel = pickDisc ? t("library.discOf", { name: discName(game.discs[disc], disc), count: game.discs.length }) : "";
    // Sa ligne dit l'essentiel : l'émulateur, et le disque quand il y en a plusieurs.
    const presetSummary = [fact(t("gear.emulator"), cores.labelOf(cores.selected) || t("gear.noEmulator")), fact(t("facts.disc"), discLabel)];
    const presetFirst = pickDisc ? "g-disc" : cores.names.length ? "g-core" : pickBios ? "g-bios" : "p-close";
    // LE PRÉRÉGLAGE DU JEU, lu quand son panneau s'ouvre, pour le cœur choisi (presetChoicesOf) : un jeu d'ici d'une
    // console de bureau. undefined en lecture, null quand le kernel n'en a pas (un émulateur que GameFlex ne règle pas).
    const showsPreset = console.method === "streamex" && !rom.peer;
    const presetCore = cores.selected;
    const presetChosen = choiceOf(game.key).preset?.core === presetCore ? choiceOf(game.key).preset : { core: presetCore, values: {}, mods: {} };
    const choosePreset = (kind, key, value, initial) => {
        const next = { core: presetCore, values: { ...presetChosen.values }, mods: { ...presetChosen.mods } };

        if (value === initial) {
            delete next[kind][key];
        } else {
            next[kind][key] = value;
        }
        change({ preset: next });
    };
    const language = (i18n.language || "en").split("-")[0];
    // La disposition d'un jeu PC va avec son mappage (PadMappingSections), pas avec les réglages de la console ; un jeu
    // Steam n'en a pas (sa partie dessine la Xbox 360).
    const mapsPad = KEYBOARD_MOUSE_CONSOLES.has(console.id);
    const layoutParam = mapsPad ? presetForm?.params?.find((raw) => raw.id === "controller") : null;

    useEffect(() => {
        setPresetForm(undefined);

        if (sub !== "preset" || !showsPreset) {
            return undefined;
        }
        let cancelled = false;
        gamePreset(console.id, rom.reference, presetCore, romSource(rom)).then((answer) => !cancelled && setPresetForm(answer.ok ? answer.data : null));

        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [sub, showsPreset, console.id, rom.reference, rom.disk, presetCore]);


    // Un champ du préréglage : un interrupteur ou une liste, à la valeur choisie pour ce lancement, sinon à celle du jeu.
    // Un champ réservé à l'administrateur (`admin` : l'internet d'un jeu PC, #933) est grisé pour un membre, qui le voit.
    const presetRow = (raw) => {
        const param = paramInLanguage(raw, language);
        const id = `gp-${param.id}`;
        const value = param.id in presetChosen.values ? presetChosen.values[param.id] : param.value;
        const locked = Boolean(param.admin) && !isAdmin;
        const note = locked ? t("gear.gamePresetAdminOnly") : null;

        return param.type === "switch"
            ? <SwitchRow key={id} id={id} label={param.label} texts="enabled" help={param.description} note={note} checked={Boolean(value)}
                disabled={locked} onChange={(on) => choosePreset("values", param.id, on, param.value)} />
            : <SelectRow key={id} id={id} label={param.label} help={param.description} note={note} value={String(value ?? "")} disabled={locked}
                onChange={(chosen) => choosePreset("values", param.id, chosen, String(param.value ?? ""))}
                options={(param.options || []).map((option) => ({ value: String(option.value), label: option.label }))} />;
    };
    return (
        <>
            {/* LES PASTILLES SOUS LE TITRE (le porteur, 2026-11-14 : « met le pastille "expimental" en sous-titre dans le
                titre du offcanvas », puis « rajoutes le pastille status du jeu en sous titres. Le status en premier et
                ensuite l'expérimental ») : celles de la fiche — le statut du jeu, de la couleur de son badge, puis
                « Expérimental » pour une console encore expérimentale. */}
            <SidePanel label={splitTitle(rom.title).main} className="gear" firstKey="p-close" onClose={onClose}
                badges={(
                    <>
                        <span className={`badge rounded-pill text-bg-${STATUS_VARIANT[status] || "secondary"}`}>{t(`status.${status}`)}</span>
                        {console.experimental && <span className="badge rounded-pill text-bg-primary">{t("console.experimental")}</span>}
                    </>
                )}>
                <GameBanner consoleId={console.id} reference={game.discs[0].reference} source={romSource(game.discs[0])} title={splitTitle(game.discs[0].title).main} />
                {/* LES RÉGLAGES DU LANCEMENT, UNE SECTION ET SES LIENS (`#889` ; le porteur, 2026-12-08 : « ne plus avoir des
                    tuiles, au fait il faut qu'on refasse comme avant, les sections et liens ») : le préréglage, puis le flux. */}
                <Section title={t("gear.settings")} help={t("gear.settingsHelp")} sense="modify">
                    <Rows>
                        <NavRow id="gt-preset" icon="bi-sliders" label={t("gear.preset")} value={presetSummary} onOpen={() => setSub("preset")} />
                        <NavRow id="gt-stream" icon="bi-broadcast" label={t("gear.stream")} value={streamSummaryOf(stream, t)} onOpen={() => setSub("stream")} />
                    </Rows>
                </Section>

                <Section title={t("gear.saves")} help={t(console.method === "retrogaming" ? "gear.savesHelp" : "gear.streamexSavesHelp")} sense="modify">
                    {console.method === "retrogaming" ? (
                        states.length === 0 && !sram?.exists ? <EmptyState icon="bi-sd-card" text={t("gear.noSaves")} /> : (
                            <Rows>
                                {sram?.exists && <InfoRow icon="bi-sd-card" label={t("gear.sramLabel")} value={dateTime(sram.timestamp, i18n.language, "")} />}
                                {states.map((state) => (
                                    <InfoRow key={state.slot} lead={<StateThumbnail consoleId={console.id} reference={rom.reference} slot={state.slot} host={thumbnailsHost} />}
                                        label={slotName(state.slot, t)} value={dateTime(state.timestamp, i18n.language, "")} />
                                ))}
                            </Rows>
                        )
                    ) : streamexSave
                        ? <Rows><InfoRow icon="bi-sd-card" label={t("gear.streamexSaveLabel")} value={dateTime(streamexSave.updatedAt, i18n.language, "")} /></Rows>
                        : <EmptyState icon="bi-sd-card" text={t("gear.noSaves")} />}
                </Section>

                <Section title={t("details")} help={t("gameAdmin.sections.detailsHelp")} sense="info">
                    <GameFacts facts={gameFacts} metadata={metadata} sources={sources}>
                        {/* POURQUOI LE JEU NE PARTIRAIT PAS D'ICI, la première des informations — plus une alerte en tête du
                            panneau (le porteur, 2026-11-16 : « retirer les alerts » ; un renseignement est une ligne). */}
                        {noLaunch && <InfoRow icon="bi-slash-circle" label={t("gear.launch")} value={t(`noLaunch.${noLaunch}`)} />}
                    </GameFacts>
                </Section>
                {server && (
                    <Section title={t("gear.server.title")} help={server.help} sense="info">
                        <Rows>{server.rows.map(([key, icon, label, value]) => <InfoRow key={key} icon={icon} label={label} value={value} />)}</Rows>
                    </Section>
                )}
                {/* Le compte chez le serveur fédéré du jeu : un renseignement et son lien, avant « Plus » (l'ordre d'une page). */}
                {rom.peer && <PeerAccount server={peerServer} federation={federation} onSignIn={() => setSub("pair")} />}
                {/* Un geste orphelin, donc une ligne du groupe « Plus » (le porteur, 2026-11-13). */}
                <Section title={t("more")} help={t("gear.moreHelp")} sense="optional">
                    <Rows>
                        <NavRow id="g-favorite" icon={favorite ? "bi-star-fill" : "bi-star"} label={t(favorite ? "favorites.remove" : "favorites.add")}
                            help={t("favorites.help")} pending={marking || !favorites.loaded} opens="action" onOpen={toggleFavorite} />
                        {/* L'ALLER-RETOUR AVEC LES RÉGLAGES, pour un administrateur (chantier 68) : la page du jeu dans Réglages ›
                            Consoles › Jeux, depuis sa source (cette machine, son disque, son serveur). */}
                        {isAdmin && <NavRow id="g-admin" icon="bi-pencil" label={t("gameAdmin.editSheet")} help={t("gameAdmin.editSheetHelp")}
                            onOpen={() => navigate(gameSettingsPath(console.id, { disk: rom.disk || null, peer: rom.peer || null }, rom.reference))} />}
                    </Rows>
                </Section>
            </SidePanel>

            {sub === "preset" && (
                <SidePanel label={t("gear.preset")} firstKey={presetFirst} onClose={closeSub}>
                    <Section title={t("gear.launchTitle")} help={t("gear.launchHelp")} sense="play">
                        {!pickDisc && !cores.names.length && !pickBios ? <EmptyState icon="bi-cpu" text={t("gear.noEmulator")} /> : (
                            <Rows>
                                {pickDisc && (
                                    <SelectRow id="g-disc" label={t("gear.disc")} help={t("gear.discHelp")} value={String(disc)} disabled={discsLocked} onChange={(value) => onDisc(Number(value))}
                                        options={game.discs.map((entry, index) => ({ value: String(index), label: t("library.disc", { name: discName(entry, index) }) }))} />
                                )}
                                {/* L'ÉMULATEUR OU UN PORT, dans la même liste (coreChoice) ; un port qui n'accepte pas cette copie est grisé,
                                    comme un émulateur absent d'ici. */}
                                {cores.names.length > 0 && (
                                    <SelectRow id="g-core" label={t("gear.emulator")} help={t(cores.hasPorts ? "gear.emulatorPortsHelp" : "gear.emulatorHelp")} value={cores.selected}
                                        disabled={cores.locked} note={cores.locked ? t("gear.emulatorInstalled") : null} onChange={(value) => change({ core: value })}
                                        options={cores.names.map((name) => ({ value: name, label: cores.labelOf(name),
                                            attributes: { disabled: !cores.accepts(name) || (!rom.peer && !cores.installed(name)) } }))} />
                                )}
                                {/* Les BIOS absents restent listés, grisés, comme dans la webapp. */}
                                {pickBios && (
                                    <SelectRow id="g-bios" label={t("gear.bios")} help={t("gear.biosHelp")} value={bios.selected} onChange={(value) => change({ bios: value })}
                                        options={[{ value: "", label: bios.fallback ? t("gear.biosDefaultNamed", { name: bios.fallback }) : t("gear.biosDefault") },
                                            ...bios.names.map((name) => ({ value: name, label: name, attributes: { disabled: !bios.isPresent(name) } }))]} />
                                )}
                            </Rows>
                        )}
                    </Section>
                    {/* LES RÉGLAGES DU JEU, en deux sections (le porteur, 2026-12-04) : ce qui est commun à tous les jeux de
                        l'émulateur (« Console » : la résolution, la mémoire unifiée…), puis ce qui est propre au moteur de ce
                        jeu (la hauteur de rendu d'Unreal Engine), sous le nom de son moteur. */}
                    {showsPreset && (
                        <Section title={t("gear.gamePresetTitle")} sense="play"
                            help={presetForm?.error ? t("gear.gamePresetBroken", { error: presetForm.error }) : t(presetForm?.patched ? "gear.gamePresetPatchedHelp" : "gear.gamePresetHelp")}>
                            {presetForm === undefined ? <Loading /> : !presetForm?.params?.length ? <EmptyState icon="bi-sliders" text={t("gear.gamePresetNone")} /> : (
                                <Rows>{presetForm.params.filter((raw) => !raw.engine && raw !== layoutParam).map(presetRow)}</Rows>
                            )}
                        </Section>
                    )}
                    {showsPreset && presetForm?.params?.some((raw) => raw.engine) && (
                        <Section title={presetForm.engineName || t("gear.gameEngineTitleUnknown")} help={t("gear.gameEngineHelp", { engine: presetForm.engineName })} sense="play">
                            <Rows>{presetForm.params.filter((raw) => raw.engine).map(presetRow)}</Rows>
                        </Section>
                    )}
                    {/* LES MODIFICATIONS DU CORRECTIF DE CODE de la fiche, une case chacune, sous leur nom. */}
                    {showsPreset && presetForm?.mods?.length > 0 && (
                        <Section title={t("gear.gameModsTitle")} help={t("gear.gameModsHelp")} sense="play">
                            <Rows>
                                {presetForm.mods.map((mod, index) => (
                                    <SwitchRow key={mod.name} id={`gp-mod-${index}`} label={mod.translations?.[language] || mod.name} texts="enabled"
                                        checked={mod.name in presetChosen.mods ? presetChosen.mods[mod.name] : mod.enabled}
                                        onChange={(on) => choosePreset("mods", mod.name, on, mod.enabled)} />
                                ))}
                            </Rows>
                        </Section>
                    )}
                    {/* LA BASE DE CODES (chantier 102) : un jeu rétro d'ici ; un jeu d'un ami prend les codes de son serveur. */}
                    {console.method === "retrogaming" && !rom.peer && (
                        <CheatsSourceSection consoleId={console.id} reference={rom.reference} core={cores.selected} game={romSource(rom)}
                            onMessage={(text, failed) => toast(text, failed ? "danger" : "success")} />
                    )}
                    {mapsPad && (
                        <PadMappingSections consoleId={console.id} reference={rom.reference} layoutRow={layoutParam ? presetRow(layoutParam) : null}
                            layout={layoutParam ? String(presetChosen.values.controller ?? layoutParam.value) : "xbox"} />
                    )}
                </SidePanel>
            )}
            {sub === "stream" && (
                <StreamPanel choiceKey={console.id} serverId={rom?.peer ?? null} filters={console.method === "retrogaming"} onClose={closeSub} onChanged={() => {
                    redraw((value) => value + 1);
                    onChanged();
                }} />
            )}
            {/* « S'APPAIRER », DEPUIS LA LIGNE COMPTE (chantier 100, idée 5) : le formulaire qui existe, sur le code. */}
            {sub === "pair" && peerServer && (
                <SidePanel label={t("gear.peerAccount")} onClose={closeSub}>
                    <FederatedTokenForm server={peerServer} refused={federation.code === "accountRefused"} />
                </SidePanel>
            )}
        </>
    );
}

// « CONTINUER » : l'état à reprendre — d'abord « Démarrer le jeu » (la carte mémoire
// se charge d'elle-même), puis chaque état, comme la webapp les montre (son
// emplacement, sa date, sa vignette).
// `host` : chez qui se lisent les vignettes (savesHost).
export function ContinuePanel({ console, states, host = null, onChoose, onClose }) {
    const { t, i18n } = useTranslation();

    return (
        <SidePanel label={t("continue.title")} className="continue" firstKey="cs-start" onClose={onClose}>
            <Section title={t("continue.whereTitle")} help={t("continue.whereHelp")} sense="play">
            <Rows>
                <NavRow id="cs-start" label={t("continue.start")} help={t("continue.startHelp")} opens="action" onOpen={() => onChoose(null)}
                    lead={(
                        <span className="thumb ratio ratio-4x3 rounded overflow-hidden bg-body-secondary flex-shrink-0">
                            <span className="d-flex align-items-center justify-content-center"><i className="bi bi-play-fill"></i></span>
                        </span>
                    )} />
                {states.map((state) => (
                    <NavRow key={state.slot} id={`cs-${state.slot}`} label={slotName(state.slot, t)} help={fact(t("facts.date"), dateTime(state.timestamp, i18n.language, ""))} opens="action"
                        onOpen={() => onChoose(state.slot)}
                        lead={<StateThumbnail consoleId={console.id} reference={state.reference} slot={state.slot} host={host} />} />
                ))}
            </Rows>
            </Section>
        </SidePanel>
    );
}
