import { useConsoles, useData } from "../../libs/data.jsx";
import React, { useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { isOwnSession, nameIn } from "../../libs/session-pool.js";
import { useNames } from "../../libs/display-names.js";
import { can, capabilities, offersTouchControls } from "../../libs/capabilities.js";
import { canInvite, shareOrigin, streamHostOrigin } from "../../libs/server-base.js";
import { copyTextToClipboard, canShareLink, qrImage, shareLink } from "../../libs/share-link.js";
import { deleteSaveSlot, fetchStateScreenshot, listMembers, listSaveSlots, playedHost, romSource, sendInvite } from "../../libs/api.js";
import { dateTime, fact, formatDuration, formatLatency, formatRate, statusOf, timeOf } from "../../libs/format.js";
import { sourcesOf, useGameMetadata } from "../../libs/metadata.js";
import { splitTitle } from "../../libs/visuals.js";
import { focusElement, navigatingPadIndex, onNavigatingPad } from "../../libs/input.js";
import { cheatCode, cheatOrigin, cheatRules } from "../../libs/cheats.js";
import { chooseOrientation } from "../../libs/orientation.js";
import { useScreenOrientation } from "../../libs/screen-orientation.js";
import { setHapticFeedback, setInvisibleSticks, setRumbleEnabled, useGamepadPreferences } from "../../engine/libs/gamepad-preferences.js";
import { useDevicePads } from "../../engine/libs/gamepad-presence.js";
import { RETRO_CONTROLLER_PRESET_MAP } from "../../engine/controllers/Controllers.jsx";
import { CONTROLLER_PRESETS } from "../../engine/controllers/presets.js";
import { deleteKeyMapping, gamepadDeviceId } from "../../libs/key-mapping.js";
import { DEFAULT_PAD_OPACITY, setPadOpacity, usePadOpacity } from "../../engine/stream/onscreen/pad-opacity.js";
import { KEYBOARD_MOUSE_CONSOLES } from "../../engine/stream/streamex/pad-mapping.js";
import { probeNetworkAndSuggestPreset } from "../../engine/stream/shared/libs/network-probe.js";
import SidePanel from "../../shell/SidePanel.jsx";
import { Form, FormButton, formContext, Ruleset } from "../../ui/Forms.jsx";
import { CheatsSourceSection, PictureFilterRow, probeState, savePictureFilter, slotName, streamOptionsOf } from "../library/GameSettings.jsx";
import { RemoteDetails } from "../library/RemoteDetails.jsx";
import { ButtonSection, saveState, useFormReply } from "../../bricks/ButtonSection.jsx";
import { Avatar } from "../../bricks/Avatar.jsx";
import { ChoiceRow } from "../../bricks/ChoiceRow.jsx";
import { CopyField } from "../../bricks/CopyField.jsx";
import { DangerSection } from "../../bricks/DangerSection.jsx";
import { EmptyRow } from "../../bricks/EmptyRow.jsx";
import { EmptyState } from "../../bricks/EmptyState.jsx";
import { GameFacts } from "../../bricks/GameFacts.jsx";
import { GameImages } from "../../bricks/GameImages.jsx";
import { InfoRow } from "../../bricks/InfoRow.jsx";
import { Listing, useListSearch } from "../../bricks/Listing.jsx";
import { RecentNotices, RequestRow } from "../../bricks/RecentNotices.jsx";
import { InvisibleSticksRow } from "../../bricks/InvisibleSticksRow.jsx";
import { KeyMappingRows, useKeyMapping } from "../../bricks/KeyMapping.jsx";
import NavRow from "../../bricks/NavRow.jsx";
import { Note } from "../../bricks/Note.jsx";
import { offersOrientation } from "../../bricks/OrientationRows.jsx";
import { originView } from "../../bricks/Origin.jsx";
import { PadButtonsSection } from "../../bricks/PadButtonsSection.jsx";
import { PadOpacityRow } from "../../bricks/PadOpacityRow.jsx";
import { RadioRow } from "../../bricks/RadioRow.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { SwitchRow } from "../../bricks/SwitchRow.jsx";
import { TextRow } from "../../bricks/TextRow.jsx";
import { useConfirm } from "../../bricks/use-confirm.jsx";

// Le sens de chaque groupe du menu et de chaque panneau des Réglages du flux : ce qui se règle (modifier), qui joue
// (info), inviter (ajouter).
const GROUP_SENSES = { session: "modify", mouse: "modify", control: "play", screen: "modify", game: "modify", console: "modify", timeTravel: "modify", stream: "modify", input: "modify",
    sound: "modify", picture: "modify", pad: "modify", players: "info", pads: "modify", together: "add" };

// LE MENU D'UNE PARTIE (#408, #409 ; chantier 52, P3) — un panneau du launcher, la moitié de l'écran en paysage, tout
// l'écran en portrait. Il s'ouvre au bouton rond, par Home (#880) ou par Échap ; B ou Échap le referment. Une entrée qui
// a un sous-écran l'ouvre dans un second panneau. UN BOUTON QUI ACHÈVE UN GESTE — une tuile qui règle, une ligne qui
// agit — FERME LE MENU juste après (le porteur, 2026-11-14), pour qu'on voie l'effet sur le jeu.
//
// SA FORME (`#881` ; le porteur, 2026-12-07) : « Le mieux serait d'avoir en haut 4 ou 6 tuiles permanentes : Fullscreen,
// Manette, Rotation écran - anticlockwise (-90 à chaque fois) (téléphone), Rotation écran - clockwise (+90 à chaque fois)
// (téléphone), Reset et Quitter. Puis dans l'autre section de tuiles qui varie » — le rétro (sauvegardes d'état, codes,
// retour et avance rapides, le disque d'un jeu à plusieurs disques), PC et Steam (le mode souris, écrire un texte),
// streamex (les mêmes, le mode souris grisé), rien pour le Remote Play ; puis « Tuiles, Notifications, Réglages du flux,
// Joueurs, Invitation ». Les Réglages du flux sont quatre liens : la vidéo, le son, la manette, les manettes connectées,
// chacun son panneau. Une tuile qui ne concerne pas la partie est GRISÉE, jamais cachée (« pour streamex et remoteplay,
// les tuiles qui ne sont pas concernées deviennent disabled ») ; seuls le retour et l'avance rapides quittent le menu
// quand ils sont à l'écran (« ils restent sur l'écran »), et la rotation n'est que pour un appareil qu'on tient en main.
//
// Ce qu'il propose vient du moteur, jamais d'une liste tenue ici : `input.extraProps` dit ce que la plateforme sait faire
// (sauvegardes, disques, triches, remise à zéro, clavier, mode souris, voyage dans le temps), l'hôte ce qu'il permet
// (`can`), le child qui tient quoi (la place, le prêt, qui regarde).
//
// Les pouvoirs du PROPRIÉTAIRE qui JOUE (sauvegardes, triches, retour, disque, remise à zéro) : un invité ne réécrit pas
// les sauvegardes d'un autre, et qui regarde ne rembobine pas le jeu sous les joueurs.
//
// REGARDER SANS COMPTE (`watchOnly`, `#747` ; le porteur, 2026-11-16 : « Ce watch ne permet que de voir. Le menu à le
// strict minimum comme information, son, Fullscreen, inviter d'autres personnes, (qualité vidéo si on peut) et
// quitter. ») : les mêmes tuiles permanentes, la manette, la rotation et la remise à zéro grisées ; une section
// d'informations (la console, qui l'a lancée, depuis quand, le serveur qui la tient), la vidéo et le son, le lien pour
// regarder (copier ou envoyer, le QR code).

// LA MANETTE NE CHANGE DE MAINS QU'APRÈS UNE DEMANDE (chantier 69 ; le porteur, 2026-11-19 : « on ne peut pas savoir à
// qui prêter s'il y a 10 personnes qui regardent. Pour passer la manette, il faut une demande avant ») : la section
// Joueurs la demande (playersRows), la cloche et les Notifications y répondent. « Prêter ma manette » est supprimé.

// LES PANNEAUX DES RÉGLAGES DU FLUX ET DES ENTRÉES (`#881`, `#891`), dans l'ordre de leurs liens, et leur icône : la
// vidéo et le son dans « Réglages du flux », la manette et les manettes connectées dans « Entrées ».
const STREAM_PANELS = ["picture", "sound", "pad", "pads"];
const PANEL_GROUPS = { stream: ["picture", "sound"], input: ["pad", "pads"] };
const STREAM_ICONS = { picture: "bi-display", sound: "bi-volume-up", pad: "bi-controller", pads: "bi-joystick" };

// LA ROTATION DE L'ÉCRAN PAR LE MENU (`#891`) : le paysage antihoraire (−90°, « Pivoter à gauche »), l'écran tenu droit
// (`auto`), le paysage horaire (+90°, « Pivoter à droite ») — les orientations de Réglages › Application
// (libs/screen-orientation.js). Le demi-écran compte pour l'écran droit ; il n'y a pas d'écran à l'envers.
const ROTATION = ["landscape", "auto", "landscape-reverse"];

// Les sous-panneaux, par leur nom dans la pile de la page (PlayShell.jsx : `panels`).
const SUBPANELS = ["states", "disk", "cheats", "invite", "keyboard", "video", "link", "qr", "padMap", "info", "quit", ...STREAM_PANELS];

// SES TOUCHES SUR TOUTES LES PLATEFORMES (`#922` ; le porteur, 2026-12-09 : « Le but du remap en jeu c'est pour qu'on
// puisse changer de manette en cours de jeux et remapper les boutons sans besoin d'éteindre la session […] le remapping
// doit être disponible pour toutes les plateformes ») : la manette virtuelle que la partie lit — celle de la console au
// rétro et au téléphone, celle du dessin en streamex (use-streamex-input.js), la DualSense au Remote Play
// (use-streaming-connection.js). Un jeu PC ou Steam aussi (le porteur, 2026-12-09, question 1 (a) de l'issue #106) : la
// manette Xbox de sa partie (ou la disposition choisie) ; ce que fait chaque bouton dans le jeu reste à son préréglage.
// Le panneau d'une manette en édite les touches, PlayShell.jsx y lit celles réglées sur HOME (`#946`).
export const padControllerOf = (session) => (session.platform === "retrogaming" || session.platform === "device" ? RETRO_CONTROLLER_PRESET_MAP[session.consoleId] || "default"
    : session.platform === "streamex" ? RETRO_CONTROLLER_PRESET_MAP[session.pad || session.consoleId] || null
        : session.platform === "remoteplay" ? "dualsense" : null);

export function PlayMenu({ session, user, input, isWatching, switchesStore, sessionSend, players, roster, departed, notifications, loan, context, panels, openPanel, closePanel, closeMenu, onQuit,
    quitStore, othersPlay = false, watchOnly = false, hostName = "", voice = null, seats = { pads: [], waiting: [] }, hasTouchpad = false }) {
    const { t } = useTranslation();
    const switches = useSyncExternalStore(switchesStore.subscribe, switchesStore.getSnapshot);
    // Les réglages de la manette de CET APPAREIL : leur seule source, celle de Réglages › Manettes (#758).
    const device = useGamepadPreferences();
    // L'opacité de la manette à l'écran : celle de sa disposition en jeu (pad-opacity.js), lue par la manette dessinée.
    const padOpacity = usePadOpacity();
    // L'orientation : l'application pivote son activité ; un navigateur, le plein écran et le verrou. Refusée, un toast le dit.
    const turnsTheApp = can("screenOrientation");
    const orientation = useScreenOrientation();
    const displayNames = useNames([], playedHost());
    const nameOf = (username) => displayNames[username] || username;
    // Mon nom DANS CETTE PARTIE (celui de mon compte chez l'hôte quand elle vit ailleurs) : les joueurs
    // et les spectateurs viennent de son child et portent ses noms à lui.
    const self = nameIn(session, user?.username);
    const isOwner = !watchOnly && (session.me?.role === "owner" || isOwnSession(session, user?.username));
    const consoleEntry = useConsoles().find((entry) => entry.id === session.consoleId);
    const consoleName = consoleEntry?.name || String(session.consoleId || "").toUpperCase();
    const consoleMaxPlayers = consoleEntry?.maxPlayers || 0;
    const extra = input.extraProps || {};
    const set = (values) => switchesStore.setValues(values);
    // UNE QUESTION À CONFIRMER (la remise à zéro, donner sa place, inviter) : la fenêtre de Skeleton, comme toute
    // confirmation du launcher (chantier 53) — par-dessus le menu, qui reste ouvert derrière elle.
    const confirmWith = useConfirm();
    const ask = ({ title, message, confirm, cancelLabel = null, onConfirm, onCancel = null }) => confirmWith({ title, message, confirmLabel: confirm, cancelLabel, onConfirm, onCancel });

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

    // Le temps de jeu (les joueurs, les informations du spectateur), à la seconde, tant que le menu est ouvert.
    const [now, setNow] = useState(Date.now());
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 1000);

        return () => clearInterval(timer);
    }, []);
    const playTime = formatDuration(session.startedAt, now);

    const playing = isOwner && !isWatching;
    const emulates = session.platform === "retrogaming" || session.platform === "device";
    const freeSlots = session.openSlots ?? 0;
    const invitesAccounts = capabilities().invites === "accounts";
    // Le lien d'une partie : sa page dans le launcher — l'ouvrir, c'est la regarder. CHEZ SON HÔTE : une partie jouée chez
    // un serveur fédéré (ou chez un autre téléphone) y vit sous l'identifiant qu'il lui donne, et c'est son adresse qui
    // l'ouvre ; celle de cet appareil menait à une partie qu'il n'a pas.
    const shareUrl = `${streamHostOrigin() || shareOrigin()}/play/${encodeURIComponent(session.id)}`;
    const top = panels[panels.length - 1];

    // Le menu redevient le panneau du dessus : la lumière revient sur l'entrée qui avait ouvert le sous-panneau
    // (PlayShell.jsx s'en charge) ; une entrée qui a disparu entre-temps la laisse au début du menu.
    useEffect(() => {
        if (top === "menu" && !document.activeElement?.closest(".npanel")) {
            focusElement(document.querySelector(".npanel [data-nav]"), true);
        }
    }, [top]);

    // UN GESTE FAIT REFERME LE MENU (le porteur, 2026-11-26 : « certaines actions doivent automatiquement fermer le menu
    // après […] Même les switches. […] c'est seulement sur les invités, QR code et envoyer une demande de manette que ça
    // ne se ferme pas ») : les interrupteurs, les choix, une sauvegarde d'état, un disque, un code activé, la vidéo,
    // l'orientation, le clavier, la manette prise ou rendue, une notification répondue. Restent ouverts : inviter, le QR
    // code, demander la manette d'un joueur — et l'opacité de la manette, qu'on règle en la faisant glisser.
    const act = (gesture) => {
        gesture();
        closeMenu();
    };
    const then = (gesture) => (...values) => act(() => gesture(...values));
    // Le siège demandé (chantier 84) : un joueur peut en tenir plusieurs, un par manette.
    const askForPad = (username, slot = null) => {
        sessionSend({ type: "requestslot", to: username, slot });
        context.toast.open(t("play.handover.sent"));
    };
    const copyLink = async () => {
        if (await copyTextToClipboard(shareUrl)) {
            act(() => context.toast.open(t("play.share.copied"), { variant: "success" }));

            return;
        }
        // Le presse-papiers est refusé (une origine http) : le lien à copier à la main.
        openPanel("link");
    };
    // ENVOYER LE LIEN : la feuille de partage de l'appareil, puis le menu se ferme ; quand elle ne s'ouvre pas, le lien se
    // copie (ou se montre à copier) au lieu de ne rien faire.
    const sendLink = async () => {
        const outcome = await shareLink({ url: shareUrl, title: session.title || t("play.menu.title"), text: t("play.share.copyHelp") });

        if (outcome === "failed") {
            await copyLink();

            return;
        }
        closeMenu();
    };

    // LA LIGNE DE LA MANETTE (section Contrôle) : à prendre, à récupérer, ou à rendre.
    // PRENDRE OU LIBÉRER LA MANETTE (chantier 69 ; le porteur, 2026-11-19 : « quand le même joueur a 2 ou
    // plusieurs onglets ouverts, le lien pour "prendre la manette" ou "libérer la manette" doit être dans une tuile ») :
    // cet onglet regarde et peut jouer (sa partie, une place libre, ou sa place tenue par un autre de ses onglets — qui
    // la libère alors, chantier 65) ; ou il joue alors qu'un autre de ses onglets regarde, et la rend pour lui.
    // SON TEXTE DIT CE QUI ARRIVE (le porteur, 2026-11-19 : « le texte de la tuile "Prendre la manette" porte confusion »)
    // : « Récupérer la manette » quand un autre onglet du même compte la tient ; « Prendre la manette (2/4) » pour qui
    // regarde, la manette que le child lui donnera (la plus petite libre, la 1 gardée au propriétaire) ; grisée, « Pas de
    // manette disponible », quand il n'y en a plus.
    const mineElsewhere = players.some((player) => player.username === self);
    const padsMax = roster.maxPlayers || consoleMaxPlayers || 0;
    const held = new Set(players.map((player) => player.slot));
    let firstFree = 0;
    for (let slot = isOwner ? 1 : 2; slot <= padsMax && !firstFree; slot += 1) {
        if (!held.has(slot)) {
            firstFree = slot;
        }
    }
    const watchingHere = isWatching && !watchOnly && !loan.canReturn;
    const releases = !isWatching && !loan.canReclaim && loan.otherTabs > 0;
    const take = () => act(() => sessionSend({ type: "requestslot" }));
    // RENDRE LA MANETTE (le porteur, 2026-11-23 : « valable que quand on a pris une manette. Si c'est une manette empruntée
    // alors on rend à la personne. Mais si c'est un slot alors on libère le slot. La tuile est grisée quand on est owner ») :
    // l'emprunteur la rend à qui l'a prêtée ; un joueur libère sa place ; le propriétaire ne rend pas la sienne.
    const myPlace = players.find((player) => player.username === self)?.slot;
    const giveBackTile = loan.canReturn
        ? { id: "pm-give-back", icon: "bi-arrow-return-left", tone: "green", label: t("play.handover.return"), value: t("play.giveBack.toOwner", { name: nameOf(roster.owner || session.owner) }),
            onClick: () => act(() => sessionSend({ type: "returnslot" })) }
        : !isWatching && !watchOnly
            ? isOwner
                ? { id: "pm-give-back", icon: "bi-arrow-return-left", tone: "slate", label: t("play.handover.return"), value: t("play.giveBack.owner"), disabled: true }
                : { id: "pm-give-back", icon: "bi-arrow-return-left", tone: "green", label: t("play.handover.return"), value: t("play.giveBack.place", { slot: myPlace ?? "?", max: padsMax || "?" }),
                    onClick: () => act(() => sessionSend({ type: "releaseslot" })) }
            : null;
    const padTile = watchingHere
        ? mineElsewhere
            ? { id: "pm-take", icon: "bi-controller", tone: "green", label: t("play.retrieve"), value: t("play.retrieveTile"), primary: true, onClick: take }
            : firstFree
                ? { id: "pm-take", icon: "bi-controller", tone: "green", label: t("play.takeSlot", { slot: firstFree, max: padsMax }), value: t("play.joinTile"), primary: true, onClick: take }
                : { id: "pm-take", icon: "bi-controller", tone: "slate", label: t("play.noPad"), value: t("play.noPadTile"), disabled: true }
        : loan.canReclaim
            ? { id: "pm-reclaim-tile", icon: "bi-arrow-counterclockwise", tone: "green", label: t("play.handover.reclaim"), value: t("play.giveBack.lentTo", { name: nameOf(loan.lentTo) }),
                primary: true, onClick: () => act(() => sessionSend({ type: "reclaimslot" })) }
            : releases
                ? { id: "pm-release", icon: "bi-box-arrow-right", tone: "green", label: t("play.release"), value: t("play.releaseTile"),
                    onClick: () => act(() => sessionSend({ type: "releaseslot" })) }
                : giveBackTile;
    // LE MENU EN SECTIONS, PLUS DE TUILES (`#891` ; le porteur, 2026-12-08 : « plus de tuiles dans le menu du streaming ,
    // on aura comme sections : notifications, la session (status [avec le temps écoulé], redémarrer, éteindre la console),
    // écran (fullscreen (switch), pivoter à droite (switch), pivoter à gauche (switch)), le jeu (sauvegardes rapide, cheats
    // code, retour rapide (switch), avance rapide (switch), changement de disque, info), réglages du flux (vidéo, son),
    // input (manette, manette connectées), joueurs, invitations », puis, pour la manette, le mode souris et « Écrire un
    // texte » : « Dans une section qu'on appellera "contrôle" » ; et `#889` : « les décisions passées sont à ignorer »).
    // Chaque ligne grisée là où elle ne sert pas, jamais cachée ; les lignes d'une seule plateforme (le jeu d'une console
    // rétro, le mode souris et le clavier de streamex) ne sont que sur elle.
    const resets = playing && emulates && extra.reset;
    // LA ROTATION, DEUX INTERRUPTEURS QUI S'EXCLUENT : à droite (+90°), à gauche (−90°) ; les deux éteints, l'écran droit.
    // Refusée par l'écran, un toast le dit. Le demi-écran compte pour l'écran droit. POUR CETTE PARTIE SEULEMENT (`#906`) :
    // rien n'est gardé, la partie quittée rend l'orientation de Réglages › Application (PlayShell.jsx).
    const turned = ROTATION.includes(orientation) ? orientation : "auto";
    const turn = (target) => {
        chooseOrientation(target, turnsTheApp, { forGame: true }).then((applied) => {
            if (applied) {
                closeMenu();

                return;
            }
            context.toast.open(t(turnsTheApp ? "settings.orientationFailed" : "settings.orientationRefused"), { variant: "warning" });
        });
    };
    const rotates = offersOrientation(turnsTheApp);
    //   - « Redémarrer la console » ou « le PC » (un jeu PC ou Steam) : le Reset d'un cœur, grisé ailleurs ;
    //   - « Quitter la partie », POUR TOUT LE MONDE (`#918` ; le porteur, 2026-12-09 : « le titre "Éteindre la console"
    //     n'est pas approprié car on a l'option de laisser la console allumée et juste quitter la partie », puis, dans
    //     l'issue #102, « "Quitter la partie" pour tout le monde ») : elle ouvre son panneau (QuitPanel). En rouge pour qui
    //     peut y arrêter la partie (le propriétaire qui joue ou qui regarde, `#885` : c'est sa partie) ; l'invité,
    //     l'emprunteur et le spectateur, eux, ne font que partir.
    const machine = KEYBOARD_MOUSE_CONSOLES.has(session.consoleId) ? "pc" : "console";
    const ends = isOwner && !loan?.canReturn;
    // LA SESSION : son état et le temps écoulé, redémarrer, éteindre ou quitter.
    const sessionRows = [
        <InfoRow key="state" icon="bi-activity" label={t("play.session.state")} value={playTime ? t("play.session.runningFor", { time: playTime }) : t("play.session.running")} />,
        // REDÉMARRER ET ÉTEINDRE, EN ROUGE (le porteur, 2026-12-09 : « Éteindre la console, redémarrer la console doit être en
        // couleur danger ») : la couleur de DangerRow. Quitter, pour l'invité, le spectateur et l'emprunteur, ne détruit rien.
        <NavRow key="reset" id="pm-reset" icon="bi-arrow-counterclockwise" tone={resets ? "rose" : "slate"} danger={resets} label={t(`play.reset.restart.${machine}`)}
            help={t("play.reset.tileHelp")} opens="confirm" disabled={!resets}
            onOpen={() => ask({ title: t("play.reset.confirmTitle"), message: t("play.reset.confirmMessage"), confirm: t("play.reset.confirm"), danger: true,
                onConfirm: () => act(() => extra.reset()) })} />,
        <NavRow key="quit" id="pm-quit" icon="bi-box-arrow-left" tone={ends ? "rose" : null} danger={ends} label={t("play.menu.quit")}
            help={t(isWatching && !ends ? "play.menu.quitTileWatching" : "play.menu.quitTile")} opens="page" onOpen={() => openPanel("quit")} />,
    ];
    // LA SOURIS, SA SECTION, AU-DESSUS DU CONTRÔLE (`#923` ; le porteur, 2026-12-09 : « Mets le switch mode souris dans une
    // autre section afin que les 2 autres puissent être des liens », puis « au dessus de Contrôle. C'est toujours mieux de
    // le voir en premier quand on est sur PC ou Steam ») : un interrupteur est un formulaire, sans traits ; parmi les liens
    // du Contrôle, il les effaçait. En streamex, un jeu PC ou Steam seulement, grisé ailleurs.
    const mouseRows = [
        session.platform === "streamex" && <SwitchRow key="mouse" id="pm-mouse-mode" label={t("play.mouseMode.label")} texts="enabled" help={t("play.mouseMode.help")}
            note={extra.mouseMode ? null : t("play.mouseMode.pcOnly")} checked={Boolean(extra.mouseMode && switches.isMouseMode)} disabled={!extra.mouseMode}
            onChange={then((on) => set({ isMouseMode: on }))} />,
    ].filter(Boolean);
    // LE CONTRÔLE : la manette (la prendre, la récupérer, la reprendre, la rendre), puis, en streamex, écrire un texte.
    const padAction = padTile || { id: "pm-take", icon: "bi-controller", label: t("play.noPad"), value: t(watchOnly ? "play.info.watchOnly" : "play.noPadTile"), disabled: true };
    const controlRows = [
        <NavRow key="pad" id={padAction.id} icon={padAction.icon} label={padAction.label} help={padAction.value} opens="action" disabled={Boolean(padAction.disabled)}
            onOpen={padAction.onClick} />,
        session.platform === "streamex" && <NavRow key="keyboard" id="pm-keyboard" icon="bi-keyboard" label={t("play.keyboard.title")} help={t("play.keyboard.tile")}
            disabled={isWatching || !extra.keyboard} onOpen={() => openPanel("keyboard")} />,
    ].filter(Boolean);
    // L'ÉCRAN : le plein écran (grisé là où la page l'est déjà : l'application, GameFlex OS), puis la rotation (un appareil
    // tenu en main).
    const screenRows = [
        <SwitchRow key="fullscreen" id="pm-fullscreen" label={t("play.fullscreen.label")} texts="fullscreen" help={t("play.fullscreen.help")}
            note={can("fullscreen") ? null : t("play.fullscreen.already")} checked={can("fullscreen") && Boolean(switches.isFullscreen)} disabled={!can("fullscreen")}
            onChange={then((on) => set({ isFullscreen: on }))} />,
        rotates && <SwitchRow key="right" id="pm-rotate-right" label={t("play.rotate.right")} help={t("play.rotate.help")} checked={turned === "landscape-reverse"}
            disabled={watchOnly} onChange={(on) => turn(on ? "landscape-reverse" : "auto")} />,
        rotates && <SwitchRow key="left" id="pm-rotate-left" label={t("play.rotate.left")} help={t("play.rotate.help")} checked={turned === "landscape"}
            disabled={watchOnly} onChange={(on) => turn(on ? "landscape" : "auto")} />,
    ].filter(Boolean);
    // LE JEU : en rétro (et au téléphone), les sauvegardes d'état, les codes, le retour et l'avance rapides (qui
    // s'excluent ; à l'écran aussi sur un écran tactile), le disque d'un jeu qui en a plusieurs — les pouvoirs du
    // propriétaire qui joue, grisés sinon, ou quand le cœur ne les a pas. Puis ses informations, partout.
    // EN REMOTE PLAY, LA SECTION EST CELLE DE LA CONSOLE (`#924` ; le porteur, 2026-12-09 : « sur remoteplay, dans le menu du
    // streaming, la section doit devenir section console et les information ce seraient l'info de la console ») : le jeu
    // tourne sur la vraie console, GameFlex n'en sait rien ; ses Informations sont celles de la console (RemoteDetails).
    const remotePlay = session.platform === "remoteplay";
    const travel = extra.timeTravelProps;
    const travelRow = (id, name, key, supported, other) => (
        <SwitchRow key={id} id={id} label={t(`play.timeTravel.${name}`)} texts="enabled" help={t(`play.timeTravel.${name}Help`)} checked={Boolean(switches[key])}
            disabled={!(playing && supported)} onChange={then((on) => set({ [key]: on, ...(on ? { [other]: false } : {}) }))} />
    );
    const gameRows = [
        emulates && <NavRow key="states" id="pm-states" icon="bi-floppy" label={t("play.states.title")} help={t("play.states.tile")} disabled={!(playing && extra.saves)}
            onOpen={() => openPanel("states")} />,
        emulates && <NavRow key="cheats" id="pm-cheats" icon="bi-braces" label={t("play.cheats.title")} help={t("play.cheats.tile")} disabled={!(playing && extra.cheats?.cheatsSupported)}
            onOpen={() => openPanel("cheats")} />,
        emulates && <NavRow key="disk" id="pm-disk" icon="bi-disc" label={t("play.disk.title")} help={t("play.disk.help")}
            value={disks.count > 1 ? t("play.disk.number", { number: disks.current + 1 }) : null} disabled={!playing || disks.count < 2} onOpen={() => openPanel("disk")} />,
        <NavRow key="info" id="pm-info" icon="bi-info-circle" label={t("play.info.title")} help={t(remotePlay ? "play.info.helpConsole" : "play.info.help")} onOpen={() => openPanel("info")} />,
    ].filter(Boolean);
    // LE RETOUR ET L'AVANCE RAPIDES, LEUR SECTION (le porteur, 2026-12-09 : « Si les switches pose problème alors autant les
    // mettre dans une section "Time travel" et laisser les 4 autres dans un section de liens ») : un groupe d'interrupteurs
    // est un formulaire, sans traits ; parmi les liens de « Jeu », ils les effaçaient tous.
    const timeTravelRows = [
        emulates && travelRow("pm-rewind", "rewind", "isRewinding", can("rewind") && travel?.rewindSupported, "isFastForwarding"),
        emulates && travelRow("pm-forward", "fastForward", "isFastForwarding", travel?.fastForwardSupported, "isRewinding"),
    ].filter(Boolean);
    // LA LUMIÈRE À L'OUVERTURE : prendre ou reprendre la manette quand c'est le geste à faire ; sinon, en rétro, les
    // sauvegardes d'état, et en streamex ou Remote Play, la vidéo (le porteur, 2026-12-09 : « il faut que sauvegarde rapide
    // soit auto focus quand je suis sur Rétrogaming […] Quand c'est streamex ou Remoteplay, ce serait sur vidéo » — son lien
    // est toujours là) ; à défaut le plein écran, la rotation, la manette, puis les informations du jeu (toujours là).
    const firstKey = (padTile?.primary && padTile.id) || (emulates ? playing && extra.saves && "pm-states" : "pm-picture-panel")
        || (can("fullscreen") && "pm-fullscreen") || (rotates && !watchOnly && "pm-rotate-right") || (!padAction.disabled && padAction.id) || "pm-info";
    // LES MESURES À L'ÉCRAN : les statistiques et la vue discrète s'excluent — un choix à trois cases le dit.
    const measures = switches.isResourceMonitoringVisible ? "panel" : switches.isCompactStatsVisible ? "compact" : "none";

    // Les entrées de chaque groupe et de chaque panneau, dans l'ordre ; un groupe sans entrée ne s'affiche pas.
    // LA MANETTE : seulement ce que touche le pouce de CET appareil, dont les sticks invisibles, la même ligne que dans
    // Réglages › Manettes. Le mode souris et le clavier sont des tuiles (`#881`).
    // LA MANETTE À L'ÉCRAN COUPÉE, SES RÉGLAGES RESTENT, GRISÉS (le porteur, 2026-11-24 : « on doit quand même voir les
    // autres paramètres qui sont liés à la manette […] au pire tu les mets en disabled mais jamais tu les caches ») —
    // SAUF L'OPACITÉ, qui reste active : elle règle aussi le pavé tactile resté seul (« ça concerne aussi le touchpad sur
    // l'écran quand la manette est cachée »), et la manette la retrouve (`lastName`, pad-opacity.js).
    // L'OPACITÉ EN DERNIER, APRÈS LES VIBRATIONS (le porteur, 2026-11-24 : « tu peux mettre le range opacité après le
    // switch de la vibration, en dernier dans la section ») ; le 2026-11-23 elle venait en premier.
    const padHidden = !switches.isControllerVisible;
    const pad = [
        !isWatching && <SwitchRow key="pad" id="pm-pad" label={t("play.pad.label")} texts="shownF" help={t("play.pad.help")} checked={Boolean(switches.isControllerVisible)}
            onChange={then((on) => set({ isControllerVisible: on }))} />,
        // LE PAVÉ TACTILE, À PART (le porteur, 2026-12-09) : la manette qui en a un (PS4, PS5) ; caché, il répond toujours
        // au doigt. Jamais grisé avec la manette coupée : il se montre seul à côté.
        !isWatching && hasTouchpad && <SwitchRow key="touchpad" id="pm-touchpad" label={t("play.touchpad.label")} texts="shown" help={t("play.touchpad.help")}
            checked={Boolean(switches.isTouchpadVisible)} onChange={then((on) => set({ isTouchpadVisible: on }))} />,
        // LE RETOUR TACTILE ET LES STICKS INVISIBLES, À LA MANETTE À L'ÉCRAN SEULE (`#945`) : pas sur l'écran de GameFlex OS.
        !isWatching && offersTouchControls() && <SwitchRow key="haptic" id="pm-haptic" label={t("play.haptic.label")} texts="enabled" help={t("play.haptic.help")}
            checked={device.hapticFeedback} disabled={padHidden} onChange={then(setHapticFeedback)} />,
        !isWatching && offersTouchControls() && <InvisibleSticksRow key="invisible-sticks" id="pm-invisible-sticks" disabled={padHidden} onChange={then(setInvisibleSticks)} />,
        !isWatching && session.consoleId === "ps1" && <SwitchRow key="dualshock" id="pm-dualshock" label={t("play.dualShock.label")} help={t("play.dualShock.help")}
            checked={switches.isDualShockController} onChange={then((on) => set({ isDualShockController: on }))} />,
        !watchOnly && <SwitchRow key="rumble" id="pm-rumble" label={t("play.rumble.label")} texts="enabled" help={t("play.rumble.help")} checked={device.rumble} onChange={then(setRumbleEnabled)} />,
        // L'OPACITÉ (#758) : celle de « Modifier la disposition », pour la disposition en jeu ; la manette la suit aussitôt.
        !isWatching && (padOpacity.name || padOpacity.lastName) && <PadOpacityRow key="opacity" id="pm-pad-opacity" value={padOpacity.opacity ?? DEFAULT_PAD_OPACITY} onChange={setPadOpacity} />,
    ].filter(Boolean);
    // LES JOUEURS (chantier 68 ; le porteur, 2026-11-19) : une ligne par manette de la console — son joueur (connecté, et
    // depuis quand), un joueur parti (« déconnecté », 30 s, PlayShell.jsx), le propriétaire absent (sa place l'attend ; le
    // décompte de l'arrêt quand plus personne ne joue), ou une place libre. UN COMPTE QUI NE JOUE PAS la demande : une
    // place tenue, la manette de ce joueur ; une place libre, rejoindre la partie — après confirmation.
    // DEMANDER UNE MANETTE : qui regarde, ou qui a une manette en attente (chantier 84 : la demande va à cette manette).
    const canAsk = !watchOnly && (isWatching || seats.waiting.length > 0) && !loan.canReturn;
    // LES MANETTES CONNECTÉES À CET APPAREIL (chantier 84 ; le porteur, 2026-11-26 : « une nouvelle section dans le menu
    // "Manettes connectées" qui va lister les manettes et quand on clique sur une manette ça demande si on veut rendre la
    // place […] à condition que la manette connectée soit aussi attribuée à un slot. Cette liste devient active que si
    // manettes connectées > 1 ») : chacune, son numéro et ce qu'elle tient — sa place, en attente, sans place, désactivée.
    // Aucune n'est prioritaire : la manette 1 peut rendre la sienne et laisser la 2 en jeu. MAIS UNE MANETTE NE REND QUE
    // SA PLACE (le porteur, 2026-12-02 : « le pad 1 peut déconnecter le pad 2 […] un bug ») : quand une manette parcourt
    // le menu, les lignes des autres sont grisées ; à la souris ou au doigt, l'appareil les rend toutes.
    // CHAQUE MANETTE OUVRE SON PANNEAU (`#893` ; le porteur, 2026-12-08 : « dans manettes connectée, avoir la possibilité
    // de remapper les boutons », puis « Dans le menu ») : rendre sa place, puis ses touches (PadPanel).
    const connectedPads = useDevicePads();
    const navPad = useSyncExternalStore(onNavigatingPad, navigatingPadIndex);
    const [mappedPad, setMappedPad] = useState(null);
    const describePad = (entry) => {
        const seat = entry.number ? seats.pads.find((one) => one.pad === entry.number)?.slotId : null;
        const state = !entry.enabled ? t("play.pads.off") : seat ? t("play.players.place", { slot: seat, max: padsMax || "?" })
            : seats.waiting.includes(entry.number) ? t("play.pads.waiting") : t("play.pads.free");

        return { seat, state, label: entry.number ? t("play.pads.pad", { number: entry.number }) : entry.name };
    };
    const padRows = connectedPads.length === 0 ? [<EmptyRow key="none" icon="bi-controller" text={t("play.pads.none")} />] : connectedPads.map((entry) => {
        const { state, label } = describePad(entry);

        return (
            <NavRow key={entry.key} id={`pm-pad-${entry.number || entry.key}`} icon="bi-controller" label={label} help={[entry.name, fact(t("facts.state"), state)]}
                disabled={navPad !== null && navPad !== entry.index} onOpen={() => {
                    setMappedPad(entry.key);
                    openPanel("padMap");
                }} />
        );
    });
    // Le panneau de la manette ouverte : rendre sa place (une manette parmi plusieurs, qui en tient une), après confirmation.
    const padPanel = (() => {
        const entry = connectedPads.find((one) => one.key === mappedPad);

        if (!entry) {
            return null;
        }
        const { seat, state, label } = describePad(entry);

        return {
            entry, state, label, releasable: connectedPads.length > 1 && Boolean(seat),
            release: () => ask({ title: t("play.pads.releaseTitle", { label }), message: t("play.pads.releaseMessage"), confirm: t("play.pads.release"),
                onConfirm: () => act(() => sessionSend({ type: "releaseslot", pad: entry.number })) }),
        };
    })();
    const padController = padControllerOf(session);
    const playerRows = !watchOnly ? playersRows({ players, roster, departed, consoleMax: consoleMaxPlayers, now, self, t, nameOf, canAsk, freeSlots, ask, askForPad,
        join: () => act(() => sessionSend({ type: "requestslot" })) }) : [];
    // LES INVITATIONS : faire venir quelqu'un. Reprendre ou rendre la manette prêtée est la ligne de la manette (Contrôle).
    const together = [
        // LE PARTAGE, dès que quelqu'un peut rejoindre : sans adresse sur le réseau, le lien pointerait vers le
        // localhost de qui le reçoit (`canInvite`). Copier OU envoyer, jamais les deux.
        canInvite() && invitesAccounts && !watchOnly && <NavRow key="invite" id="pm-invite" icon="bi-person-plus" label={t("play.invite.title")} help={t("play.invite.help")}
            onOpen={() => openPanel("invite")} />,
        canInvite() && (canShareLink()
            ? <NavRow key="send" id="pm-send" icon="bi-send" label={t("play.share.send")} help={t("play.share.sendHelp")} opens="action" onOpen={sendLink} />
            : <NavRow key="copy" id="pm-copy" icon="bi-link-45deg" label={t("play.share.copy")} help={t("play.share.copyHelp")} opens="action" onOpen={copyLink} />),
        // LE QR CODE DU MÊME LIEN, pour un téléphone à côté : l'ouvrir, c'est regarder la partie, puis la rejoindre s'il
        // reste une manette. Son panneau (`qr`) le montre en grand, seul : le lien se copie par sa propre ligne (le
        // porteur, 2026-11-14 : « Dans QR code pas besoin de mettre le lien. Car on l'a déjà dans copy the link »).
        canInvite() && <NavRow key="qr" id="pm-qr" icon="bi-qr-code" label={t("play.share.qr")} help={t("play.share.qrHelp")} onOpen={() => openPanel("qr")} />,
    ].filter(Boolean);
    // LA VOIX (chantier 71 ; le porteur, 2026-11-23 : « Le micro et le son des joueurs, c'est eux qui décident. Le micro
    // et le son des spectateurs, c'est le owner qui décide s'ils peuvent interagir ») : mon micro et entendre les autres,
    // à chacun ; la conversation ouverte aux spectateurs, au propriétaire seul. Chacun désactivé avec sa raison, dite
    // par la file : seul, conversation fermée aux spectateurs — et le micro sur une page non sécurisée. Pas pour le
    // spectateur sans compte : la file ne le connaît pas.
    const voiceYou = !watchOnly ? voice?.you : null;
    const voiceWhy = voiceYou && !voiceYou.usable ? t(`play.voice.why.${voiceYou.reason}`) : null;
    const voiceRows = voiceYou ? [
        <SwitchRow key="voice-mic" id="pm-voice-mic" label={t("play.voice.mic")} texts="open" help={t("play.voice.micHelp")}
            note={voiceWhy || (voice.microphone ? null : t("play.voice.why.insecure"))}
            checked={Boolean(voiceYou.mic)} disabled={!voiceYou.usable || !voice.microphone} onChange={then(voice.toggleMic)} />,
        <SwitchRow key="voice-hear" id="pm-voice-hear" label={t("play.voice.hear")} help={t("play.voice.hearHelp")} note={voiceWhy}
            checked={voice.hearing} disabled={!voiceYou.usable} onChange={then(voice.toggleHear)} />,
        isOwner && <SwitchRow key="voice-spectators" id="pm-voice-spectators" label={t("play.voice.spectators")} help={t("play.voice.spectatorsHelp")}
            note={voiceYou.canOpen ? null : t("play.voice.why.nobody")}
            checked={Boolean(voice.room?.spectators)} disabled={!voiceYou.canOpen} onChange={then(voice.toggleSpectators)} />,
    ].filter(Boolean) : [];
    // LE SON (le porteur, 2026-11-23 : « rajouter dans la section son, le son du jeu. C'est un switch qui n'est pas
    // grisé ») : le son du jeu, puis la voix.
    const sound = [
        can("pageAudio") && <SwitchRow key="sound" id="pm-sound" label={t("play.sound.label")} texts="open" help={t("play.sound.help")} checked={Boolean(switches.isSoundEnabled)}
            onChange={then((on) => set({ isSoundEnabled: on }))} />,
        ...voiceRows,
    ].filter(Boolean);
    const picture = [
        // LA VIDÉO (chantier 58) : toujours là (le porteur, 2026-11-16 : « Le second flux s'affiche toujours ») — une
        // partie qui n'a qu'un flux le dit dans son panneau.
        <NavRow key="video" id="pm-video" icon="bi-badge-hd" label={t("play.video.title")} help={t("play.video.short")} value={videoChoiceLabel(t, switches)} onOpen={() => openPanel("video")} />,
        // Le plein écran est une tuile (`#881`). L'ORIENTATION N'EST PLUS ICI (`#885` ; le porteur, 2026-12-07 : « Orientation
        // n'a plus lieu d'être dans menu > Vidéo ») : les tuiles de rotation la tournent, et le demi-écran se choisit dans
        // Réglages › Application, le même réglage.
        can("castToTv") && !watchOnly && switches.castApplicationId && <SwitchRow key="cast" id="pm-cast" label={t("play.cast.label")} help={t("play.cast.help")} checked={switches.isChromeCasting}
            onChange={then((on) => set({ isChromeCasting: on }))} />,
        !watchOnly && <ChoiceRow key="measures" id="pm-measures" label={t("play.stats.label")} help={t("play.stats.help")} value={measures}
            options={[["none", t("play.stats.none")], ["compact", t("play.stats.compact")], ["panel", t("play.stats.panel")]]}
            onChange={then((next) => set({ isResourceMonitoringVisible: next === "panel", isCompactStatsVisible: next === "compact" }))} />,
    ].filter(Boolean);
    // `after` : ce qui se lit sous les lignes d'un groupe (l'avis d'une orientation refusée).
    // CHAQUE GROUPE, SA DESCRIPTION ET SON SENS (chantier 81 ; le porteur, 2026-11-25 : « ces modifications s'appliquent aussi
    // côté front office, sur les panneaux latéraux comme le menu du streaming ») — `play.menuHelp.<clé>`, GROUP_SENSES.
    const group = (key, title, rows, after = null) => rows.length > 0 && (
        <Section key={key} title={title} help={t(`play.menuHelp.${key}`)} sense={GROUP_SENSES[key] || "modify"}><Rows>{rows}</Rows>{after}</Section>
    );
    // LES PANNEAUX DES RÉGLAGES DU FLUX : la vidéo, puis le son, avant la manette (le porteur, 2026-11-23 et 2026-11-30),
    // puis les manettes connectées (pas pour le spectateur sans compte).
    const streamPanels = {
        picture: { title: t("play.menu.picture"), rows: picture },
        sound: { title: t("play.menu.sound"), rows: sound },
        pad: { title: t("play.menu.controller"), rows: pad },
        pads: { title: t("play.pads.title"), rows: watchOnly ? [] : padRows },
    };

    return (
        <>
            <SidePanel label={input.title || session.title || t("play.menu.title")} firstKey={firstKey} onClose={closeMenu}>
                {/* LES NOTIFICATIONS DE LA PARTIE (chantier 68, Bell.jsx), en tête (`#891`) : les cinq dernières (RecentNotices ;
                    le porteur, 2026-11-25) ; une demande en attente se répond sur sa ligne. TOUJOURS LÀ, même vide (le porteur,
                    2026-11-19 : « fais comme sur la page d'accueil ») : sa ligne « Aucune notification. ». Pas pour le spectateur
                    sans compte. */}
                {notifications && !watchOnly && (
                    <Section title={t("play.notifications.title")} help={t("play.notifications.help")} sense="info">
                        <RecentNotices limit={5} notices={notifications.list.map((entry) => ({
                            key: entry.id, changedAt: entry.endedAt || entry.at, endedAt: entry.endedAt,
                            row: <NotificationRow entry={entry} nameOf={nameOf} answer={(yes) => act(() => notifications.answer(entry.id, yes))} />,
                        }))} />
                    </Section>
                )}
                {group("session", t("play.menu.session"), sessionRows)}
                {group("mouse", t("play.menu.mouse"), mouseRows)}
                {group("control", t("play.menu.control"), controlRows)}
                {/* LE JEU ET LE VOYAGE DANS LE TEMPS AVANT L'ÉCRAN (le porteur, 2026-12-09 : « jeu (et time travel) passe
                    avant écran ») : ce qu'on ouvre en partie, plus haut que ce qu'on règle une fois. */}
                {group(remotePlay ? "console" : "game", t(remotePlay ? "play.menu.console" : "play.menu.game"), gameRows)}
                {group("timeTravel", t("play.menu.timeTravel"), timeTravelRows)}
                {group("screen", t("play.menu.screen"), screenRows)}
                {/* LES RÉGLAGES DU FLUX (la vidéo, le son) ET LES ENTRÉES (la manette, les manettes connectées) : un lien par
                    panneau qui a des lignes. */}
                {Object.entries(PANEL_GROUPS).map(([key, keys]) => group(key, t(`play.menu.${key}`), keys.filter((panel) => streamPanels[panel].rows.length > 0).map((panel) => (
                    <NavRow key={panel} id={`pm-${panel}-panel`} icon={STREAM_ICONS[panel]} label={streamPanels[panel].title} help={t(`play.menuHelp.${panel}`)} onOpen={() => openPanel(panel)} />
                ))))}
                {group("players", t("play.players.title"), playerRows)}
                {group("together", t("play.menu.together"), together)}
            </SidePanel>

            {panels.filter((name) => SUBPANELS.includes(name)).map((name) => {
                switch (name) {
                    case "states":
                        return <SaveStates key={name} session={session} saves={extra.saves} context={context} onClose={closePanel} onDone={closeMenu} />;
                    case "disk":
                        return <DiskPanel key={name} disks={disks} change={extra.disks?.change} context={context} onChange={setDisks} onClose={closePanel} onDone={closeMenu} />;
                    case "cheats":
                        return <CheatsPanel key={name} session={session} cheats={extra.cheats} context={context} onClose={closePanel} onDone={closeMenu} />;
                    case "invite":
                        return <InvitePanel key={name} session={session} self={self} ask={ask} context={context} onClose={closePanel} />;
                    case "quit":
                        return <QuitPanel key={name} session={session} isWatching={isWatching} isOwner={isOwner} borrowing={Boolean(loan?.canReturn)} othersPlay={othersPlay}
                            store={quitStore} onQuit={onQuit} onClose={closePanel} />;
                    case "keyboard":
                        return <KeyboardPanel key={name} typeText={extra.keyboard?.typeText} context={context} onClose={closePanel} onDone={closeMenu} />;
                    case "video":
                        return <VideoPanel key={name} switches={switches} set={set} platform={session.platform} consoleId={session.consoleId}
                            resize={extra.resize} onClose={closePanel} onDone={closeMenu} />;
                    case "info":
                        return (
                            <SidePanel key={name} label={t("play.info.title")} onClose={closePanel}>
                                {remotePlay ? <ConsoleDetails session={session} hostName={hostName} />
                                    : <SessionDetails session={session} consoleName={consoleName} hostName={hostName} />}
                            </SidePanel>
                        );
                    case "padMap":
                        return padPanel ? <PadPanel key={name} {...padPanel} controllerName={padController} pcGame={machine === "pc"} context={context} onClose={closePanel} /> : null;
                    case "picture":
                    case "sound":
                    case "pad":
                    case "pads":
                        return (
                            <SidePanel key={name} label={streamPanels[name].title} onClose={closePanel}>
                                {group(name, streamPanels[name].title, streamPanels[name].rows, streamPanels[name].after)}
                            </SidePanel>
                        );
                    case "qr":
                        return (
                            <SidePanel key={name} label={t("play.share.qr")} onClose={closePanel}>
                                <Section title={t("play.share.qrTitle")} help={t("play.share.qrHelp")} sense="modify">
                                    <div className="bg-white rounded-4 p-3 mx-auto gf-qr">
                                        <img className="d-block w-100" src={qrImage(shareUrl)} alt={t("play.share.qr")} />
                                    </div>
                                </Section>
                            </SidePanel>
                        );
                    case "link":
                        return (
                            <SidePanel key={name} label={t("play.share.copyFailedTitle")} firstKey="pk-link-copy" onClose={closePanel}>
                                <Section title={t("invitations.linkTitle")} help={t("play.share.copyFailedMessage")} sense="modify">
                                    <Rows><CopyField id="pk-link" value={shareUrl} /></Rows>
                                </Section>
                            </SidePanel>
                        );
                    default:
                        return null;
                }
            })}
        </>
    );
}

