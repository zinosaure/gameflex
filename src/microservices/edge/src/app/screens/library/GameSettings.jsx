import React, { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { consoleDefaults, downloadGameCheats, fetchServer, gameCheats, gamePreset, listBios, listCores, listStreamexSaves, listUserStates, romSource } from "../../libs/api.js";
import { counted, dateTime, fact, formatLatency, formatRate, formatSize, originOf, serverNamed, serverOnly, statusOf, timeOf } from "../../libs/format.js";
import { cheatServerFile } from "../../libs/cheats.js";
import { skipsFrames, skipsFramesNote } from "../../libs/capabilities.js";
import { discName } from "../../libs/games.js";
import { useStateImage } from "../../libs/images.js";
import { sourcesOf } from "../../libs/metadata.js";
import { usePlayedStates } from "../../libs/played.js";
import { splitTitle } from "../../libs/visuals.js";
import { autoBitrateOf, probeNetworkAndSuggestPreset } from "../../engine/stream/shared/libs/network-probe.js";
import { federationSession, peerOrigin, useFederationSession } from "../../libs/federation.js";
import { FederatedRefusal, FederatedTokenForm } from "../access/FederatedAccount.jsx";
import { federatedAccountPath } from "../../account/GameflexFe.jsx";
import { allows, hostRefusal, useAuth, useData } from "../../libs/data.jsx";
import { currentPath } from "../../libs/server-route.js";
import { useButton } from "../../libs/ui.js";
import { toast } from "../../shell/Toasts.jsx";
import { Sheet } from "../../shell/Sheet.jsx";
import { FormButton } from "../../ui/Forms.jsx";
import { GearPage } from "./GearPage.jsx";
import { useGameVisual } from "./HeroArt.jsx";
import { gameSettingsPath } from "../../admin/consoles/Games.jsx";
import { GameDownloadSection } from "../../account/myfavorites/Sheet.jsx";
import { ActionButton } from "../../bricks/ActionButton.jsx";
import { ButtonSection, useFormReply } from "../../bricks/ButtonSection.jsx";
import { SaveCard } from "../../bricks/Cards.jsx";
import { EmptyState } from "../../bricks/EmptyState.jsx";
import { GameFacts } from "../../bricks/GameFacts.jsx";
import { InfoRow } from "../../bricks/InfoRow.jsx";
import { Loading } from "../../bricks/Loading.jsx";
import { MultiSelectRow } from "../../bricks/MultiSelectRow.jsx";
import NavRow from "../../bricks/NavRow.jsx";
import { pill } from "../../bricks/Pill.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { SelectRow } from "../../bricks/SelectRow.jsx";
import { Slides } from "../../bricks/Slides.jsx";
import { SwitchRow } from "../../bricks/SwitchRow.jsx";
import { Thumb } from "../../bricks/Thumb.jsx";
import { useAutoSave } from "../../bricks/use-auto-save.js";
import { useConfirm } from "../../bricks/use-confirm.jsx";
import { paramInLanguage } from "../../admin/consoles/params/Emulator.jsx";
import { DRAWN_PADS, drawnPadOf, keepDrawnPad, KEYBOARD_MOUSE_CONSOLES } from "../../engine/stream/streamex/pc-games.js";

// L'ENGRENAGE D'UN JEU : « Informations et réglages » — ce que la fiche verrouillée
// montrait, et les réglages de la fiche d'un jeu de la webapp (GameDetailPanel.jsx),
// recopiés et rien de plus : le disque, l'émulateur, le BIOS, les réglages du flux, les
// sauvegardes — et, dans « Plus », le jeu parmi mes favoris (le porteur, 2026-11-16 : il
// remplaçait le téléchargement de la ROM, parti au Catalogue des Réglages, revenu ici le
// 2026-12-21 : « Téléchargement », la section de la fiche d'un favori). Puis « Continuer » :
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
// débit « Auto » — et la taille de la console pour le rétro (chantier 108 ; le porteur, 2026-12-25 : « Oui c'est ça »).
// Les deux kernels ont le même (`consoles.DefaultResolutionOf`).
// 1440p ET 120 (le porteur, 2026-11-26 : « on devrait aussi proposer le flux 1440p et 120fps ») ; leurs débits avec eux.
// L'ÉCHELLE ENTIÈRE (chantier 108, `consoles.StreamScale`) : « Résolution de la console » (le rétro seul), puis 360p à
// 2160p (la 4K). Elle relit un choix gardé ; ce que l'engrenage montre, et ce qui part, ce sont les tailles que la
// console propose chez le serveur du jeu (`streamSizesOf`).
export const STREAM_SCALE = ["console", "360p", "540p", "720p", "1080p", "1440p", "2160p"];
const STREAM_OPTIONS = {
    resolution: STREAM_SCALE,
    frameRate: ["30", "60", "120"],
    bitrate: ["auto", "2000", "4000", "8000", "15000", "25000", "40000"],
};
// CE QUE PROPOSE UNE CONSOLE D'UN SERVEUR QUI NE DIT PAS SES TAILLES (d'avant le chantier 108) : l'échelle de la 0.24.1,
// celle qu'un serveur propose aussi tant que son administrateur n'y a pas touché (`consoles.DefaultStreamSizes`, sans la
// taille de la console).
const LEGACY_SIZES = ["540p", "720p", "1080p", "1440p"];
// LE REMOTE PLAY S'ARRÊTE À 1080p, 60 ET 15 Mbps : une PlayStation n'ouvre que ses modes, de 540p à 1080p pour nous
// (consoles.RemotePlayResolution, côté kernel) — ses choix s'arrêtent là aussi.
const REMOTE_PLAY_SIZES = ["540p", "720p", "1080p"];
const REMOTE_PLAY_LIMITS = { frameRate: "60", bitrate: "15000" };
// Les choix d'un champ : pour la résolution, les tailles proposées (`sizes`) ; ailleurs, l'échelle, bornée au Remote Play.
export const streamOptionsOf = (name, remotePlay, sizes = null) => {
    if (name === "resolution") {
        return remotePlay ? REMOTE_PLAY_SIZES : sizes?.length ? sizes : LEGACY_SIZES;
    }

    return remotePlay ? STREAM_OPTIONS[name].slice(0, STREAM_OPTIONS[name].indexOf(REMOTE_PLAY_LIMITS[name]) + 1) : STREAM_OPTIONS[name];
};
const STREAM_DEFAULTS = { resolution: "720p", frameRate: "60", bitrate: "auto" };
const streamLabel = (name, value) => (name === "frameRate" ? `${value} fps` : name === "bitrate" ? (value === "auto" ? "Auto" : `${Number(value) / 1000} Mbps`) : value);
// Le libellé d'une taille : « Résolution de la console », ou « 720p ».
export const resolutionLabel = (t, value) => (value === "console" ? t("gear.consoleResolution") : value);

// LES TAILLES QU'UNE CONSOLE PROPOSE CHEZ LE SERVEUR DU JEU (chantier 108) : celui d'ici (le registre, `streamSizes`),
// ou le serveur ami d'un jeu fédéré (`serverId`, ce que sa copie dit, `listing.streamSizes`) ; un serveur qui ne les dit
// pas propose l'échelle de la 0.24.1.
export const streamSizesOf = (console, serverId = null, servers = []) => {
    if (serverId !== null && serverId !== undefined && serverId !== "") {
        const server = (servers || []).find((entry) => String(entry.id) === String(serverId));

        return server?.listing?.streamSizes?.[console?.id] || LEGACY_SIZES;
    }

    return console?.streamSizes?.length ? console.streamSizes : LEGACY_SIZES;
};

// LA TAILLE QUI PART, PARMI CELLES PROPOSÉES — le calcul du kernel (`consoles.OfferedResolution`) : celle choisie si
// elle y est ; rien de choisi, le défaut de la console (la sienne au rétro, 720p ailleurs) ; sinon la plus grande
// proposée en dessous, ou la plus petite. La taille de la console qui n'est pas proposée compte pour 720p.
const heightOf = (size) => parseInt(size, 10) || 0;
export const offeredOf = (sizes, chosen, retro) => {
    const offered = sizes?.length ? sizes : LEGACY_SIZES;
    let wanted = STREAM_SCALE.includes(chosen) && (chosen !== "console" || retro) ? chosen : retro ? "console" : STREAM_DEFAULTS.resolution;

    if (offered.includes(wanted)) {
        return wanted;
    }
    if (wanted === "console") {
        wanted = STREAM_DEFAULTS.resolution;

        if (offered.includes(wanted)) {
            return wanted;
        }
    }
    const below = offered.filter((size) => heightOf(size) > 0 && heightOf(size) < heightOf(wanted));

    return below.length ? below[below.length - 1] : offered[0];
};

// Le flux d'une console dans ce navigateur : son choix, et le défaut pour ce qu'il n'a pas touché — ce que sa tuile
// résume et ce que son lancement envoie. La résolution est l'une de celles que la console propose chez le serveur du jeu
// (`sizes`, offeredOf) ; le choix gardé, lui, reste le sien (le porteur, 2026-12-25) : la page d'un autre serveur, qui
// propose plus, le retrouve. `retro` : une console rétro, dont le défaut est sa propre taille.
export const streamOf = (key, sizes = LEGACY_SIZES, retro = false) => {
    const chosen = streamChoiceOf(key) || {};
    const stream = Object.fromEntries(Object.entries(STREAM_DEFAULTS).map(([name, fallback]) => [name, STREAM_OPTIONS[name].includes(chosen[name]) ? chosen[name] : fallback]));

    return { ...stream, resolution: offeredOf(sizes, chosen.resolution, retro) };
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
        <SelectRow id={id} label={t("gear.filter")} help={t("gear.filterHelp")} value={value} onChange={onChange}
            options={PICTURE_FILTERS.map((filter) => ({ value: filter, label: t(`gear.filters.${filter}`) }))} />
    );
}

