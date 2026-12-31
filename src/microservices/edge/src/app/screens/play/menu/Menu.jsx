import React, { useEffect, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { EmptyRow } from "../../../bricks/EmptyRow.jsx";
import { GestureRow } from "../../../bricks/GestureRow.jsx";
import NavRow from "../../../bricks/NavRow.jsx";
import { Rows } from "../../../bricks/Rows.jsx";
import { SelectRow } from "../../../bricks/SelectRow.jsx";
import { SwitchRow } from "../../../bricks/SwitchRow.jsx";
import { useConfirm } from "../../../bricks/use-confirm.jsx";
import { useDevicePads } from "../../../engine/libs/gamepad-presence.js";
import { DRAWN_PADS, KEYBOARD_MOUSE_CONSOLES } from "../../../engine/stream/streamex/pc-games.js";
import { playedHost } from "../../../libs/api.js";
import { can, offersTouchControls } from "../../../libs/capabilities.js";
import { useConsoles } from "../../../libs/data.jsx";
import { useNames } from "../../../libs/display-names.js";
import { formatDuration } from "../../../libs/format.js";
import { shareOrigin, streamHostOrigin } from "../../../libs/server-base.js";
import { isOwnSession, nameIn } from "../../../libs/session-pool.js";
import { splitTitle } from "../../../libs/visuals.js";
import { CheatPage, CheatsPage, useCheats } from "./Cheats.jsx";
import { GameMenu, useMenuNav } from "./Frame.jsx";
import { InfoPage } from "./Info.jsx";
import { canEnd, focusOf, LeavePanel, MoreLeavePage } from "./Leave.jsx";
import { KeyboardPage, PadPage, padsOf, PadsPage, PadsPanel, TouchPage } from "./Pads.jsx";
import { InvitePage, LinkPage, PlayersPage, QrPage } from "./Players.jsx";
import { SaveStrip, useStates } from "./Saves.jsx";
import { PlayMenuContext, usePlayMenu } from "./shared.js";
import { StreamPanel, useStreamFacts } from "./Stream.jsx";

// LE MENU D'UNE PARTIE (#408, #409 ; chantier 114, #218) : cinq icônes au bas de l'écran (Frame.jsx), chacune son panneau — LA SESSION (les
// sauvegardes, les codes, le disque, le voyage dans le temps, les joueurs, les informations), LES MANETTES, LE FLUX, LE SON ET LE MICRO,
// ÉTEINDRE. Il s'ouvre au bouton rond, par Home (#880) ou par Échap. UN GESTE FAIT REND LA PARTIE juste après (le porteur, 2026-11-14 et
// 2026-11-26 : « certaines actions doivent automatiquement fermer le menu après […] Même les switches »), pour qu'on voie l'effet sur le
// jeu ; restent ouverts : inviter, le QR code, demander la manette d'un joueur, et l'opacité, qu'on règle en la faisant glisser.
//
// Ce qu'il propose vient du moteur, jamais d'une liste tenue ici : `input.extraProps` dit ce que la plateforme sait faire
// (sauvegardes, disques, triches, remise à zéro, clavier, mode souris, voyage dans le temps), l'hôte ce qu'il permet
// (`can`), le child qui tient quoi (la place, le prêt, qui regarde). Une ligne qui ne sert pas dans cette partie est GRISÉE, jamais cachée ;
// celles d'une seule plateforme (le jeu d'une console rétro, la souris et le clavier d'un jeu PC) ne sont que sur elle.
//
// Les pouvoirs du PROPRIÉTAIRE qui JOUE (sauvegardes, triches, retour, disque, remise à zéro) : un invité ne réécrit pas
// les sauvegardes d'un autre, et qui regarde ne rembobine pas le jeu sous les joueurs. À PLUSIEURS (`needsSolo`, `#1042`), on sauve mais
// on ne charge pas, et aucun code ne s'applique.
//
// CHAQUE PANNEAU A SON SOUS-TITRE, sous le titre de son en-tête, et chaque page qu'il ouvre aussi (le porteur, 2026-12-30 : « rajouter toujours un
// sous-titres dans le header de chaque menu flottant ») : le temps de jeu et les joueurs, les manettes connectées ou celle de l'écran, le
// flux reçu, le son et le micro, la question de partir ; une page qui n'a rien de plus à dire donne le titre du jeu.
//
// REGARDER SANS COMPTE (`watchOnly`, `#747` ; le porteur, 2026-11-16 : « Ce watch ne permet que de voir ») : les informations, le lien, le flux,
// le son, partir ; pas de manettes.
export function PlayMenu({ menu, onGo, onClose, session, user, input, isWatching, switchesStore, sessionSend, players, roster, departed, notifications, loan, context, onQuit, quitStore,
    othersPlay = false,
    installStep = null, needsSolo = false, watchOnly = false, hostName = "", voice = null, seats = { pads: [], waiting: [] }, hasTouchpad = false }) {
    const { t } = useTranslation();
    const switches = useSyncExternalStore(switchesStore.subscribe, switchesStore.getSnapshot);
    const quitChoices = useSyncExternalStore(quitStore.subscribe, quitStore.getSnapshot);
    const displayNames = useNames([], playedHost());
    const nameOf = (username) => displayNames[username] || username;
    // Mon nom DANS CETTE PARTIE (celui de mon compte chez l'hôte quand elle vit ailleurs) : les joueurs
    // et les spectateurs viennent de son child et portent ses noms à lui.
    const self = nameIn(session, user?.username);
    const isOwner = !watchOnly && (session.me?.role === "owner" || isOwnSession(session, user?.username));
    const consoleEntry = useConsoles().find((entry) => entry.id === session.consoleId);
    const consoleName = consoleEntry?.name || String(session.consoleId || "").toUpperCase();
    const extra = input.extraProps || {};
    const ask = useConfirm();
    const cheats = useCheats(extra.cheats, context);
    const states = useStates(session, isOwner && !isWatching && Boolean(extra.saves));

    // LES DISQUES, demandés à l'ouverture : rien quand la réponse en annonce un seul ou aucun.
    const listDisks = extra.disks?.list;
    const [disks, setDisks] = useState({ count: 0, current: -1 });
    useEffect(() => {
        if (!listDisks) {
            return undefined;
        }
        let cancelled = false;
        Promise.resolve(listDisks()).then((found) => !cancelled && found && setDisks(found));

        return () => {
            cancelled = true;
        };
    }, [listDisks]);

    // Le temps de jeu, à la seconde, tant que le menu est ouvert.
    const [now, setNow] = useState(Date.now());
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 1000);

        return () => clearInterval(timer);
    }, []);

    const act = (gesture) => {
        gesture();
        onClose();
    };
    const then = (gesture) => (...values) => act(() => gesture(...values));
    const set = (values) => switchesStore.setValues(values);
    const playing = isOwner && !isWatching;
    const emulates = session.platform === "retrogaming" || session.platform === "device";
    const padsMax = roster.maxPlayers || consoleEntry?.maxPlayers || 0;
    const machine = KEYBOARD_MOUSE_CONSOLES.has(session.consoleId) ? "pc" : "console";
    // Le siège demandé (chantier 84) : un joueur peut en tenir plusieurs, un par manette.
    const askForPad = (username, slot = null) => {
        sessionSend({ type: "requestslot", to: username, slot });
        context.toast.open(t("play.handover.sent"), { variant: "info" });
    };
    const { requests, answer } = notifications;
    const seated = new Set(players.map((player) => player.slot)).size;
    const time = formatDuration(session.startedAt, now);

    const game = {
        session, extra, context, ask, act, then, close: onClose, switches, set, sessionSend, playing, isOwner, isWatching, watchOnly, emulates, machine, loan, othersPlay, hostName, consoleName,
            players, roster, departed, installStep,
        padsMax, now, self, nameOf, seats, requests, answer, askForPad, cheats, states, disks, setDisks, voice, hasTouchpad,
        // La manette dessinée, pour qui joue ici : pas sur l'écran de GameFlex OS, sauf s'il est tactile.
        drawnPad: !isWatching && offersTouchControls(),
        soloOnly: playing && needsSolo ? t("kernelErrors.solo_only") : null,
        freeSlots: session.openSlots ?? 0,
        // DEMANDER UNE MANETTE : qui regarde, ou qui a une manette en attente (chantier 84 : la demande va à cette manette).
        canAsk: !watchOnly && (isWatching || seats.waiting.length > 0) && !loan.canReturn,
        // Le lien d'une partie : sa page — l'ouvrir, c'est la regarder. CHEZ SON HÔTE : une partie jouée chez un serveur fédéré (ou
        // chez un autre téléphone) y vit sous l'identifiant qu'il lui donne, et c'est son adresse qui l'ouvre.
        shareUrl: `${streamHostOrigin() || shareOrigin()}/play/${encodeURIComponent(session.id)}`,
        quitChoices, setQuitChoices: (values) => quitStore.setValues(values),
        leave: (kind) => onQuit({ onQuit: kind, saveStateOnQuit: quitStore.getSnapshot().saveStateOnQuit }),
    };
    game.padAction = padActionOf(game, t);

    const streamFacts = useStreamFacts(switches);
    const speaking = voice?.you?.usable ? voice.you : null;
    const seatFact = padsMax ? t("play.players.seated", { count: seated, max: padsMax }) : null;
    const title = splitTitle(session.title).main || consoleName;
    const pads = padsOf(t, useDevicePads(), game);
    const padCount = pads.length ? t("play.pads.connected", { count: pads.length }) : null;
    // La manette de l'écran, sous le nom de sa console ; pour un jeu PC ou Steam, celle que le joueur a choisie.
    const drawnFact = !game.drawnPad ? null : machine === "pc" && switches.isMouseMode ? t("play.mouseMode.drawn")
        : t("gear.padButton", { name: machine === "pc" ? DRAWN_PADS[session.pad] : consoleName });
    const pages = {
        cheats: () => ({ title: t("play.cheats.title"), facts: [t("play.cheats.found", { count: cheats.entries.length }), cheats.active ? t("play.cheats.active", { count: cheats.active }) : null],
            body: <CheatsPage /> }),
        new: () => ({ title: t("play.cheats.addTitle"), facts: [title], body: <CheatPage /> }),
        edit: (index) => ({ title: cheats.entries[Number(index)]?.description || t("play.cheats.title"),
            facts: [t(cheats.entries[Number(index)]?.enabled ? "settings.switchOn" : "settings.switchOff")], body: <CheatPage index={Number(index)} /> }),
        players: () => ({ title: t("play.players.page"), facts: [seatFact || title], body: <PlayersPage /> }),
        invite: () => ({ title: t("play.invite.title"), facts: [title], body: <InvitePage /> }),
        qr: () => ({ title: t("play.share.qr"), facts: [title], body: <QrPage /> }),
        link: () => ({ title: t("play.share.copyFailedTitle"), facts: [title], body: <LinkPage /> }),
        info: () => ({ title: t("play.info.title"), facts: [title], body: <InfoPage /> }),
        pads: () => ({ title: t("play.pads.title"), facts: [padCount || t("play.pads.nothing")], body: <PadsPage /> }),
        pad: (key) => {
            const pad = pads.find(({ entry }) => entry.key === key);

            return { title: pad?.label || t("play.pads.one"), facts: pad ? [pad.entry.number ? pad.entry.name : null, pad.state] : [title], body: <PadPage padKey={key} /> };
        },
        touch: () => ({ title: t("play.touch.title"), facts: [drawnFact || title], body: <TouchPage /> }),
        keyboard: () => ({ title: t("play.keyboard.title"), facts: [title], body: <KeyboardPage /> }),
        more: () => ({ title: t("play.power.more"), facts: [title], body: <MoreLeavePage /> }),
    };
    const page = (root) => (path) => {
        if (!path.length) {
            return root;
        }
        const [name, ...value] = path[path.length - 1].split(":");

        return pages[name](value.join(":"));
    };
    const icons = [
        { key: "session", icon: "bi-clock-history", name: t("play.icons.session"), tone: "sky", page: page({ title: t("play.icons.session"), facts: [time, seatFact], body: <SessionPanel /> }) },
        !watchOnly && { key: "pads", icon: "bi-controller", name: t("play.icons.pads"), tone: "green", badge: requests.length,
            page: page({ title: t("play.icons.pads"), facts: [requests.length ? t("play.icons.requests", { count: requests.length }) : null, padCount || drawnFact || t("gamepads.noDeviceTitle")],
                body: <PadsPanel /> }) },
        { key: "stream", icon: "bi-display", name: t("play.icons.stream"), tone: "amber",
            page: page({ title: t("play.icons.stream"), facts: streamFacts.length ? streamFacts : [t("play.phase.waitingVideo")], body: <StreamPanel /> }) },
        { key: "sound", icon: "bi-volume-up", name: t("play.icons.sound"), short: t("play.icons.soundShort"), tone: "amber",
            page: page({ title: t("play.icons.sound"), facts: [t(!can("pageAudio") ? "play.sound.device" : switches.isSoundEnabled ? "play.sound.on" : "play.sound.off"),
                speaking && t(speaking.mic ? "play.voice.micOn" : "play.voice.micOff")], body: <SoundPanel /> }) },
        canEnd(game) ? { key: "power", icon: "bi-power", name: t(`play.power.${machine}.kill`), short: t("play.power.short"), tone: "rose",
            page: page({ title: t(`play.power.${machine}.kill`), facts: [t("play.power.ask")], body: <LeavePanel />, focusKey: focusOf(game) }) }
            : { key: "power", icon: "bi-box-arrow-left", name: t("play.power.quit"), short: t("play.power.quitShort"), tone: "rose",
                page: page({ title: t("play.power.quit"), facts: [t("play.power.goesOn")], body: <LeavePanel />, focusKey: focusOf(game) }) },
    ].filter(Boolean);

    return (
        <PlayMenuContext.Provider value={game}>
            <GameMenu menu={menu} onGo={onGo} onClose={onClose} icons={icons} title={title} line={[consoleName, time].filter(Boolean).join(" • ")} />
        </PlayMenuContext.Provider>
    );
}

