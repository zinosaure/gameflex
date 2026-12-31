import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Avatar } from "../../../bricks/Avatar.jsx";
import { CopyField } from "../../../bricks/CopyField.jsx";
import { EmptyState } from "../../../bricks/EmptyState.jsx";
import NavRow from "../../../bricks/NavRow.jsx";
import { Note } from "../../../bricks/Note.jsx";
import { PersonRow } from "../../../bricks/PersonRow.jsx";
import { QrCode } from "../../../bricks/QrCode.jsx";
import { Rows } from "../../../bricks/Rows.jsx";
import { Sign } from "../../../bricks/Sign.jsx";
import { listMembers, sendInvite } from "../../../libs/api.js";
import { capabilities } from "../../../libs/capabilities.js";
import { fact, formatDuration } from "../../../libs/format.js";
import { canInvite } from "../../../libs/server-base.js";
import { canShareLink, copyTextToClipboard, shareLink } from "../../../libs/share-link.js";
import { splitTitle } from "../../../libs/visuals.js";
import { useMenuNav } from "./Frame.jsx";
import { usePlayMenu } from "./shared.js";

// Le délai d'une partie où plus personne ne joue (kernel, `unifiedIdleTimeout`) : passé, elle s'arrête.
const IDLE_STOP_MS = 5 * 60 * 1000;

// LES JOUEURS, PUIS CE QUI FAIT VENIR QUELQU'UN (chantier 68 ; le porteur, 2026-11-19) : une ligne par manette de la console — son joueur
// et depuis quand, un joueur parti (« déconnecté », 30 s, PlayShell.jsx), le propriétaire absent (sa place l'attend ; le décompte
// de l'arrêt quand plus personne ne joue), ou une place libre. UN COMPTE QUI NE JOUE PAS la demande : une place tenue, la manette
// de ce joueur ; une place libre, rejoindre la partie — après confirmation. LA MANETTE NE CHANGE DE MAINS QU'APRÈS UNE DEMANDE
// (chantier 69), à laquelle son joueur répond dans « Manettes », ou sur la bande qui passe devant son jeu.
export function PlayersPage() {
    const { t } = useTranslation();
    const nav = useMenuNav();
    const { watchOnly, context, session, shareUrl, act, close } = usePlayMenu();
    const copyLink = async () => {
        if (await copyTextToClipboard(shareUrl)) {
            act(() => context.toast.open(t("play.share.copied"), { variant: "success" }));

            return;
        }
        // Le presse-papiers est refusé (une origine http) : le lien à copier à la main.
        nav.open("link");
    };
    // ENVOYER LE LIEN : la feuille de partage de l'appareil ; quand elle ne s'ouvre pas, le lien se copie (ou se montre à copier) au
    // lieu de ne rien faire.
    const sendLink = async () => {
        const outcome = await shareLink({ url: shareUrl, title: session.title || t("play.menu.title"), text: t("play.share.copyHelp") });

        if (outcome === "failed") {
            await copyLink();

            return;
        }
        close();
    };

    return (
        <Rows>
            {!watchOnly && <PlayerRows />}
            {/* LE PARTAGE, dès que quelqu'un peut rejoindre : sans adresse sur le réseau, le lien pointerait vers le localhost de qui
                le reçoit (`canInvite`). Copier OU envoyer, jamais les deux. */}
            {canInvite() && (canShareLink()
                ? <NavRow id="pm-send" label={t("play.share.send")} help={t("play.share.copyHelp")} opens="action" icon="bi-share" onOpen={sendLink} />
                : <NavRow id="pm-copy" label={t("play.share.copy")} help={t("play.share.copyHelp")} opens="action" icon="bi-copy" onOpen={copyLink} />)}
            {canInvite() && capabilities().invites === "accounts" && !watchOnly && <NavRow id="pm-invite" label={t("play.invite.title")} onOpen={() => nav.open("invite")} />}
            {canInvite() && <NavRow id="pm-qr" label={t("play.share.qr")} onOpen={() => nav.open("qr")} />}
        </Rows>
    );
}