// LA LIGNE QUI OUVRE LES RÉGLAGES DU FLUX, la même pour un jeu et pour une console Remote Play : ce flux pour valeur (« 720p · 60 fps · Auto »), en orange
// quand cet appareil ne le suit pas (`#1085`).
export function StreamRow({ stream, onOpen }) {
    const { t } = useTranslation();
    const value = [fact(t("gear.resolution"), resolutionLabel(t, stream.resolution)), fact(t("facts.fps"), counted(t, "fps", stream.frameRate)),
        fact(t("gear.bitrate"), streamLabel("bitrate", stream.bitrate))];

    return <NavRow id="gt-stream" label={t("gear.stream")} value={value} state={skipsFrames(stream.resolution) ? "warning" : undefined} onOpen={onOpen} />;
}

// UNE TAILLE À CHOISIR (`size`, « 1080p »), ici et dans le menu d'une partie : en orange, avec sa raison, quand cet appareil ne la suit pas (`#1085`).
export const sizeOption = (value, label, size, t) => ({ value, label: skipsFrames(size) ? pill(label, "warning") : label, help: skipsFramesNote(size, t) });

// LES CHAMPS DU FLUX : des lignes de `Rows`, que StreamSettings complète de son bouton. La résolution n'offre que les tailles
// proposées (`sizes`).
function StreamFields({ values, onChange, remotePlay, sizes }) {
    const { t } = useTranslation();

    return ["resolution", "frameRate", "bitrate"].map((name) => {
        const sized = name === "resolution";

        return <SelectRow key={name} id={name} label={t(`gear.${name}`)} help={t(`gear.${name}Help`)} value={values[name]} onChange={(value) => onChange(name, value)}
            note={sized ? skipsFramesNote(values.resolution, t) : null}
            options={streamOptionsOf(name, remotePlay, sizes).map((value) => (sized ? sizeOption(value, resolutionLabel(t, value), value, t) : { value, label: streamLabel(name, value) }))} />;
    });
}