// UNE MANETTE CONNECTÉE, DANS LA PARTIE (`#893`) : sa place (la rendre), puis ses touches — les lignes de Réglages ›
// Manettes (bricks/KeyMapping.jsx), pour la manette virtuelle de cette console. Une touche réglée vaut aussitôt dans la
// partie ; le menu ouvert, les boutons pressés pour l'écoute ne vont pas au jeu. Sur un jeu PC ou Steam, l'aide renvoie au
// préréglage pour ce que chaque bouton fait dans le jeu (une touche, un clic).
function PadPanel({ entry, state, label, releasable, release, controllerName, pcGame, context, onClose }) {
    const { t } = useTranslation();
    const device = { id: gamepadDeviceId(entry.gamepad), pad: entry.gamepad };
    const editor = useKeyMapping(device, controllerName || "default");
    const controller = CONTROLLER_PRESETS[controllerName]?.label || controllerName;

    return (
        <SidePanel label={label} onClose={onClose}>
            <Section title={t("gamepads.connected.padTitle")} help={t("play.pads.seatHelp")} sense="modify">
                <Rows>
                    <NavRow id="pp-release" icon="bi-box-arrow-left" label={t("play.pads.release")} help={[entry.name, fact(t("facts.state"), state)]} opens="confirm"
                        disabled={!releasable} onOpen={release} />
                </Rows>
            </Section>
            {/* Ses boutons partout (#104, #105), au-dessus de ses touches : la section de Réglages › Manettes. */}
            <PadButtonsSection id="pp-buttons" pad={entry.gamepad} />
            {controllerName && (
                <>
                    <Section title={t("gamepads.connected.mappingTitle")} help={t(pcGame ? "play.pads.mappingHelpPc" : "play.pads.mappingHelp", { controller })} sense="modify">
                        <KeyMappingRows editor={editor} device={device} controllerName={controllerName} />
                    </Section>
                    <DangerSection id="pp-reset" icon="bi-arrow-counterclockwise" label={t("gamepads.reset")} help={t("gamepads.resetHelp")} question={t("gamepads.resetConfirm")}
                        onConfirm={async () => {
                            editor.setMapping({});
                            const answer = await deleteKeyMapping(device.id, controllerName);
                            context.toast.open(answer.ok ? t("gamepads.resetDone") : answer.detail || t("gamepads.saveFailed"), { variant: answer.ok ? "success" : "error" });
                            answer.ok && editor.reload();
                        }} />
                </>
            )}
        </SidePanel>
    );
}