function PlayerRows() {
    const { t } = useTranslation();
    const { players, roster, departed, padsMax, now, self, nameOf, canAsk, freeSlots, ask, askForPad, act, sessionSend } = usePlayMenu();
    const max = padsMax || players.length;
    const ownerAway = roster.owner && !players.some((player) => player.username === roster.owner);
    const idleEnd = roster.idleSince ? new Date(roster.idleSince).getTime() + IDLE_STOP_MS : 0;
    const rows = [];

    for (let slot = 1; slot <= max; slot += 1) {
        const held = players.find((player) => player.slot === slot);
        const gone = !held && departed.find((entry) => entry.slot === slot);
        const owned = !held && !gone && slot === 1 && ownerAway;
        const username = held?.username || gone?.username || (owned ? roster.owner : "");
        // UN JOUEUR À PLUSIEURS MANETTES (chantier 84) : « Gino (Pad 2) ».
        const several = held && players.filter((player) => player.username === held.username).length > 1;
        const name = !username ? t("play.players.free") : several ? t("play.pads.named", { name: nameOf(username), pad: held.pad }) : nameOf(username);
        const seat = t("play.players.pad", { slot });
        const help = held ? fact(t("play.info.duration"), formatDuration(held.joinedAt, now))
            : gone ? t("play.players.disconnected")
                : owned ? [t("play.players.disconnected"), idleEnd ? fact(t("facts.comeBack"), formatDuration(now, idleEnd)) : null] : null;
        const lead = username ? <Avatar name={nameOf(username)} /> : <Sign icon="bi-controller" />;

        if (canAsk && held && held.username !== self && !held.lentTo) {
            rows.push(<NavRow key={slot} id={`pm-player-${slot}`} lead={lead} label={name} value={seat} help={t("play.players.askHelp")} opens="confirm"
                onOpen={() => ask({ title: t("play.players.askTitle"), message: t("play.players.askMessage", { name }), confirmLabel: t("play.players.ask"),
                    onConfirm: () => askForPad(held.username, slot) })} />);
        } else if (canAsk && !username && freeSlots > 0) {
            rows.push(<NavRow key={slot} id={`pm-player-${slot}`} lead={lead} label={name} value={seat} help={t("play.players.joinHelp")} opens="confirm"
                onOpen={() => ask({ title: t("play.players.joinTitle"), message: t("play.players.joinMessage"), confirmLabel: t("play.join"),
                    onConfirm: () => act(() => sessionSend({ type: "requestslot" })) })} />);
        } else {
            rows.push(<PersonRow key={slot} name={username ? nameOf(username) : ""} label={name} value={seat} help={help} />);
        }
    }

    return rows;
}

// INVITER UN MEMBRE : une notification (en direct s'il est connecté, en push sinon) qui ouvre la partie, APRÈS CONFIRMATION : elle sonne chez
// quelqu'un d'autre, et ne se reprend pas (`#1084` ; le porteur, 2026-12-30 : « Oui »). Le menu reste : on en invite souvent plusieurs.
export function InvitePage() {
    const { t } = useTranslation();
    const { session, self, context, ask } = usePlayMenu();
    const [members, setMembers] = useState(null);
    const [invited, setInvited] = useState([]);

    useEffect(() => {
        let cancelled = false;
        listMembers().then((answer) => !cancelled && setMembers(answer.ok ? answer.item?.members || [] : []));

        return () => {
            cancelled = true;
        };
    }, []);

    const invite = async (member, name) => {
        setInvited((list) => [...list, member.username]);
        const answer = await sendInvite({ username: member.username, platform: session.platform, consoleId: session.consoleId, reference: session.reference,
            title: splitTitle(session.title || "").main, sessionId: session.id });
        // L'avis dit si l'invité l'a reçue tout de suite (`deliveredLive`) ou s'il la recevra en notification (#919 ; le porteur,
        // 2026-12-09, réponse A).
        const live = answer.item?.deliveredLive !== false;
        const [text, variant] = !answer.ok ? ["failed", "error"] : live ? ["sent", "success"] : ["sentPush", "info"];
        context.toast.open(t(`play.invite.${text}`, { name }), { variant });

        if (!answer.ok) {
            setInvited((list) => list.filter((username) => username !== member.username));
        }
    };
    const visible = (members || []).filter((member) => member.username !== self);

    if (members === null) {
        return <Note>{t("play.loading")}</Note>;
    }

    return visible.length ? (
        <Rows>
            {visible.map((member) => {
                const name = member.display_name || member.username;
                const done = invited.includes(member.username);

                return <NavRow key={member.username} id={`pi-${member.username}`} lead={<Avatar name={name} />} label={name} value={done ? t("play.invite.done") : null}
                    opens="confirm" disabled={done}
                    onOpen={() => ask({ title: t("play.invite.askTitle", { name }), message: t("play.invite.askMessage"), confirmLabel: t("play.invite.send"),
                        onConfirm: () => invite(member, name) })} />;
            })}
        </Rows>
    ) : <EmptyState icon="bi-people" text={t("play.invite.none")} />;
}

// LE QR CODE DU MÊME LIEN, pour un téléphone à côté : l'ouvrir, c'est regarder la partie, puis la rejoindre s'il reste une manette. Seul :
// le lien se copie par sa propre ligne (le porteur, 2026-11-14 : « Dans QR code pas besoin de mettre le lien »).
export function QrPage() {
    const { t } = useTranslation();
    const { shareUrl } = usePlayMenu();

    return (
        <>
            <p className="gf-help m-0">{t("play.share.qrHelp")}</p>
            <QrCode value={shareUrl} alt={t("play.share.qr")} />
        </>
    );
}

export function LinkPage() {
    const { t } = useTranslation();
    const { shareUrl } = usePlayMenu();

    return <Rows><CopyField id="pk-link" label={t("invitations.linkTitle")} help={t("play.share.copyFailedMessage")} value={shareUrl} /></Rows>;
}