// L'ÉTAT DE « DÉTECTER LE RÉSEAU », ici et dans le menu de la partie (screens/play/menu/Stream.jsx) : rien de mesuré, la
// mesure en cours, la dernière mesure et son heure, ou pourquoi elle n'a rien donné.
export const probeState = (t, probing, measured) => {
    if (probing) {
        return t("submit.probe.measuring");
    }

    return measured ? measured.failed || t("submit.probe.measured", measured) : t("submit.probe.idle");
};

// LES RÉGLAGES DU FLUX, LES MÊMES PARTOUT : dans l'engrenage d'un jeu (`choiceKey`, sa console) et dans celui d'une console
// Remote Play (son appareil, d'ici ou d'un serveur fédéré ; Platforms.jsx). Chaque choix est retenu
// au changement dans ce navigateur (le porteur, 2026-11-14 : « c'était automatiquement sauvegarde au changement »), après son décompte (`#1093`) ; puis
// l'auto-détection (StreamSettings.jsx de la webapp) : la latence et le débit vers le serveur du jeu
// (engine/stream/shared/libs/network-probe.js), qui proposent une définition et une cadence. Ce qui n'est pas choisi
// montre le défaut, le même pour toutes les consoles (`streamOf`) ; `onChanged` : la ligne qui le résume se redessine.
// LE TEST DE VITESSE EST CETTE DÉTECTION (#843 ; le porteur, 2026-12-08 : « Détecter le réseau » montre ses chiffres, en
// plus de régler les champs) : la latence, le débit, et le débit qu'un flux « Auto » en prendrait au lancement. Il
// mesure vers le serveur qui servira la partie, comme le lancement : `serverId`, le serveur fédéré du jeu ou de la
// console, sinon le nôtre.
// `filters` : une console rétro, qui a aussi le filtre de l'image (#929), et sa propre taille pour défaut. `sizes` : les
// tailles que la console propose chez le serveur du jeu (streamSizesOf) ; le Remote Play a les siennes.
export function StreamSettings({ choiceKey, onChanged, remotePlay = false, serverId = null, filters = false, sizes = null }) {
    const { t, i18n } = useTranslation();
    const { servers } = useData();
    const [, redraw] = useState(0);
    const [probing, setProbing] = useState(false);
    // La dernière mesure, l'état du geste (`#844` ; le porteur, 2026-12-08 : « Rien n'a encore été mesuré », puis
    // « Mesuré à 14:32 : 54 ms, 14.14 Mbps ») ; `failed` : pourquoi elle n'a rien donné.
    const [measured, setMeasured] = useState(null);
    const offered = streamOptionsOf("resolution", remotePlay, sizes);
    const kept = { ...streamOf(choiceKey, offered, filters), ...(filters ? { filter: pictureFilterOf(choiceKey) } : {}) };
    const keep = (change) => {
        saveStreamChoice(choiceKey, { ...streamChoiceOf(choiceKey), ...change });
        redraw((value) => value + 1);
        onChanged();
    };
    // Ne se garde que ce qu'on a choisi : le reste suit le défaut, qui peut changer d'une version à l'autre.
    const auto = useAutoSave({
        saved: kept,
        onSave: (values) => {
            keep(Object.fromEntries(Object.entries(values).filter(([name, value]) => value !== kept[name])));

            return { ok: true };
        },
    });
    const stream = auto.values;
    // La réussite et l'échec de la mesure se disent sous son bouton (`#917`), jusqu'au prochain choix.
    const reply = useFormReply(stream);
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
                // La taille proposée par la mesure, ramenée à celles de la console (offeredOf).
                const resolution = offeredOf(offered, suggestion.resolution, false);
                setMeasured({ at: timeOf(new Date().toISOString(), i18n.language), latency: formatLatency(latencyMs), throughput: formatRate(throughputKbps) });
                keep({ resolution, frameRate: suggestion.frameRate });
                // Ce que la mesure a trouvé et réglé, une chose par puce (le porteur, 2026-12-09 : « en bullet points »).
                reply.success(t("gear.probeDone"), [
                    t("gear.probeLatency", { latency: formatLatency(latencyMs) }),
                    t("gear.probeThroughput", { throughput: formatRate(throughputKbps) }),
                    t("gear.probeSet", { resolution, frameRate: suggestion.frameRate }),
                    ...(stream.bitrate === "auto" ? [t("gear.probeAuto", { bitrate: formatRate(autoBitrateOf(throughputKbps, resolution)) })] : []),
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
        <>
            <Section title={t("gear.stream")} help={t("gear.streamHelp")} sense="modify">
                <Rows auto>
                    <StreamFields values={stream} remotePlay={remotePlay} sizes={offered} onChange={(name, value) => auto.set({ [name]: value })} />
                    {filters && <PictureFilterRow id="filter" value={stream.filter} onChange={(filter) => auto.set({ filter })} />}
                </Rows>
            </Section>
            {/* L'auto-détection règle les champs du groupe d'avant : son bouton suit, dans sa propre section. Un geste, rien à
                comparer : `isReplaced` tel quel. */}
            <ButtonSection state={probeState(t, probing, measured)} reply={reply.view}>
                <FormButton id="gear-probe" type="button" kind="other" isReplaced pending={probing} label={t("gear.autoDetect")} onClick={autoDetect} />
            </ButtonSection>
        </>
    );
}

// LA DISPOSITION DE LA MANETTE D'UN JEU PC OU STEAM : celle que ce navigateur dessine pour lui, au changement, après son décompte (`#1093`).
function DrawnPad({ consoleId, reference }) {
    const { t } = useTranslation();
    const [, redraw] = useState(0);
    const auto = useAutoSave({
        saved: { pad: drawnPadOf(consoleId, reference) },
        onSave: ({ pad }) => {
            keepDrawnPad(consoleId, reference, pad);
            redraw((value) => value + 1);

            return { ok: true };
        },
    });

    return (
        <Rows auto>
            <SelectRow id="g-pad" label={t("gear.padLayout")} value={auto.values.pad} options={Object.entries(DRAWN_PADS).map(([value, label]) => ({ value, label }))}
                onChange={(pad) => auto.set({ pad })} />
        </Rows>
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
    // LES SERVEURS JUMELÉS (GameFlex EX, chantier 107) : leurs codes se téléchargent par l'échange, à l'administrateur.
    const { exchanges } = useData();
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
    const sourceRow = ({ id, name, serverId, downloaded, count, help, countKey }) => (
        <NavRow key={id} id={id} label={t(downloaded ? "gear.cheats.redownload" : "gear.cheats.download", { name })}
            help={downloaded ? [fact(t("play.cheats.title"), t(countKey, { count })), fact(t("gear.cheats.redownload", { name }), t("gear.cheats.redownloadHelp"))] : help}
            opens={downloaded ? "confirm" : "action"} icon={downloaded ? null : "bi-download"} pending={pending === (serverId ?? "libretro")}
            disabled={pending !== null && pending !== (serverId ?? "libretro")}
            onOpen={downloaded
                ? () => confirm({ title: t("gear.cheats.redownloadTitle", { name }), message: t("gear.cheats.redownloadConfirm", { name }),
                    confirmLabel: t("gear.cheats.redownload", { name }), onConfirm: () => download(serverId) })
                : () => download(serverId)} />
    );
    const peers = host ? [] : (exchanges || []).filter((server) => !server.relayedBy);
    // LIBRETRO SEUL, ET RIEN D'ICI ENCORE : le geste qu'a sa section est un bouton (ActionButton).
    const alone = state && !peers.length && !state.downloaded;

    return (
        <Section title={t("gear.cheats.sourceTitle")} help={t(peers.length > 0 ? "gear.cheats.sourceHelpServers" : "gear.cheats.sourceHelp")} sense="modify">
            {state === undefined ? <Loading /> : alone ? (
                <ActionButton id="cs-download" label={t("gear.cheats.download", { name: t("gear.cheats.libretro") })} note={t("gear.cheats.downloadHelp")} pending={pending !== null}
                    onClick={() => download(null)} />
            ) : (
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

// LES SAUVEGARDES DU COMPTE : les états de tout le rétro (`states`), et ce que les jeux ont sauvegardé eux-mêmes, consoles
// récentes et rétro (`own`, `#1012` ; libs/saves.js y trouve celle d'un jeu) — deux lectures pour la bibliothèque. `null` tant qu'on ne sait pas.
// `host` — au client de la fédération, celles du compte choisi chez le serveur du jeu (`{origin, token}`, sa session ;
// savesHost) : vues, jamais gérées d'ici (chantier 100, idée 8).
export function useUserSaves(host = null) {
    const [saves, setSaves] = useState(null);

    useEffect(() => {
        let cancelled = false;
        Promise.all([listUserStates("", host), listStreamexSaves("", host)]).then(([states, own]) => {
            if (!cancelled) {
                setSaves({ states: states.ok ? states.data || [] : [], own: own.ok ? own.data : null });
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

// Les cœurs qui peuvent tourner ici, et le choisi : celui de la fiche (pour ce lancement, rien n'est enregistré), sinon
// l'émulateur par défaut de la console (le porteur, 2026-11-13 : « dans la fiche de jeu avant de lancer le jeu on peut
// toujours choisir quel émulateur on veut »), sinon le premier installé, sinon le premier.
//
// LES CŒURS DE « PC (Ports) » SONT SES PORTAGES (`#1102`), et chacun ne joue que certains jeux (`rom.ports` ; un ami ne le dit pas) :
// `plays`, les autres sont grisés.
export const coreChoice = (console, facts, game, rom) => {
    const names = console.cores || [];
    const plays = (name) => !rom?.ports || rom.ports.includes(name);
    const installed = (name) => !facts?.cores?.length || facts.cores.some((core) => core.installed && core.name === name);
    // UN JEU PC INSTALLÉ GARDE L'ÉMULATEUR DE SON INSTALLATION (le porteur, 2026-12-09, « Verrouillé ») : son correctif
    // le désigne (`rom.installedWith`), et le kernel le prend de toute façon. Il en change en se réinstallant.
    const locked = names.includes(rom?.installedWith) ? rom.installedWith : "";
    const chosen = choiceOf(game.key).core;
    const fallback = facts?.defaults?.core;
    const own = names.filter(plays);
    const selected = locked || (own.includes(chosen) ? chosen : own.includes(fallback) && installed(fallback) ? fallback : own.find(installed) || own[0] || "");

    return { names, plays, installed, selected, locked: locked !== "" };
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
        // Un des siens suffit (des révisions du même BIOS) ; ou n'importe lequel, quand leurs noms varient (`biosAny`, la PS2).
        missing: facts !== null && ((required.length > 0 && !required.some((name) => present.has(name.toLowerCase()))) || (Boolean(console.biosAny) && !present.size)),
        selected: choiceOf(game.key).bios || "",
        // « Par défaut » : le BIOS par défaut de la console, quand l'administrateur en a choisi un (chantier 53).
        fallback: facts?.defaults?.bios || "",
    };
};

// LE NOM D'UN EMPLACEMENT DE SAUVEGARDE, le même partout (cette fiche, le menu de la partie, Mes sauvegardes) :
// le premier est celui qu'écrit « sauvegarder en partant ».
export const slotName = (slot, t) => (slot === 0 ? t("gear.quitSlot") : t("gear.slot", { slot }));

// LA VIGNETTE D'UN ÉTAT EN TÊTE D'UNE LIGNE (useStateImage, libs/images.js ; une carte, elle, a la sienne : SaveCard).
export function StateThumbnail(at) {
    return <Thumb url={useStateImage(at)} fit="cover" />;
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
// Au client de la fédération de même : chaque entrée est un compte (chantier 107).
function PeerAccount({ server, federation }) {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { session, code, loading } = federation;

    if (!server) {
        return null;
    }
    if (session) {
        return <Section title={t("federation.playingAtTitle", { server: server.name })}
            help={t("federation.playingAtHelp", { name: session.displayName || session.username, server: serverOnly(server) })} />;
    }
    if (loading) {
        return <Section title={t("gear.peerAccount")} help={t("myFed.accountHelp")} sense="info"><Loading /></Section>;
    }
    if (code === "noFederatedAccount" || code === "accountRefused") {
        return (
            <Section title={t("gear.peerAccount")} help={t(`federation.errors.${code}`, { server: server.name })} sense="info">
                <Rows>
                    <NavRow id="g-peer-account" label={t("gear.peerAccountManage")} help={t("gear.peerAccountManageHelp")}
                        onOpen={() => navigate(federatedAccountPath(server.id))} />
                </Rows>
            </Section>
        );
    }

    return <FederatedRefusal server={server} code={code} />;
}

// L'ENGRENAGE EST UNE SUITE DE PAGES (chantier 114 ; un panneau latéral et ses sous-panneaux avant), dont LA BANDE PORTE L'IMAGE
// DU JEU (« en premier on va rajouter le background », le porteur, 2026-11-14 ; GearPage.jsx), chacune dans l'adresse
// (`?panel=`, libs/panel.js) :
//   - `gear`, informations et réglages : ce qui change ce que « Jouer » lancera, deux lignes — « Préréglage », l'émulateur et le
//     disque choisi quand il y en a plusieurs, et « Flux » —, puis les sauvegardes, puis les informations, qu'on consulte ;
//   - `preset`, UN formulaire (« regrouper "Disc", "Emulator" et "BIOS" dans un seul formulaire »), ceux qui valent pour la
//     console, puis les réglages du jeu ; chacun s'applique à mesure (rien ne s'enregistre : un choix de lancement) ;
//   - `stream`, le flux de cette console dans ce navigateur (StreamSettings) ;
//   - `pair`, mon compte chez le serveur d'un jeu fédéré, quand il n'y en a pas encore.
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
        ["machine", t("gear.server.machine"), phone ? t("gear.server.thisPhone") : here ? t("gear.server.thisServer") : peer?.hostname || t("gear.server.thatServer")],
        ["gpu", t("gear.server.gpu"), resources.gpu || t("gear.server.noGpu")],
        // LA MÉMOIRE VIDÉO, sa ligne à elle (le porteur, 2026-11-14 : « Dans serveur, si tu peux mettre le VRAM aussi »).
        resources.gpu && resources.vramBytes > 0 && ["vram", t("gear.server.vram"), formatSize(resources.vramBytes)],
        // LE PROCESSEUR PAR SON NOM, puis ses cœurs (le porteur, 2026-11-14 : « tu peux aussi rajouter le nom du processus ? »).
        (resources.cpu || resources.cpuThreads > 0) && ["cpu", t("gear.server.cpu"),
            [resources.cpu, resources.cpuThreads > 0 ? t("gear.server.threads", { count: resources.cpuThreads }) : ""]],
        resources.memoryBytes > 0 && ["memory", t("gear.server.memory"), formatSize(resources.memoryBytes)],
    ].filter(Boolean);

    return { help: t(resources.gpu ? "gear.server.rendersOnGpu" : phone ? "gear.server.phoneNoGpu" : "gear.server.noGpuHelp"), rows };
}

// LA LIGNE COMPTE D'UN JEU FÉDÉRÉ (chantier 100, idée 5 ; le porteur : « juste entre Provenance et Statut, on verra le nom
// de la personne et entre parenthèses, si possible, la date d'expiration du token. Si personne n'est connecté, alors on verra
// un message comme "connexion requise" et en sous-titre le lien vers /u/pair du serveur fédéré » ; « et aussi un autre
// lien qui ouvre le offcanvas pour se connecter ») : sous quel compte « Jouer » lancera, et — la connexion n'ayant plus
// d'échéance (chantier 107) — si elle exige mon code PIN de fédération. Sans compte : « Connexion requise », en rouge, et
// le lien qui s'appaire (le formulaire, en panneau). Le lien vers `/u/pair` est parti avec lui (chantier 106) : le code
// se tire du « Fédérer mon compte » du compte, chez le serveur, et le formulaire dit où. Une autre raison de ne pas y
// être (il ne répond pas…) laisse un tiret : la section de son compte, plus bas, la dit. Au client de la fédération de
// même : une entrée par compte.
function accountFact(federation, server, t, onPair) {
    const { session, code } = federation;
    const required = (
        <a href="#pair" role="button" data-nav data-key="gt-pair" onClick={(event) => {
            event.preventDefault();
            onPair();
        }}>{t("game.accountPair")}</a>
    );

    if (session) {
        return { value: `${session.displayName || session.username} (${t(session.pinRequired ? "myFed.pinOn" : "myFed.pinOff")})` };
    }
    if (server && (code === "noFederatedAccount" || code === "accountRefused")) {
        return { value: t("game.accountRequired"), tone: "danger", help: required };
    }

    return { value: null };
}

export const GEAR_PANELS = ["gear", "preset", "stream", "pair"];

// `panel`, `nav` : la page ouverte et de quoi en changer (usePanel). `own` : ce qu'il a sauvegardé lui-même (libs/saves.js). `onState(slot)` :
// reprendre la partie à cette sauvegarde ; absent quand le jeu ne peut pas partir.
export function GearPages({ tab, panel, nav, console, game, rom, metadata, facts, playable, states, own, disc, discsLocked, onDisc, onChanged, onState = null }) {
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
    // Les sauvegardes du compte choisi, chez son serveur, au client de la fédération (savesHost) : leurs vignettes, leur temps de jeu.
    const thumbnailsHost = useMemo(() => savesHost(peerServer, federation.session),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [peerServer?.link, federation.session]);

    const played = usePlayedStates(console?.id, states[0]?.reference, states, thumbnailsHost);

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
    // La ligne qui a ouvert une page : elle reprend la lumière au retour.
    const light = useRef(null);
    const open = (name, key = `gt-${name}`) => {
        light.current = key;
        nav.open(name);
    };
    const sources = sourcesOf(metadata);
    const cores = coreChoice(console, facts, game, rom);
    const bios = biosChoice(console, facts, game);
    // Les tailles du flux que la console propose chez le serveur du jeu (chantier 108).
    const sizes = streamSizesOf(console, rom?.peer ?? null, servers);
    const stream = streamOf(console.id, sizes, console.method === "retrogaming");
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
        origin: originOf(rom, servers, t),
        account: rom.peer ? accountFact(federation, peerServer, t, () => open("pair")) : null,
        engine: rom.engine ? t(`gear.engines.${rom.engine}`, { defaultValue: rom.engine }) : "",
        status, statusNote, sizeBytes: rom.sizeBytes,
    };
    const change = (update) => {
        setChoice(game.key, update);
        redraw((value) => value + 1);
        onChanged();
    };
    // S'APPAIRER A RÉUSSI : la page du code se referme d'elle-même, la ligne Compte dit désormais sous quel nom on joue.
    // Une NOUVELLE session, pas celle qu'on avait en l'ouvrant : au client de la fédération, on s'y authentifie aussi avec
    // un compte de plus, un autre déjà connecté.
    const pairedFrom = useRef(null);
    useEffect(() => {
        if (panel !== "pair") {
            pairedFrom.current = federation.session?.token || null;
        } else if (federation.session && federation.session.token !== pairedFrom.current) {
            nav.close();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [panel, federation.session]);
    // LE PRÉRÉGLAGE, CE QUE « JOUER » LANCERA : ses choix, ceux qui valent pour ce jeu — le disque d'un jeu de plusieurs
    // disques (grisé quand une autre partie tourne), l'émulateur, NOS BIOS pour une partie d'ici (chez un ami, ce sont
    // les siens). Une console récente prend tous les siens (le firmware, les clés) : elle n'en choisit pas un.
    const pickDisc = game.discs.length > 1;
    const pickBios = !rom.peer && console.method === "retrogaming" && bios.names.length > 0;
    const discLabel = pickDisc ? t("library.discOf", { name: discName(game.discs[disc], disc), count: game.discs.length }) : "";
    // Sa ligne dit l'essentiel : l'émulateur, et le disque quand il y en a plusieurs.
    const presetSummary = [fact(t(console.gamesOf ? "gear.port" : "gear.emulator"), cores.selected || t("gear.noEmulator")), fact(t("facts.disc"), discLabel)];
    // LE PRÉRÉGLAGE DU JEU, lu quand sa page s'ouvre, pour le cœur choisi (presetChoicesOf) : un jeu d'ici d'une
    // console de bureau. undefined en lecture, null quand le kernel n'en a pas (un émulateur que GameFlex ne règle pas).
    const showsPreset = console.method === "streamex" && !rom.peer;
    const presetCore = cores.selected;
    const presetChosen = choiceOf(game.key).preset?.core === presetCore ? choiceOf(game.key).preset : { core: presetCore, values: {}, mods: {} };
    const choosePreset = (key, value, initial) => {
        const { [key]: _dropped, ...values } = presetChosen.values;

        change({ preset: { ...presetChosen, values: value === initial ? values : { ...values, [key]: value } } });
    };
    // Les modifications de son correctif : seules celles qui diffèrent de la fiche se gardent.
    const modOn = (mod) => (mod.name in presetChosen.mods ? presetChosen.mods[mod.name] : mod.enabled);
    const chooseMods = (names) => change({ preset: { ...presetChosen,
        mods: Object.fromEntries(presetForm.mods.map((mod) => [mod, names.includes(mod.name)]).filter(([mod, on]) => on !== mod.enabled).map(([mod, on]) => [mod.name, on])) } });
    const language = (i18n.language || "en").split("-")[0];

    useEffect(() => {
        setPresetForm(undefined);

        if (panel !== "preset" || !showsPreset) {
            return undefined;
        }
        let cancelled = false;
        gamePreset(console.id, rom.reference, presetCore, romSource(rom)).then((answer) => !cancelled && setPresetForm(answer.ok ? answer.data : null));

        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [panel, showsPreset, console.id, rom.reference, rom.disk, presetCore]);

    // Un champ du préréglage : un interrupteur ou une liste, à la valeur choisie pour ce lancement, sinon à celle du jeu.
    // Un champ réservé à l'administrateur (`admin` : l'internet d'un jeu PC, #933) est grisé pour un membre, qui le voit.
    const presetRow = (raw) => {
        const param = paramInLanguage(raw, language);
        const id = `gp-${param.id}`;
        const value = param.id in presetChosen.values ? presetChosen.values[param.id] : param.value;
        const locked = Boolean(param.admin) && !isAdmin;
        const note = locked ? t("gear.gamePresetAdminOnly") : null;

        return param.type === "switch"
            ? <SwitchRow key={id} id={id} label={param.label} help={param.description} note={note} checked={Boolean(value)}
                disabled={locked} onChange={(on) => choosePreset(param.id, on, param.value)} />
            : <SelectRow key={id} id={id} label={param.label} help={param.description} note={note} value={String(value ?? "")} disabled={locked}
                onChange={(chosen) => choosePreset(param.id, chosen, String(param.value ?? ""))}
                options={(param.options || []).map((option) => ({ value: String(option.value), label: option.label }))} />;
    };
    const title = splitTitle(rom.title).main;
    const first = game.discs[0];
    const { visual } = useGameVisual(console.id, first.reference, romSource(first), splitTitle(first.title).main, 1280);
    const pages = [["gear", "gear.title"], ["preset", "gear.preset"], ["stream", "gear.stream"],
        ...(panel === "pair" ? [["pair", "gear.peerAccount"]] : [])].map(([id, key]) => ({ id, label: t(key) }));

    return (
        // SES FAITS SOUS SON TITRE : sa console, son statut, et « Expérimental » pour une console qui l'est encore (le porteur,
        // 2026-11-14 : « Le status en premier et ensuite l'expérimental »).
        <GearPage key={panel} tab={tab} pages={pages} page={panel} onPage={nav.swap} onBack={nav.close} light={panel === "gear" ? light.current : null}
            band={{ image: visual, name: title, facts: [console.name, t(`status.${status}`), console.experimental && t("console.experimental")] }}>
            {panel === "gear" && (
                <>
                    {/* LES RÉGLAGES DU LANCEMENT, UNE SECTION ET SES LIENS (`#889` ; le porteur, 2026-12-08 : « ne plus avoir des
                        tuiles, au fait il faut qu'on refasse comme avant, les sections et liens ») : le préréglage, puis le flux. */}
                    <Section title={t("gear.settings")} help={t("gear.settingsHelp")} sense="modify">
                        <Rows>
                            <NavRow id="gt-preset" label={t("gear.preset")} value={presetSummary} onOpen={() => open("preset")} />
                            <StreamRow stream={stream} onOpen={() => open("stream")} />
                        </Rows>
                    </Section>

                    {/* LES SAUVEGARDES D'ÉTAT, DES CARTES (SaveCard) : en toucher une reprend la partie là. */}
                    <Section title={t("gear.saves")} help={t(console.method === "retrogaming" ? "gear.savesHelp" : "gear.streamexSavesHelp")} sense="modify">
                        {console.method === "retrogaming" ? (
                            states.length === 0 && !own?.save ? <EmptyState icon="bi-sd-card" text={t("gear.noSaves")} /> : (
                                <>
                                    {states.length > 0 && (
                                        <Slides kind="save">
                                            {played.map((state) => (
                                                <SaveCard key={state.slot} id={`g-state-${state.slot}`} slot={state.slot} state={state} disabled={!onState} onOpen={() => onState(state.slot)}
                                                    at={{ consoleId: console.id, reference: state.reference, slot: state.slot, host: thumbnailsHost, version: state.timestamp }} />
                                            ))}
                                        </Slides>
                                    )}
                                    {own?.save && <Rows><InfoRow label={t("gear.cardLabel")} value={dateTime(own.save.updatedAt, i18n.language, "")} /></Rows>}
                                </>
                            )
                        ) : own?.save ? <Rows><InfoRow label={t("gear.streamexSaveLabel")} value={dateTime(own.save.updatedAt, i18n.language, "")} /></Rows>
                            : own?.disk ? <Rows><InfoRow label={t("saves.xboxDisk")} value={dateTime(own.disk.updatedAt, i18n.language, "")} help={t("catalog.saves.xbox")} /></Rows>
                                : <EmptyState icon="bi-sd-card" text={own?.unread ? t("catalog.saves.unread") : t("gear.noSaves")} />}
                    </Section>

                    <Section title={t("details")} help={t("gameAdmin.sections.detailsHelp")} sense="info">
                        <GameFacts facts={gameFacts} metadata={metadata} sources={sources}>
                            {/* POURQUOI LE JEU NE PARTIRAIT PAS D'ICI, la première des informations — plus une alerte en tête (le
                                porteur, 2026-11-16 : « retirer les alerts » ; un renseignement est une ligne). */}
                            {noLaunch && <InfoRow label={t("gear.launch")} value={t(`noLaunch.${noLaunch}`)} />}
                        </GameFacts>
                    </Section>
                    {server && (
                        <Section title={t("gear.server.title")} help={server.help} sense="info">
                            <Rows>{server.rows.map(([key, label, value]) => <InfoRow key={key} label={label} value={value} />)}</Rows>
                        </Section>
                    )}
                    {/* Le compte chez le serveur fédéré du jeu : un renseignement et son lien, avant « Plus » (l'ordre d'une page). */}
                    {rom.peer && <PeerAccount server={peerServer} federation={federation} />}
                    {/* TÉLÉCHARGER LE JEU, PAR LE NAVIGATEUR (chantier 107 ; le porteur, 2026-12-21 : « on va le rajouter dans la
                        fiche du jeu (GameDetail) directement ») : le disque choisi, et ses métadonnées — la section de la fiche
                        d'un favori, la même. */}
                    <GameDownloadSection console={console} game={rom} origin={gameFacts.origin} />
                    {/* L'ALLER-RETOUR AVEC LES RÉGLAGES, pour un administrateur (chantier 68) : la page du jeu dans Réglages › Consoles ›
                        Jeux, depuis sa source (cette machine, son disque). Un jeu d'un serveur fédéré se règle chez lui (chantier 107).
                        LE FAVORI EST À L'ÉTOILE DE LA FICHE, et là seulement (le porteur, 2026-12-30). */}
                    {isAdmin && !rom.peer && (
                        <Section title={t("more")} help={t("gear.moreHelp")} sense="optional">
                            <Rows>
                                <NavRow id="g-admin" label={t("gameAdmin.editSheet")} help={t("gameAdmin.editSheetHelp")}
                                    onOpen={() => navigate(gameSettingsPath(console.id, { disk: rom.disk || null }, rom.reference), { state: { back: true, fromScreen: currentPath() } })} />
                            </Rows>
                        </Section>
                    )}
                </>
            )}

            {panel === "preset" && (
                <>
                    <Section title={t("gear.launchTitle")} help={t("gear.launchHelp")} sense="play">
                        {!pickDisc && !cores.names.length && !pickBios ? <EmptyState icon="bi-cpu" text={t("gear.noEmulator")} /> : (
                            <Rows>
                                {pickDisc && (
                                    <SelectRow id="g-disc" label={t("gear.disc")} help={t("gear.discHelp")} value={String(disc)} disabled={discsLocked} onChange={(value) => onDisc(Number(value))}
                                        options={game.discs.map((entry, index) => ({ value: String(index), label: t("library.disc", { name: discName(entry, index) }) }))} />
                                )}
                                {/* L'émulateur, ou le portage d'un jeu de « PC (Ports) » : grisé quand il n'est pas ici, ou ne joue pas ce jeu. */}
                                {cores.names.length > 0 && (
                                    <SelectRow id="g-core" label={t(console.gamesOf ? "gear.port" : "gear.emulator")} help={t(console.gamesOf ? "gear.portHelp" : "gear.emulatorHelp")}
                                        value={cores.selected} disabled={cores.locked} note={cores.locked ? t("gear.emulatorInstalled") : null} onChange={(value) => change({ core: value })}
                                        options={cores.names.map((name) => ({ value: name, label: name, disabled: !cores.plays(name) || (!rom.peer && !cores.installed(name)) }))} />
                                )}
                                {/* Les BIOS absents restent listés, grisés, comme dans la webapp. */}
                                {pickBios && (
                                    <SelectRow id="g-bios" label={t("gear.bios")} help={t("gear.biosHelp")} value={bios.selected} onChange={(value) => change({ bios: value })}
                                        options={[{ value: "", label: bios.fallback ? t("gear.biosDefaultNamed", { name: bios.fallback }) : t("gear.biosDefault") },
                                            ...bios.names.map((name) => ({ value: name, label: name, disabled: !bios.isPresent(name) }))]} />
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
                                <Rows>{presetForm.params.filter((raw) => !raw.engine).map(presetRow)}</Rows>
                            )}
                        </Section>
                    )}
                    {showsPreset && presetForm?.params?.some((raw) => raw.engine) && (
                        <Section title={presetForm.engineName || t("gear.gameEngineTitleUnknown")} help={t("gear.gameEngineHelp", { engine: presetForm.engineName })} sense="play">
                            <Rows>{presetForm.params.filter((raw) => raw.engine).map(presetRow)}</Rows>
                        </Section>
                    )}
                    {/* LES MODIFICATIONS DU CORRECTIF DE CODE de la fiche : plusieurs à la fois, sous leur nom. */}
                    {showsPreset && presetForm?.mods?.length > 0 && (
                        <Section title={t("gear.gameModsTitle")} help={t("gear.gameModsHelp")} sense="play">
                            <Rows>
                                <MultiSelectRow id="gp-mod" label={t("gear.gameModsLabel")} none={t("filters.noneFeminine")} value={presetForm.mods.filter(modOn).map((mod) => mod.name)}
                                    options={presetForm.mods.map((mod) => ({ value: mod.name, label: mod.translations?.[language] || mod.name }))}
                                    onChange={chooseMods} />
                            </Rows>
                        </Section>
                    )}
                    {/* LA BASE DE CODES (chantier 102) : un jeu rétro d'ici ; un jeu d'un ami prend les codes de son serveur. */}
                    {console.method === "retrogaming" && !rom.peer && (
                        <CheatsSourceSection consoleId={console.id} reference={rom.reference} core={cores.selected} game={romSource(rom)}
                            onMessage={(text, failed) => toast(text, failed ? "danger" : "success")} />
                    )}
                    {/* LA MANETTE D'UN JEU PC OU STEAM (le porteur, 2026-12-30 : « on va garder que la disposition pour la section
                        manette ») : la virtuelle, retenue dans ce navigateur pour ce jeu, qu'il soit d'ici ou d'un ami (pc-games.js). */}
                    {KEYBOARD_MOUSE_CONSOLES.has(console.id) && (
                        <Section title={t("gear.padTitle")} help={t("gear.padHelp")} sense="play">
                            <DrawnPad consoleId={console.id} reference={rom.reference} />
                        </Section>
                    )}
                </>
            )}
            {panel === "stream" && (
                <StreamSettings choiceKey={console.id} serverId={rom?.peer ?? null} filters={console.method === "retrogaming"} sizes={sizes} onChanged={() => {
                    redraw((value) => value + 1);
                    onChanged();
                }} />
            )}
            {/* « S'APPAIRER », DEPUIS LA LIGNE COMPTE (chantier 100, idée 5) : le formulaire qui existe, sur le code. */}
            {panel === "pair" && peerServer && <FederatedTokenForm server={peerServer} refused={federation.code === "accountRefused"} />}
        </GearPage>
    );
}

// « CONTINUER », AU BAS DE L'ÉCRAN : l'état à reprendre — d'abord « Démarrer le jeu » (la carte mémoire se charge
// d'elle-même), puis chaque sauvegarde, sa capture, le temps de jeu qu'on avait et sa date. `host` : chez qui se lisent les
// images (savesHost).
export function ContinueSheet({ console, states, host = null, onChoose, onClose }) {
    const { t } = useTranslation();
    const button = useButton();
    const played = usePlayedStates(console.id, states[0]?.reference, states, host);
    // Le choix part une fois la feuille en bas : l'écran du lancement prend la suite.
    const chosen = useRef(undefined);
    const pick = (slot, close) => {
        chosen.current = slot;
        close();
    };

    return (
        <Sheet title={t("continue.title")} tone="green" focusKey="cs-start" onClose={() => (chosen.current === undefined ? onClose() : onChoose(chosen.current))}
            foot={(close) => <div className="gf-pair"><button type="button" className={button("other")} data-nav data-key="sheet-cancel" data-sound="back"
                onClick={close}>{t("settings.cancel")}</button></div>}>
            {(close) => (
                <>
                    <p className="gf-sheet-text">{t("continue.whereHelp")}</p>
                    <Slides kind="save">
                        <SaveCard key="start" id="cs-start" sign="bi-play-fill" title={t("continue.start")} detail={t("continue.startHelp")} onOpen={() => pick(null, close)} />
                        {played.map((state) => (
                            <SaveCard key={state.slot} id={`cs-${state.slot}`} slot={state.slot} state={state} onOpen={() => pick(state.slot, close)}
                                at={{ consoleId: console.id, reference: state.reference, slot: state.slot, host, version: state.timestamp }} />
                        ))}
                    </Slides>
                </>
            )}
        </Sheet>
    );
}