// LES INFORMATIONS DE LA PARTIE SONT CELLES DE LA FICHE DU JEU (le porteur, 2026-12-09 : « Le panneau Informations doit
// être là même que game Info. C'est ça le but de l'information. Et non pas mettre de choses qu'on sait déjà ») : la
// section « Détails » de l'engrenage d'un jeu (GameSettings.jsx), avec les mêmes faits — la console, la provenance, le
// moteur d'un jeu PC, le statut, la taille — et la même fiche (GameFacts). Le jeu se trouve parmi les jeux d'ici de la
// bibliothèque (loadHere : la bibliothèque et chaque disque, chaque copie sous son disque), à sa référence. Un jeu
// qu'on n'y trouve pas (celui d'un serveur fédéré) a pour provenance le serveur qui tient la partie (`hostName`).
// SES IMAGES EN TÊTE, comme sur la page du jeu des Réglages (le porteur, 2026-12-09, en recette : « il faut rajouter aussi
// le carousel [d'images] dans menu/information du jeu ») : le même carrousel (GameImages).
function SessionDetails({ session, consoleName, hostName }) {
    const { t } = useTranslation();
    const { loadHere, servers } = useData();
    const [rom, setRom] = useState(null);

    useEffect(() => {
        let cancelled = false;

        loadHere(session.consoleId).then((answer) => {
            if (!cancelled) {
                setRom((answer.copies || []).find((entry) => entry.reference === session.reference) || null);
            }
        });

        return () => {
            cancelled = true;
        };
    }, [loadHere, session.consoleId, session.reference]);
    const metadata = useGameMetadata(session.consoleId, session.reference, romSource(rom));
    const facts = rom
        ? {
            console: consoleName,
            origin: originView(rom, servers, t),
            engine: rom.engine ? t(`gear.engines.${rom.engine}`, { defaultValue: rom.engine }) : "",
            status: statusOf(rom) || "untested", statusNote: rom.status?.note || "", sizeBytes: rom.sizeBytes,
        }
        : { console: consoleName, origin: hostName };

    return (
        <>
            <GameImages consoleId={session.consoleId} reference={session.reference} game={romSource(rom)} />
            <Section title={t("details")} help={t("gameAdmin.sections.detailsHelp")} sense="info">
                <GameFacts facts={facts} metadata={metadata} sources={sourcesOf(metadata)} />
            </Section>
        </>
    );
}