// PASSER À L'ÉTAPE SUIVANTE D'UNE INSTALLATION (`#1103`) : un programme qui a fini peut en laisser un autre ouvert, et la suite l'attendrait. La dernière étape finit
// l'installation.
function InstallStepRow() {
    const { t } = useTranslation();
    const { installStep, extra, ask, then } = usePlayMenu();
    const { number, count, name } = installStep;
    const label = t(number < count ? "play.install.next" : "play.install.finish");

    return <NavRow id="pm-step" label={label} value={t("play.install.started", { number, count, name })} help={t("play.install.nextHelp")} opens="confirm" disabled={!extra.nextStep}
        onOpen={() => ask({ title: label, message: t("play.install.nextConfirm", { name }), confirmLabel: label, onConfirm: then(() => extra.nextStep(number)) })} />;
}

// « SESSION » : les sauvegardes d'état, ce qui se change dans la partie (le disque, le temps), puis ce qui ouvre une page : ses codes, qui y
// joue, et ce qu'est ce jeu.
function SessionPanel() {
    const { t } = useTranslation();
    const nav = useMenuNav();
    const { emulates, playing, extra, soloOnly, cheats, disks, setDisks, padsMax, players, session, then, set, switches, context, installStep } = usePlayMenu();
    const travel = extra.timeTravelProps;
    const canCheat = playing && extra.cheats?.cheatsSupported;
    // LE DISQUE INSÉRÉ : optimiste à l'affichage, puis recalé sur ce que l'hôte dit avoir monté.
    const insert = then(async (next) => {
        const index = Number(next);
        setDisks({ ...disks, current: index });
        const state = await extra.disks.change(index);

        if (state?.error) {
            context.toast.open(t("play.disk.failed"), { variant: "error" });
        }
        if (state) {
            setDisks({ count: state.count, current: state.current });
        }
    });
    const discs = Array.from({ length: disks.count }, (_, index) => ({ value: String(index), label: t("play.disk.number", { number: index + 1 }) }));
    const travelling = (id, name, key, other, supported) => ({ id, label: t(`play.timeTravel.${name}`), on: Boolean(switches[key]), disabled: !(playing && supported),
        onRun: then(() => set({ [key]: !switches[key], [other]: false })) });

    return (
        <>
            {emulates && playing && extra.saves && <SaveStrip />}
            <Rows>
                {/* Un seul disque : son choix est grisé, jamais absent. */}
                {emulates && <SelectRow id="pd-disk" label={t("play.disk.title")} value={String(disks.current)} options={discs} disabled={!playing || discs.length < 2}
                    onChange={insert} />}
                {/* LE RETOUR ET L'AVANCE RAPIDES s'excluent, et rendent la partie : une touche les arrête (`#881`, PlayShell.jsx). À l'écran aussi,
                    au doigt (`#891`). */}
                {emulates && <GestureRow label={t("play.menu.timeTravel")} short={t("play.timeTravel.short")} gestures={[
                    travelling("pm-rewind", "rewind", "isRewinding", "isFastForwarding", can("rewind") && travel?.rewindSupported),
                    travelling("pm-forward", "fastForward", "isFastForwarding", "isRewinding", travel?.fastForwardSupported),
                ]} />}
                {installStep && playing && <InstallStepRow />}
                {/* CE QUI OUVRE UNE PAGE, APRÈS TOUS LES RÉGLAGES (le porteur, 2026-12-30). */}
                {emulates && !(playing && extra.saves) && <NavRow id="pm-states" label={t("play.states.title")} disabled />}
                {emulates && <NavRow id="pm-cheats" label={t("play.cheats.title")} value={canCheat && cheats.active ? t("play.cheats.active", { count: cheats.active }) : null}
                    help={canCheat ? soloOnly : null} disabled={!canCheat || Boolean(soloOnly)}
                    onOpen={() => nav.open("cheats")} />}
                <NavRow id="pm-players" label={t("play.players.page")} value={padsMax ? t("play.players.seats", { seated: new Set(players.map((player) => player.slot)).size, max: padsMax })
                    : null} onOpen={() => nav.open("players")} />
                <NavRow id="pm-info" label={t("play.info.title")} help={session.platform === "remoteplay" ? t("play.info.helpConsole") : null} onOpen={() => nav.open("info")} />
            </Rows>
        </>
    );
}

