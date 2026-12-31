import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useButton } from "../libs/ui.js";
import { EmptyRow } from "./EmptyRow.jsx";
import { RowText } from "./RowText.jsx";
import { Rows } from "./Rows.jsx";

// LES DERNIÈRES NOTIFICATIONS (le porteur, 2026-11-25 : « Ce ne sera pas du listing classique. Ce qu'on va avoir c'est
// les dernières notifications. Par exemple pour l'accueil on va voir les 10 dernières et dans le menu du streaming les 5
// dernières » ; « Je te conseillerais de créer un composant que pour ça au lieu d'utiliser le composant listing ») —
// écrites ICI une fois, pour l'accueil (En direct) et le menu d'une partie :
//   - une notification ENCORE EN COURS (un téléchargement qui tourne, une demande sans réponse) reste là ;
//   - une notification FINIE (le téléchargement « terminé », la demande répondue ou restée sans réponse, quelqu'un qui a
//     rejoint la partie) part d'elle-même 1 min 30 après (« les éléments vont disparaître d'eux-mêmes après 1m30 après
//     leur interaction ») — une minuterie jusqu'à la prochaine échéance, aucune cadence ;
//   - au-delà de la limite (`limit`), ce sont toujours les dernières changées qui restent : ni pagination, ni recherche.
// `notices` : `[{ key, changedAt, endedAt, row }]` — `changedAt`, la dernière modification (ms) ; `endedAt`, la fin de
// son interaction (ms ; `null` tant qu'elle est en cours) ; `row`, sa ligne (ItemRow, DownloadRow, RequestRow).
export const NOTICE_LINGER_MS = 90 * 1000;

export function RecentNotices({ notices, limit, empty = null }) {
    const { t } = useTranslation();
    const [now, setNow] = useState(() => Date.now());
    const alive = notices.filter((notice) => !notice.endedAt || notice.endedAt + NOTICE_LINGER_MS > now);
    const next = Math.min(...alive.filter((notice) => notice.endedAt).map((notice) => notice.endedAt + NOTICE_LINGER_MS));

    // La prochaine qui part : une minuterie jusqu'à son heure, refaite quand la liste change.
    useEffect(() => {
        if (!Number.isFinite(next)) {
            return undefined;
        }
        const timer = setTimeout(() => setNow(Date.now()), Math.max(0, next - Date.now()) + 20);

        return () => clearTimeout(timer);
    }, [next]);

    const shown = [...alive].sort((left, right) => right.changedAt - left.changedAt).slice(0, limit);

    return (
        <Rows>
            {shown.length ? shown.map((notice) => <React.Fragment key={notice.key}>{notice.row}</React.Fragment>)
                : <EmptyRow icon="bi-bell" text={empty || t("notifications.none")} />}
        </Rows>
    );
}

// UNE DEMANDE, RÉPONDUE SUR PLACE (le porteur, 2026-11-25 : « Les boutons seront affichés directement dans la
// notification ») : son titre, son sous-titre, puis ses deux boutons côte à côte — ignorer d'abord, accepter ensuite —, à sa
// droite, ou dessous quand la place manque.
export function RequestRow({ id, lead = null, label, help = null, acceptLabel, ignoreLabel = null, onAccept, onIgnore }) {
    const { t } = useTranslation();
    const button = useButton();

    return (
        <div className="gf-row gf-request">
            {lead}
            <RowText label={label} help={help} />
            <span className="gf-row-actions">
                <button type="button" className={button("other")} data-nav data-key={`${id}-ignore`} onClick={onIgnore}>{ignoreLabel || t("notifications.ignore")}</button>
                <button type="button" className={button("main")} data-nav data-key={`${id}-accept`} onClick={onAccept}>{acceptLabel}</button>
            </span>
        </div>
    );
}