// LES INFORMATIONS D'UNE PARTIE REMOTE PLAY : celles de la console (`#924`), les détails de son engrenage
// (RemoteDetails.jsx). La console se retrouve parmi celles que la page connaît (les siennes, puis celles des serveurs
// fédérés), à son identifiant de console : le kernel le pose en référence de la partie (`Reference` = `hostId`). Une
// console qu'on n'y trouve pas montre ce que la partie en dit : son type, et le serveur qui la tient (`hostName`).
function ConsoleDetails({ session, hostName }) {
    const { t } = useTranslation();
    const { devices } = useData();
    const device = (devices || []).find((entry) => entry.hostId === session.reference || entry.id === session.id);

    return device ? <RemoteDetails device={device} session={session} /> : (
        <Section title={t("details")} help={t("remoteplay.device.detailsHelp")} sense="info">
            <Rows>
                <InfoRow icon="bi-playstation" label={t("remoteplay.device.type")} value={String(session.consoleId || "").toUpperCase()} />
                <InfoRow icon="bi-hdd-network" label={t("game.origin")} value={hostName || t("rp.sourceHere")} />
            </Rows>
        </Section>
    );
}

// SAUVER OU CHARGER UN ÉTAT, et le dire dans un toast — écrit une fois, pour les sauvegardes du menu et pour les boutons
// d'une manette qui en font une sauvegarde ou un chargement rapides (#105, PlayShell.jsx). `saves` : celles de la partie
// (`input.extraProps.saves`).
export function saveStateNow(saves, slot, context, t) {
    saves.saveState(slot, (error) => context.toast.open(error || t("play.states.saved"), { variant: error ? "error" : undefined }));
}