// « SON ET MICRO » : le son du jeu, puis LA VOIX (chantier 71 ; le porteur, 2026-11-23 : « Le micro et le son des joueurs, c'est eux qui décident. Le micro
// et le son des spectateurs, c'est le owner qui décide s'ils peuvent interagir ») : mon micro et entendre les autres, à chacun ; la
// conversation ouverte aux spectateurs, au propriétaire seul. Chacun désactivé avec sa raison, dite par la file : seul,
// conversation fermée aux spectateurs — et le micro sur une page non sécurisée. Pas pour le spectateur sans compte : la file ne le
// connaît pas.
function SoundPanel() {
    const { t } = useTranslation();
    const { voice, watchOnly, isOwner, switches, set, then } = usePlayMenu();
    const you = !watchOnly ? voice?.you : null;
    const why = you && !you.usable ? t(`play.voice.why.${you.reason}`) : null;

    // Une partie d'un téléphone, regardée sans compte : ni son ni micro à régler.
    if (!can("pageAudio") && !you) {
        return <EmptyRow icon="bi-volume-up" text={t("play.sound.none")} />;
    }

    return (
        <Rows>
            {can("pageAudio") && <SwitchRow id="pm-sound" label={t("play.sound.label")} checked={Boolean(switches.isSoundEnabled)} onChange={then((on) => set({ isSoundEnabled: on }))} />}
            {you && <SwitchRow id="pm-voice-mic" label={t("play.voice.mic")} note={why || (voice.microphone ? null : t("play.voice.why.insecure"))} checked={Boolean(you.mic)}
                disabled={!you.usable || !voice.microphone}
                onChange={then(voice.toggleMic)} />}
            {you && <SwitchRow id="pm-voice-hear" label={t("play.voice.hear")} note={why} checked={voice.hearing} disabled={!you.usable} onChange={then(voice.toggleHear)} />}
            {you && isOwner && <SwitchRow id="pm-voice-spectators" label={t("play.voice.spectators")} help={t("play.voice.spectatorsHelp")} note={you.canOpen ? null : t("play.voice.why.nobody")}
                checked={Boolean(voice.room?.spectators)} disabled={!you.canOpen} onChange={then(voice.toggleSpectators)} />}
        </Rows>
    );
}

// LA LIGNE DE MA MANETTE : à prendre, à récupérer, à reprendre, à rendre, à demander — ou rien quand je tiens la mienne et que personne ne l'attend.
// PRENDRE OU LIBÉRER LA MANETTE (chantier 69 ; le porteur, 2026-11-19) : cet onglet regarde et peut jouer (sa partie, une place libre, ou sa place
// tenue par un autre de ses onglets — qui la libère alors, chantier 65) ; ou il joue alors qu'un autre de ses onglets regarde, et la rend pour
// lui. SON TEXTE DIT CE QUI ARRIVE : « Récupérer la manette » quand un autre onglet du même compte la tient ; « Prendre la manette (2/4) » pour qui
// regarde, la manette que le child lui donnera (la plus petite libre, la 1 gardée au propriétaire) ; « Demander la manette » quand il n'y en a
// plus. TOUTES PRISES (`#981`, issue #170) : tenue par un seul autre joueur, elle la lui demande, confirmée comme sa ligne de Joueurs ; par
// plusieurs, elle y renvoie. RENDRE LA MANETTE (le porteur, 2026-11-23) : l'emprunteur la rend à qui l'a prêtée ; un joueur libère sa place ; le
// propriétaire ne rend pas la sienne.
function padActionOf({ session, players, roster, loan, self, nameOf, isOwner, isWatching, watchOnly, padsMax, sessionSend, act, ask, askForPad }, t) {
    if (watchOnly) {
        return null;
    }
    if (loan.canReturn) {
        return { id: "pm-give-back", label: t("play.handover.return"), help: t("play.giveBack.toOwner", { name: nameOf(roster.owner || session.owner) }),
            onRun: () => act(() => sessionSend({ type: "returnslot" })) };
    }
    if (loan.canReclaim) {
        return { id: "pm-reclaim", label: t("play.handover.reclaim"), help: t("play.giveBack.lentTo", { name: nameOf(loan.lentTo) }), onRun: () => act(() => sessionSend({ type: "reclaimslot" })) };
    }
    if (isWatching) {
        const take = () => act(() => sessionSend({ type: "requestslot" }));

        if (players.some((player) => player.username === self)) {
            return { id: "pm-take", label: t("play.retrieve"), help: t("play.retrieveTile"), onRun: take };
        }
        const held = new Set(players.map((player) => player.slot));
        const free = Array.from({ length: padsMax }, (_, index) => index + 1).find((slot) => !held.has(slot) && (isOwner || slot > 1));

        if (free) {
            return { id: "pm-take", label: t("play.takeSlot", { slot: free, max: padsMax }), help: t("play.joinTile"), onRun: take };
        }
        const askable = players.filter((player) => player.username !== self && !player.lentTo);
        const [holder] = askable;

        return askable.length === 1
            ? { id: "pm-ask", label: t("play.askPad"), help: t("play.askPadTile", { name: nameOf(holder.username) }), opens: "confirm",
                onRun: () => ask({ title: t("play.players.askTitle"), message: t("play.players.askMessage", { name: nameOf(holder.username) }), confirmLabel: t("play.players.ask"),
                    onConfirm: () => askForPad(holder.username, holder.slot) }) }
            : { id: "pm-take", label: t("play.noPad"), help: t(askable.length ? "play.noPadAskTile" : "play.noPadTile"), disabled: true };
    }
    if (loan.otherTabs > 0) {
        return { id: "pm-release", label: t("play.release"), help: t("play.releaseTile"), onRun: () => act(() => sessionSend({ type: "releaseslot" })) };
    }
    const mine = players.find((player) => player.username === self)?.slot;

    return isOwner ? null : { id: "pm-give-back", label: t("play.handover.return"), help: t("play.giveBack.place", { slot: mine ?? "?", max: padsMax || "?" }),
        onRun: () => act(() => sessionSend({ type: "releaseslot" })) };
}