export function loadStateNow(saves, slot, context, t) {
    saves.loadState(slot, (error, _info, answer) => {
        // Un état d'un autre cœur : le refus le dit (un état ne se charge que dans l'émulateur qui l'a écrit).
        const refused = answer?.code === "state-refused" ? t("play.states.refused", { core: answer.stateCore || answer.core || "" }) : null;
        context.toast.open(error ? (refused || error) : t("play.states.loaded"), { variant: error ? "error" : undefined });
    });
}

// LES SAUVEGARDES D'ÉTAT DE LA PARTIE : dix emplacements, le premier réservé à « sauvegarder en partant ».
// Chacun est une entrée (sa vignette, sa date) qui ouvre son panneau — aucun geste sur la ligne (bricks/) :
// sauver ici, ou écraser, charger, chaque remplacement confirmé sur place, et la suppression en bas. Sauver ou
// charger ferme le menu, pour qu'on voie le jeu repartir.
function SaveStates({ session, saves, context, onClose, onDone }) {
    const { t, i18n } = useTranslation();
    const confirmWith = useConfirm();
    const [slots, setSlots] = useState(null);
    const [open, setOpen] = useState(null);
    const refresh = () => listSaveSlots(session.consoleId, session.reference, "", playedHost()).then((answer) => setSlots(answer.ok ? answer.data || [] : []));

    useEffect(() => {
        refresh();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const when = (info) => (info?.exists && info.timestamp ? dateTime(info.timestamp, i18n.language) : t("play.states.empty"));
    const nameOf = (slot) => slotName(slot, t);
    const save = (slot) => {
        onDone();
        saveStateNow(saves, slot, context, t);
    };
    const load = (slot) => {
        onDone();
        loadStateNow(saves, slot, context, t);
    };
    // Le panneau d'un emplacement se referme : la lumière revient sur sa ligne.
    const closeSlot = (slot) => {
        setOpen(null);
        setTimeout(() => focusElement(document.querySelector(`.npanel [data-key="ps-slot-${slot}"]`), true), 0);
    };
    const remove = async (slot) => {
        const answer = await deleteSaveSlot(session.consoleId, session.reference, slot, "", playedHost());

        if (!answer.ok) {
            context.toast.open(t("play.states.deleteFailed"), { variant: "error" });

            return;
        }
        await refresh();
        closeSlot(slot);
    };
    const info = (slot) => (slots || []).find((entry) => entry.slot === slot);

    return (
        <>
            <SidePanel label={t("play.states.title")} onClose={onClose}>
                <Section title={t("saves.slotsTitle")} help={t("play.states.help")} sense="modify">
                    {slots === null ? <Note className="mt-0">{t("play.loading")}</Note> : (
                        <Rows>
                            {Array.from({ length: 10 }, (_, slot) => (
                                <NavRow key={slot} id={`ps-slot-${slot}`} label={nameOf(slot)}
                                    help={info(slot)?.exists && info(slot).timestamp ? fact(t("facts.date"), when(info(slot))) : when(info(slot))} onOpen={() => setOpen(slot)}
                                    lead={<SlotThumbnail session={session} slot={slot} info={info(slot)} />} />
                            ))}
                        </Rows>
                    )}
                </Section>
            </SidePanel>
            {open !== null && (
                <SidePanel key={open} label={nameOf(open)} subtitle={when(info(open))} firstKey={info(open)?.exists ? "ps-load-ask" : "ps-save"} onClose={() => closeSlot(open)}>
                    <Section title={t("saves.stateTitle")} help={t("play.states.slotHelp")} sense="info">
                        <SlotThumbnail session={session} slot={open} info={info(open)} />
                    </Section>
                    {/* Ses gestes en lignes, dans « Plus » (le porteur, 2026-11-13 : un geste orphelin est une ligne) ;
                        charger et écraser se confirment dans la fenêtre de Skeleton. Le premier emplacement s'écrit
                        seul, en quittant la partie : on n'y sauvegarde pas. */}
                    {(info(open)?.exists || open !== 0) && (
                        <Section title={t("more")} help={t("play.states.moreHelp")} sense="modify">
                            <Rows>
                                {info(open)?.exists && (
                                    <NavRow id="ps-load-ask" icon="bi-box-arrow-in-down" label={t("play.states.load")} help={t("play.states.loadConfirm")} opens="confirm"
                                        onOpen={() => confirmWith({ title: t("play.states.load"), message: t("play.states.loadConfirm"), onConfirm: () => load(open) })} />
                                )}
                                {open !== 0 && (info(open)?.exists
                                    ? <NavRow id="ps-save-ask" icon="bi-floppy" label={t("play.states.overwrite")} help={t("play.states.overwriteConfirm")} opens="confirm"
                                        onOpen={() => confirmWith({ title: t("play.states.overwrite"), message: t("play.states.overwriteConfirm"), onConfirm: () => save(open) })} />
                                    : <NavRow id="ps-save" icon="bi-floppy" label={t("play.states.save")} opens="action" onOpen={() => save(open)} />)}
                            </Rows>
                        </Section>
                    )}
                    {info(open)?.exists && <DangerSection id="ps-delete" label={t("play.states.delete")} question={t("play.states.deleteConfirm")} onConfirm={() => remove(open)} />}
                </SidePanel>
            )}
        </>
    );
}

// La vignette d'un emplacement, avec le jeton (la route le demande) — celui de l'hôte quand la partie vit
// chez un serveur fédéré (la page de jeu vise alors son adresse : libs/server-base.js).
function SlotThumbnail({ session, slot, info }) {
    const [url, setUrl] = useState(null);

    useEffect(() => {
        if (!info?.exists) {
            setUrl(null);

            return undefined;
        }
        let cancelled = false;
        let made = null;
        fetchStateScreenshot(session.consoleId, session.reference, slot, info.timestamp || "", playedHost())
            .then(({ blob }) => {
                if (!cancelled && blob) {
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
    }, [session.consoleId, session.reference, slot, info?.exists, info?.timestamp]);

    return (
        <span className="thumb ratio ratio-4x3 flex-shrink-0 rounded overflow-hidden bg-body-tertiary">
            {url ? <img src={url} alt=""
                className="object-fit-cover" /> : <span className="d-flex align-items-center justify-content-center text-body-tertiary"><i className="bi bi-camera"></i></span>}
        </span>
    );
}

// LE DISQUE INSÉRÉ : optimiste à l'affichage, puis recalé sur ce que l'hôte dit avoir monté.
function DiskPanel({ disks, change, context, onChange, onClose, onDone }) {
    const { t } = useTranslation();
    const choose = async (index) => {
        onChange({ ...disks, current: index });
        onDone();
        const state = await change(index);

        if (state?.error) {
            context.toast.open(t("play.disk.failed"), { variant: "error" });
        }
        if (state) {
            onChange({ count: state.count, current: state.current });
        }
    };

    return (
        <SidePanel label={t("play.disk.title")} firstKey={`pd-disk-${disks.current}`} onClose={onClose}>
            <Section title={t("play.disk.listTitle")} help={t("play.disk.listHelp")} sense="modify">
                <Rows>
                    <RadioRow id="pd-disk" help={t("play.disk.help")} value={disks.current} onChange={choose}
                        options={Array.from({ length: disks.count },
                            (_, index) => ({ value: index, icon: "bi-disc", label: t("play.disk.number", { number: index + 1 }), help: index === disks.current ? t("play.disk.inserted") : null }))} />
                </Rows>
            </Section>
        </SidePanel>
    );
}

// LES CODES DE TRICHE (`#884`, chantier 102) : ceux du dossier du jeu, `cheats/<console>/<jeu>/`, que tous les comptes
// voient, appliqués en direct par le moteur (`setCheats`). Un code ajouté ici va au fichier du compte (`<compte>.txt`) :
// c'est une entrée de la liste qui ouvre son panneau — l'activer, le modifier, le retirer (aucun geste sur la ligne :
// bricks/). Un code d'un autre fichier (la base de libretro, un autre compte) n'est qu'un interrupteur : seul son auteur
// le modifie. Aucun code ne s'allume tout seul ; ce que le compte allume est gardé pour lui (le porteur, 2026-12-08 :
// « les cheats code ne s'activer jamais seul. C'est l'utilisateur qui choisit »). UN LISTING, EN PREMIER (le porteur,
// 2026-12-09 : « tu n'as pas rajouter le listing dans la liste des cheats code. C'est un règle que tu n'as pas suivi. Car
// la il n'y a pas de pagination. Et autre règle aussi, le listing toujours en premier dans la page ») : ses codes
// d'abord, puis les autres — une base peut en avoir des centaines (725 pour Super Mario Bros.), ils n'enterrent pas les
// siens ; dix par page, une recherche au-delà d'une page. Puis « Télécharger » (CheatsSourceSection, son nombre dans le
// sous-titre de « Retélécharger », plus de ligne à lui), puis « Plus », toujours en dernier (le porteur, 2026-12-09 : « la
// section plus est toujours en dernier (c'est une règle) ») : un téléchargement
// fait relire son dossier à la partie, sans la redémarrer (la liste repart, `setcheats`, et revient avec les nouveaux
// codes).
// UN CODE SUR UNE LIGNE, BORNÉ (`#884`) : libs/cheats.js, avec la page d'un jeu des Réglages (`#902`).

// L'AJOUT D'UN CODE A SA PAGE (`#892` ; le porteur, 2026-12-08 : « il faut respecter la règle pas de formulaire avec le
// listing. Pour rajouter un nouveau cheat code ça doit être dans une page dédiée. ») : le panneau des codes est une liste,
// et sa section « Plus » ouvre ce panneau-ci, comme la ligne d'ajout du VPN ouvre le sien dans les Réglages (Vpn.jsx).
function CheatsPanel({ session, cheats, context, onClose, onDone }) {
    const { t } = useTranslation();
    const [entries, setEntries] = useState(cheats?.appliedCheats || []);
    const [open, setOpen] = useState(null);
    const [adding, setAdding] = useState(false);
    const [pending, setPending] = useState(false);
    const [page, setPage] = useState(1);
    // La liste part entière ; la réponse rend celle qui est appliquée (les codes sur une ligne). Refusée, la liste
    // d'avant revient, et le refus se dit sous le bouton du panneau qui l'a demandée (`refused`, `#917`), sinon en avis.
    const push = (next, done, refused) => {
        const before = entries;
        setEntries(next);
        setPending(true);
        cheats.setCheats(next, (error, applied) => {
            setPending(false);

            if (error) {
                setEntries(before);
                refused ? refused(error) : context.toast.open(error, { variant: "error" });

                return;
            }
            applied && setEntries(applied);
            done?.(applied || next);
        });
    };
    // La lumière sur une ligne du panneau des codes, une fois le panneau du dessus refermé et la liste redessinée (quelques
    // images au plus) ; à défaut, sur « Ajouter un code ».
    const focusRow = (key, tries = 10) => requestAnimationFrame(() => {
        const row = document.querySelector(`.npanel [data-key="${key}"]`);

        if (row || tries <= 0) {
            focusElement(row || document.querySelector('.npanel [data-key="pt-new"]'), true);

            return;
        }
        focusRow(key, tries - 1);
    });
    // Ses codes (ceux qu'il a ajoutés, ou qu'il vient d'ajouter), puis ceux des autres fichiers ; chacun garde son index.
    const ordered = (list) => {
        const indexed = list.map((entry, index) => ({ entry, index }));
        const mine = ({ entry }) => !entry.origin || entry.mine;

        return [...indexed.filter(mine), ...indexed.filter((item) => !mine(item))];
    };
    // D'où vient un code qui n'est pas du compte : la base de libretro, un serveur fédéré, ou le compte qui l'a ajouté
    // (libs/cheats.js). Le nom d'un serveur se lit dans mes serveurs, sauf pour une partie chez un serveur fédéré : ses
    // fichiers parlent de SON registre.
    const { servers } = useData();
    const originOf = (origin) => cheatOrigin(origin, t, playedHost() ? null : servers);
    const listed = useListSearch(ordered(entries), ({ entry }) => [entry.description, entry.code, entry.origin ? originOf(entry.origin) : ""].join(" "));
    // Ajouté, il rejoint ses codes, allumé ; le panneau d'ajout se referme, la recherche s'efface, la liste va à sa page et
    // la lumière sur lui. Un code que la liste a déjà (celui de la base) n'y est pas deux fois (cheats.ReadFolder) : la
    // lumière va sur celui-là, allumé.
    const add = (entry, refused) => {
        push([...entries, entry], (list) => {
            const index = list.findIndex((item) => item.code === entry.code);
            setAdding(false);
            listed.onSearch("");
            setPage(Math.floor(Math.max(0, ordered(list).findIndex((item) => item.index === index)) / 10) + 1);
            focusRow(`pt-cheat-${index}`);
        }, refused);
    };
    // Le panneau d'un code se referme : la lumière revient sur sa ligne, ou sur « Ajouter un code » s'il a été retiré.
    const closeEntry = (index) => {
        setOpen(null);
        focusRow(`pt-cheat-${index}`);
    };
    // La lumière, à l'ouverture, sur la première ligne de la liste, jamais sur un champ.
    const first = listed.found[0];
    // Un code du compte s'ouvre (son panneau : l'activer, le modifier, le retirer) ; celui d'un autre fichier n'est qu'un
    // interrupteur.
    const row = ({ entry, index }) => (!entry.origin || entry.mine
        ? <NavRow key={index} id={`pt-cheat-${index}`} icon={entry.enabled ? "bi-magic" : "bi-slash-circle"} label={entry.description || entry.code}
            help={[entry.description ? fact(t("play.cheats.code"), entry.code) : null, fact(t("facts.state"), t(entry.enabled ? "settings.switchOn" : "settings.switchOff"))]}
            onOpen={() => setOpen(index)} />
        : <SwitchRow key={index} id={`pt-cheat-${index}`} label={entry.description || entry.code} texts="enabled"
            help={[entry.description ? fact(t("play.cheats.code"), entry.code) : null, fact(t("play.cheats.origin"), originOf(entry.origin))]}
            checked={Boolean(entry.enabled)} onChange={(enabled) => push(entries.map((item, at) => (at === index ? { ...item, enabled } : item)))} />);

    return (
        <>
            <SidePanel label={t("play.cheats.title")} firstKey={first ? `pt-cheat-${first.index}` : "pt-new"} onClose={onClose}>
                <Section title={t("play.cheats.list")} help={t("play.cheats.listHelp")} sense="modify">
                    <Listing items={listed.found} search={listed.search} onSearch={listed.onSearch} placeholder={t("gameAdmin.cheatsSearch")} searchKey="pt-search"
                        found={t("play.cheats.found", { count: listed.found.length })} empty={t("play.cheats.none")} page={page} onPage={setPage} render={row} />
                </Section>
                <CheatsSourceSection consoleId={session.consoleId} reference={session.reference} host={playedHost()}
                    onMessage={(text, failed) => context.toast.open(text, { variant: failed ? "error" : "success" })} onDownloaded={() => push(entries)} />
                {/* « Ajouter un code » en dernier, « Plus » l'est toujours ; dix codes par page, la ligne reste à portée de la
                    manette (`#892`). */}
                <Section title={t("more")} help={t("play.cheats.moreHelp")} sense="modify">
                    <Rows>
                        <NavRow id="pt-new" icon="bi-plus-lg" label={t("play.cheats.addTitle")} help={t("play.cheats.help")} onOpen={() => setAdding(true)} />
                    </Rows>
                </Section>
            </SidePanel>
            {adding && <CheatAddPanel pending={pending} onAdd={add} onClose={() => {
                setAdding(false);
                focusRow("pt-new");
            }} />}
            {open !== null && entries[open] && (
                <CheatPanel key={open} entry={entries[open]} pending={pending} onClose={() => closeEntry(open)}
                    onSave={(next, refused) => push(entries.map((item, at) => (at === open ? next : item)), () => closeEntry(open), refused)}
                    onToggle={(enabled) => push(entries.map((item, at) => (at === open ? { ...item, enabled } : item)), onDone)}
                    onDelete={() => push(entries.filter((_, at) => at !== open), () => closeEntry(open))} />
            )}
        </>
    );
}

// AJOUTER UN CODE : son nom, son code, « Ajouter » — le seul formulaire du panneau (`#892`, `#850`).
function CheatAddPanel({ pending, onAdd, onClose }) {
    const { t } = useTranslation();
    const [values, setValues] = useState({ "pt-name": "", "pt-code": "" });
    const form = formContext(values, setValues, cheatRules(t, "pt-code"));
    // Ajouté, le panneau se referme ; refusé, la raison sous le bouton (`#917`).
    const reply = useFormReply(values);
    const add = (event) => {
        event.preventDefault();
        const code = cheatCode(values["pt-code"]);

        if (!code || Ruleset.hasFeedbacks(form)) {
            return;
        }
        reply.clear();
        onAdd({ code, enabled: true, description: (values["pt-name"] || "").trim() }, reply.failed);
    };

    return (
        <SidePanel label={t("play.cheats.addTitle")} onClose={onClose}>
            <Form props={{ onSubmit: add }}>
                <Section title={t("play.cheats.addTitle")} help={t("play.cheats.help")} sense="modify">
                    <Rows>
                        <TextRow id="pt-name" label={t("play.cheats.name")} context={form} props={{ placeholder: t("play.cheats.namePlaceholder") }} />
                        <TextRow id="pt-code" kind="longtext" label={t("play.cheats.code")} help={t("play.cheats.codeHelp")} context={form}
                            props={{ rows: 3, className: "font-monospace", placeholder: t("play.cheats.codePlaceholder") }} />
                    </Rows>
                </Section>
                <ButtonSection state={pending ? t("submit.state.pending") : !cheatCode(values["pt-code"]) ? t("submit.cheatAdd.idle") : Ruleset.hasFeedbacks(form) ? t("submit.state.broken")
                        : t("submit.cheatAdd.ready")} reply={reply.view}>
                    <FormButton id="pt-submit" label={t("play.cheats.add")} isReplaced={Boolean((values["pt-name"] || "").trim() || (values["pt-code"] || "").trim())} pending={pending}
                        disabled={!cheatCode(values["pt-code"]) || Boolean(Ruleset.hasFeedbacks(form))} />
                </ButtonSection>
            </Form>
        </SidePanel>
    );
}

// UN CODE DE TRICHE : l'activer sur place, modifier son code (son nom reste celui donné à l'ajout), le retirer.
function CheatPanel({ entry: cheat, pending, onClose, onSave, onToggle, onDelete }) {
    const { t } = useTranslation();
    const [values, setValues] = useState({ "pc-code": cheat.code });
    const form = formContext(values, setValues, cheatRules(t, "pc-code"));
    const reply = useFormReply(values);
    const save = (event) => {
        event.preventDefault();
        const code = cheatCode(values["pc-code"]);

        if (code && !Ruleset.hasFeedbacks(form)) {
            reply.clear();
            onSave({ ...cheat, code }, reply.failed);
        }
    };

    return (
        <SidePanel label={cheat.description || t("play.cheats.title")} firstKey="pc-enabled" onClose={onClose}>
            <Section title={t("play.cheats.usageTitle")} help={t("play.cheats.usageHelp")} sense="info">
                <Rows>
                    <SwitchRow id="pc-enabled" label={t("play.cheats.apply")} help={t("play.cheats.applyHelp")} checked={Boolean(cheat.enabled)} onChange={onToggle} />
                </Rows>
            </Section>
            <Form props={{ onSubmit: save }}>
                <Section title={t("play.cheats.code")} help={t("play.cheats.codeSectionHelp")} sense="modify">
                    <Rows>
                        <TextRow id="pc-code" kind="longtext" label={t("play.cheats.code")} help={t("play.cheats.codeHelp")} context={form}
                            props={{ rows: 3, className: "font-monospace" }} />
                    </Rows>
                </Section>
                <ButtonSection state={saveState(t, { changed: cheatCode(values["pc-code"]) !== cheat.code, broken: !cheatCode(values["pc-code"]) || Boolean(Ruleset.hasFeedbacks(form)), pending })}
                    reply={reply.view}>
                    <FormButton id="pc-save" label={t("play.cheats.update")} isReplaced={cheatCode(values["pc-code"]) !== cheat.code} pending={pending}
                        disabled={!cheatCode(values["pc-code"]) || Boolean(Ruleset.hasFeedbacks(form))} />
                </ButtonSection>
            </Form>
            <DangerSection id="pc-delete" label={t("play.cheats.delete")} question={t("play.cheats.deleteConfirm")} disabled={pending} onConfirm={onDelete} />
        </SidePanel>
    );
}

// DES PERSONNES À QUI DEMANDER LA MANETTE, OU À QUI LA PASSER — `people` se relit à chaque rendu : quelqu'un
// peut prendre ou lâcher une manette pendant que le panneau est ouvert. `picks` : ce que fait une ligne touchée (NavRow,
// `opens`) — demander part aussitôt, passer la manette se confirme.
// LE TEMPS QUI RESTE avant une échéance, « -HH:MM:SS ».
// Le délai d'une partie où plus personne ne joue (kernel, `unifiedIdleTimeout`) : passé, elle s'arrête.
const IDLE_STOP_MS = 5 * 60 * 1000;

function playersRows({ players, roster, departed, consoleMax, now, self, t, nameOf, canAsk, freeSlots, ask, askForPad, join }) {
    const max = roster.maxPlayers || consoleMax || players.length;
    const ownerAway = roster.owner && !players.some((player) => player.username === roster.owner);
    const idleEnd = roster.idleSince ? new Date(roster.idleSince).getTime() + IDLE_STOP_MS : 0;
    const rows = [];

    for (let slot = 1; slot <= max; slot += 1) {
        const held = players.find((player) => player.slot === slot);
        const gone = !held && departed.find((entry) => entry.slot === slot);
        const owned = !held && !gone && slot === 1 && ownerAway;
        // UN JOUEUR À PLUSIEURS MANETTES (chantier 84) : « Gino (Pad 2) ».
        const several = held && players.filter((player) => player.username === held.username).length > 1;
        const name = held ? (several ? t("play.pads.named", { name: nameOf(held.username), pad: held.pad }) : nameOf(held.username))
            : gone ? nameOf(gone.username) : owned ? nameOf(roster.owner) : t("play.players.nobody");
        const place = t("play.players.place", { slot, max });
        const seat = fact(t("facts.place"), place);
        const help = held ? [seat, fact(t("facts.state"), t("play.players.connected")), fact(t("play.info.duration"), formatDuration(held.joinedAt, now))]
            : gone ? [seat, fact(t("facts.state"), t("play.players.disconnected"))]
                : owned ? [seat, fact(t("facts.state"), t("play.players.disconnected")), idleEnd ? fact(t("facts.comeBack"), formatDuration(now, idleEnd)) : null]
                    : [seat, fact(t("facts.state"), t("play.players.free"))];
        const icon = held ? "bi-person-fill" : gone || owned ? "bi-person-dash" : "bi-controller";
        const askable = canAsk && held && held.username !== self && !held.lentTo;
        const joinable = canAsk && !held && !gone && !owned && freeSlots > 0;

        if (askable) {
            rows.push(<NavRow key={slot} id={`pm-player-${slot}`} icon={icon} label={name} help={help} opens="confirm"
                onOpen={() => ask({ title: t("play.players.askTitle"), message: t("play.players.askMessage", { name }), confirm: t("play.players.ask"),
                    onConfirm: () => askForPad(held.username, slot) })} />);
        } else if (joinable) {
            // Une place libre : « > » (le porteur, 2026-11-19 : « "?" quand c'est déjà pris par un joueur, et ">" quand
            // c'est un free slot ») ; elle se confirme quand même.
            rows.push(<NavRow key={slot} id={`pm-player-${slot}`} icon={icon} label={name} help={help} opens="page"
                onOpen={() => ask({ title: t("play.players.joinTitle"), message: t("play.players.joinMessage"), confirm: t("play.join"), onConfirm: join })} />);
        } else {
            rows.push(<InfoRow key={slot} icon={icon} label={name} value={help} />);
        }
    }

    return rows;
}

// UNE NOTIFICATION DU MENU : une demande en attente se touche (la confirmation : céder, ou garder) ; le reste se lit,
// une demande réglée avec son issue.
// Son sous-titre, quand il nomme quelqu'un, se lit à l'affichage (`subtitle(nameOf)`) : le nom affiché arrive parfois après
// la notification.
// PLUS DE « IL Y A 5 SECONDES » (le porteur, 2026-11-25 : « tu peux enlever le timer. Ça ne sert plus à rien ») : une
// notification finie part d'elle-même 1 min 30 après (RecentNotices).
const OUTCOME_TONES = { accepted: "success", refused: "danger", expired: "secondary" };

function NotificationRow({ entry, nameOf, answer }) {
    const { t } = useTranslation();
    const subtitle = typeof entry.subtitle === "function" ? entry.subtitle(nameOf) : entry.subtitle;

    // UNE DEMANDE EN ATTENTE SE RÉPOND SUR SA LIGNE (le porteur, 2026-11-25) : Ignorer, puis son geste.
    if (entry.asks && entry.state === "pending") {
        return (
            <RequestRow id={`pm-notification-${entry.id}`} label={entry.title} help={subtitle} acceptLabel={entry.confirm.confirmLabel}
                onIgnore={() => answer(false)} onAccept={() => answer(true)} />
        );
    }

    // RÉGLÉE, SON ISSUE EST UN ÉTAT : en pastille colorée, comme un statut (acceptée, refusée, sans réponse).
    return entry.asks
        ? <InfoRow icon="bi-controller" label={entry.title} value={t(`play.notifications.state.${entry.state}`)} pill={OUTCOME_TONES[entry.state] || "secondary"} help={subtitle} />
        : <InfoRow icon="bi-bell" label={entry.title} value={subtitle} />;
}

// INVITER UN MEMBRE : une notification (en direct s'il est connecté, en push sinon) qui ouvre la partie.
function InvitePanel({ session, self, ask, context, onClose }) {
    const { t } = useTranslation();
    const [members, setMembers] = useState(null);

    useEffect(() => {
        let cancelled = false;
        listMembers().then((answer) => !cancelled && setMembers(answer.ok ? answer.item?.members || [] : []));

        return () => {
            cancelled = true;
        };
    }, []);

    const invite = (member) => {
        const name = member.display_name || member.username;
        ask({
            title: t("play.invite.title"),
            message: t("play.invite.confirm", { name }),
            confirm: t("play.invite.send"),
            onConfirm: async () => {
                const answer = await sendInvite({ username: member.username, platform: session.platform, consoleId: session.consoleId, reference: session.reference,
                    title: splitTitle(session.title || "").main, sessionId: session.id });
                // Le toast dit si l'invité l'a reçue tout de suite (`deliveredLive`) ou s'il la recevra en notification
                // (#919 ; le porteur, 2026-12-09, réponse A).
                const live = answer.item?.deliveredLive !== false;
                const [text, variant] = !answer.ok ? ["failed", "error"] : live ? ["sent", "success"] : ["sentPush", "info"];
                context.toast.open(t(`play.invite.${text}`, { name }), { variant });
            },
        });
    };
    const visible = (members || []).filter((member) => member.username !== self);

    return (
        <SidePanel label={t("play.invite.title")} onClose={onClose}>
            <Section title={t("members.listTitle")} help={t("play.invite.help")} sense="modify">
            {members === null ? <Note className="mt-0">{t("play.loading")}</Note> : visible.length ? (
                <Rows>
                    {visible.map((member) => <NavRow key={member.username} id={`pi-${member.username}`} lead={<Avatar name={member.display_name || member.username} />}
                        label={member.display_name || member.username} help={member.username} opens="confirm" onOpen={() => invite(member)} />)}
                </Rows>
            ) : <EmptyState icon="bi-people" text={t("play.invite.none")} />}
            </Section>
        </SidePanel>
    );
}

// LE CLAVIER (#420) : un texte tapé dans le jeu lettre par lettre, puis Entrée ; le menu se ferme pour
// qu'on le voie arriver.
function KeyboardPanel({ typeText, context, onClose, onDone }) {
    const { t } = useTranslation();
    const [text, setText] = useState("");
    const send = () => {
        const typed = text;
        onDone();
        typeText(typed).then(({ missing }) => {
            if (missing.length) {
                context.toast.open(t("play.keyboard.missing", { characters: missing.join(" ") }), { variant: "warning" });
            }
        });
    };

    return (
        <SidePanel label={t("play.keyboard.title")} onClose={onClose}>

            <Form props={{ onSubmit: (event) => {
                event.preventDefault();
                text && send();
            } }}>
                <Section title={t("play.keyboard.text")} help={t("play.keyboard.help")} sense="modify">
                    <Rows>
                        <TextRow id="pk-text" label={t("play.keyboard.text")} help={t("play.keyboard.textHelp")} value={text} onChange={(value) => setText(value || "")}
                            props={{ id: "pk-text", autoCapitalize: "off", spellCheck: false }} />
                    </Rows>
                </Section>
                <ButtonSection state={text ? t("submit.keyboardSend.ready") : t("submit.keyboardSend.idle")}>
                    <FormButton id="pk-send" label={t("play.keyboard.send")} isReplaced={Boolean(text)} />
                </ButtonSection>
            </Form>
        </SidePanel>
    );
}

// LE FLUX DE CET ÉCRAN (chantiers 31 et 58) : automatique, ou l'un des flux de la partie — le sien, puis ses paliers,
// plus petits, à la même cadence. Les cartes d'option de Skeleton (RadioRow), chacune sa taille et sa cadence, lues dans
// le canal de contrôle (rien d'inventé ici). Une partie qui n'a qu'un flux le montre, coché, et dit pourquoi.
const streamLabel = (t, stream) => t("play.video.stream", { height: stream.height, fps: stream.fps });
// Le badge d'une carte suit la taille du flux, pas son rôle : HD à partir de 720p, SD en dessous.
const streamIcon = (stream) => (stream.height >= 720 ? "bi-badge-hd" : "bi-badge-sd");

// Le résumé de la ligne « Vidéo » du menu : « Automatique », ou le flux fixé.
function videoChoiceLabel(t, switches) {
    const streams = switches.videoStreams;
    if (streams.length === 1) {
        return streamLabel(t, streams[0]);
    }
    const fixed = streams[Number(switches.videoQuality)];

    return switches.videoQuality !== "auto" && fixed ? streamLabel(t, fixed) : t("play.video.auto");
}

// Pourquoi une partie n'a qu'un flux : déjà au plus petit (streamex), l'image encodée par la console (Remote Play),
// ou un type de partie sans paliers (le rétro, le téléphone).
const singleReason = (platform) => (platform === "streamex" ? "single" : platform === "remoteplay" ? "singleConsole" : "singleKind");

// LE TEST DE VITESSE, EN PARTIE AUSSI (#843 ; le porteur, 2026-12-08 : dans les réglages du flux et dans ce menu) : le
// même « Détecter le réseau » que les réglages du flux, vers le serveur de la partie (la page de jeu y adresse déjà ses
// requêtes, setStreamBase). Il montre la latence et le débit, puis choisit le plus grand flux de la partie que la mesure
// permet. Une partie qui n'a qu'un flux ne montre que les chiffres. Le flux en cours occupe une part du réseau pendant la
// mesure : le débit lu est ce qui reste à côté de lui.
const streamFitting = (streams, resolution) => {
    const height = parseInt(resolution, 10);
    const index = streams.findIndex((stream) => stream.height <= height);

    return index >= 0 ? index : streams.length - 1;
};

// LA TAILLE DU FLUX D'UNE PARTIE RÉTRO CHANGE EN PLEINE PARTIE (`#93` ; le porteur, 2026-12-08 : « Je n'avais pas la
// possibilité de baisser la qualité de l'image quand j'étais en 1080p@60 ça ne me proposait pas les résolutions plus
// basses », puis A) : un seul flux, que le propriétaire redimensionne (`resize`, déclaré par la partie : le téléphone ne
// le sait pas encore) ; les autres le reçoivent à la nouvelle taille. L'échelle est celle du lancement (streamOptionsOf).
function VideoPanel({ switches, set, platform, consoleId, resize, onClose, onDone }) {
    const { t, i18n } = useTranslation();
    const [probing, setProbing] = useState(false);
    // La dernière mesure, l'état du geste (`#844`, comme dans la fiche du jeu : probeState).
    const [measured, setMeasured] = useState(null);
    const streams = switches.videoStreams;
    const single = streams.length < 2;
    const resizes = single && Boolean(resize) && streams.length === 1;
    const sizeLabel = (resolution) => streamLabel(t, { height: parseInt(resolution, 10), fps: streams[0]?.fps });
    // La réussite et l'échec de la mesure, sous son bouton (`#917`), jusqu'au prochain choix du flux.
    const reply = useFormReply(switches.videoQuality);
    const detect = async () => {
        reply.clear();
        setProbing(true);

        try {
            const { latencyMs, throughputKbps, suggestion } = await probeNetworkAndSuggestPreset();
            const figures = { latency: formatLatency(latencyMs), throughput: formatRate(throughputKbps) };
            // Ce que la mesure a trouvé, une chose par puce, comme dans les réglages du flux (« en bullet points »).
            const found = [t("gear.probeLatency", figures), t("gear.probeThroughput", figures)];
            setMeasured(suggestion ? { ...figures, at: timeOf(new Date().toISOString(), i18n.language) } : { failed: t("gear.probeUnreachable") });

            if (!suggestion) {
                reply.warning(t("gear.probeUnreachable"));
            } else if (resizes) {
                resize(suggestion.resolution);
                reply.success(t("gear.probeDone"), [...found, t("play.video.probeStream", { stream: sizeLabel(suggestion.resolution) })]);
            } else if (single) {
                reply.success(t("gear.probeDone"), found);
            } else {
                const index = streamFitting(streams, suggestion.resolution);
                set({ videoQuality: String(index) });
                reply.success(t("gear.probeDone"), [...found, t("play.video.probeStream", { stream: streamLabel(t, streams[index]) })]);
            }
        } catch {
            setMeasured({ failed: t("gear.probeFailed") });
            reply.failed(t("gear.probeFailed"));
        }
        setProbing(false);
    };
    const options = resizes
        ? streamOptionsOf("resolution").map((resolution) => ({
            value: resolution,
            icon: streamIcon({ height: parseInt(resolution, 10) }),
            label: sizeLabel(resolution),
        }))
        : single
        ? streams.map((stream) => ({ value: "0", icon: streamIcon(stream), label: streamLabel(t, stream), help: t("play.video.hostHelp") }))
        : [
            { value: "auto", icon: "bi-magic", label: t("play.video.auto"), help: t("play.video.autoHelp") },
            ...streams.map((stream, index) => ({
                value: String(index),
                icon: streamIcon(stream),
                label: streamLabel(t, stream),
                help: t(index === 0 ? "play.video.hostHelp" : "play.video.tierHelp"),
            })),
        ];
    // LA RÉSOLUTION CHOISIE EST UN PLAFOND (#908) : un jeu rétro plus petit part à sa taille, et la carte cochée reste
    // celle qu'on a choisie (`ceiling`) ; « En ce moment » dit le flux tel qu'il part.
    const value = resizes ? `${streams[0].ceiling || streams[0].height}p` : single ? "0" : switches.videoQuality;
    const current = streams[switches.videoCurrent];

    return (
        <SidePanel label={t("play.video.title")} firstKey={`pv-quality-${Math.max(0, options.findIndex((option) => option.value === value))}`} onClose={onClose}>
            <Section title={t("play.video.streamTitle")} help={t("play.video.streamHelp")} sense="modify">
                <Rows>
                    {options.length > 0 && (
                        <RadioRow id="pv-quality" help={t(resizes ? "play.video.resizeHelp" : "play.video.short")} value={value} onChange={(next) => {
                            if (resizes) {
                                resize(next);
                            } else {
                                set({ videoQuality: next });
                            }
                            onDone();
                        }} options={options} disabled={single && !resizes} />
                    )}
                </Rows>
                {single && !resizes ? <Note>{t(`play.video.${singleReason(platform)}`)}</Note> : current && <Note>{t("play.video.now", { stream: streamLabel(t, current) })}</Note>}
            </Section>
            <ButtonSection state={probeState(t, probing, measured)} reply={reply.view}>
                <FormButton id="pv-probe" type="button" kind="other" isReplaced pending={probing} label={t("gear.autoDetect")} onClick={detect} />
            </ButtonSection>
            {/* LE FILTRE DE L'IMAGE D'UN JEU RÉTRO (#929) : le même choix que dans « Réglages du flux » de la console, gardé dans
                ce navigateur et appliqué tout de suite, sans relancer la partie. Après le bouton de mesure, qui ne le touche
                pas. */}
            {platform === "retrogaming" && (
                <Section title={t("play.video.pictureTitle")} help={t("play.video.pictureHelp")} sense="modify">
                    <Rows>
                        <PictureFilterRow id="pv-filter" value={switches.pictureFilter} onChange={(filter) => {
                            savePictureFilter(consoleId, filter);
                            set({ pictureFilter: filter });
                            onDone();
                        }} />
                    </Rows>
                </Section>
            )}
        </SidePanel>
    );
}

// QUITTER UNE PARTIE : UN PANNEAU DU MENU, PLUS UNE FENÊTRE (`#918` ; le porteur, 2026-12-09 : « le modal pour quitter
// une partie est trop gros quand on est en landscape sur certains téléphone. Ce que je propose c'est de faire passer
// "Éteindre la console/PC" en lien plutôt que modal », puis, dans l'issue #102, « bouton mais qui change d'état par
// rapport à l'option choisie : quitter et laisser tourner ou quitter et éteindre la console ») : le panneau défile, il
// tient sur un téléphone couché. Jamais trois boutons côte à côte (le porteur, 2026-11-14, chantier 53, P12 : « avoir les
// 3 boutons avant de quitter n'est pas ergonomique et c'est moche. On peut facilement cliquer sur l'autre bouton sans
// faire exprès. […] Et par défaut quitter et tuer la session car j'ai remarqué que beaucoup de gens ne tue pas la session
// après avoir quitté. ») ; LE SÉLECTEUR D'ALORS EST DEVENU DES INTERRUPTEURS (le porteur, 2026-12-09 : « Tu peux
// remplacer le selectbox par des switches : arrêter la partie en quittant, défaut checked si on est propriétaire et seul
// joueur, si pas seul joueur alors un chèque. Pareil pour le reste qui varie d'après la console ») :
//   - qui peut arrêter la partie (le propriétaire, qu'il joue ou qu'il regarde, `#885`) : « Arrêter la partie en
//     quittant », allumé quand il joue seul, éteint quand d'autres jouent ; « Mettre la partie en pause en quittant »
//     (un cœur seulement : une PS5 ou un conteneur streamex ne se gèlent pas) ; en Remote Play, « Mettre la console en
//     veille en quittant » à la place d'arrêter. Ils s'excluent : en allumer un éteint l'autre ; tous éteints, la partie
//     continue sans lui. Puis l'état à sauver en partant (rétro), et le bouton, qui porte ce qui est allumé : son nom, et
//     le rouge quand il arrête la partie ou endort la console ;
//   - qui ne peut pas l'arrêter (il regarde, il a emprunté une manette, il joue chez un autre) : sa seule issue, son état
//     et son bouton — ni sélecteur ni choix (`#918`, réponse 3 : « A », le même panneau pour tout le monde).
// Le retour arrière ouvre le menu sur ce panneau (PlayShell.jsx, `openQuit` ; réponse 2 : « A »).
// UNE CONSOLE REMOTE PLAY SE MET EN VEILLE en partant (chantier 69 ; le porteur, 2026-11-19 : « envoyer un signal d'arrêt
// à la console »). ELLE N'A PAS « ARRÊTER LA PARTIE » (le porteur, 2026-11-19 : « c'est exactement ce que fait "Mettre la
// console en veille et quitter" ») : son interrupteur est la veille ; éteint, on part en la laissant tourner.
// `quitChoices` : ce que la partie permet, le premier allumé par défaut quand on joue seul ; « leave » = tout éteint.
const quitChoices = (retro, remote = false) => (remote ? ["standby", "leave"] : ["kill", "leave", ...(retro ? ["pause"] : [])]);
const quitChoiceOf = (values, retro, remote = false) => (quitChoices(retro, remote).includes(values.onQuit) ? values.onQuit : quitChoices(retro, remote)[0]);

// Le choix vit dans `store` (PlayShell.jsx) : l'état à sauver y reste le temps de la page. `onQuit({ onQuit,
// saveStateOnQuit })` quitte (PlayShell.jsx, `quit`).
function QuitPanel({ session, isWatching, isOwner, borrowing, othersPlay, store, onQuit, onClose }) {
    const { t } = useTranslation();
    const values = useSyncExternalStore(store.subscribe, store.getSnapshot);
    const [pending, setPending] = useState(false);
    const canEnd = isOwner && !borrowing;
    const retro = (session.platform === "retrogaming" || session.platform === "device") && !isWatching;
    const remote = session.platform === "remoteplay";
    const kind = borrowing ? "return" : isWatching ? "watch" : "leave";
    // D'AUTRES JOUENT : rien d'allumé, la partie continuera (le porteur, 2026-11-19 : « ça permettra de ne pas couper tout
    // de suite la session des autres ») ; seul, arrêter (ou endormir la console) est allumé. À l'ouverture.
    useLayoutEffect(() => {
        if (canEnd) {
            store.setValues({ onQuit: othersPlay ? "leave" : quitChoices(retro, remote)[0] });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    const choice = quitChoiceOf(values, retro, remote);
    const leave = async () => {
        setPending(true);
        try {
            await onQuit({ ...store.getSnapshot(), onQuit: canEnd ? choice : kind });
        } finally {
            setPending(false);
        }
    };

    return (
        <SidePanel label={t("play.menu.quit")} onClose={onClose}>
            <Form props={{ onSubmit: (event) => {
                event.preventDefault();
                !pending && leave();
            } }}>
                {canEnd && (
                    <Section title={t("play.quit.section")} help={t("play.quit.sectionHelp")} sense="modify">
                        <Rows>
                            {quitChoices(retro, remote).filter((name) => name !== "leave").map((name) => (
                                <SwitchRow key={name} id={`pq-${name}`} label={t(`play.quit.switch.${name}`)} help={t(`play.quit.help.${name}`)} checked={choice === name}
                                    onChange={(on) => store.setValues({ onQuit: on ? name : "leave" })} />
                            ))}
                            {retro && <SwitchRow id="pq-save" label={t("play.quit.save")} help={t("play.quit.saveHelp")} checked={Boolean(values.saveStateOnQuit)}
                                onChange={(on) => store.setValues({ saveStateOnQuit: on })} />}
                        </Rows>
                    </Section>
                )}
                <ButtonSection state={t(`play.quit.help.${canEnd ? choice : kind}`)}>
                    <FormButton id="pq-submit" label={t(canEnd ? `play.quit.choice.${choice}` : `play.quit.confirm.${kind}`)} isReplaced pending={pending}
                        kind={canEnd && (choice === "kill" || choice === "standby") ? "danger" : "main"} />
                </ButtonSection>
            </Form>
        </SidePanel>
    );
}
