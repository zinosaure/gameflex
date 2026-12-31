import React, { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { subtitleLines, valueLine } from "../globals/subtitles.jsx";
import { cancelDownload, phaseCounts, phaseHasSize, phaseText } from "../libs/downloads.js";
import { fact, formatSize, sizeOrZero } from "../libs/format.js";
import { focusElement } from "../libs/input.js";
import { useButton } from "../libs/ui.js";
import { toast } from "../shell/Toasts.jsx";

// ANNULER UN TÉLÉCHARGEMENT EN COURS (le porteur, 2026-11-14, « 3. A »), OU LE RETIRER DE LA FILE (2026-11-16). Pas de
// question : annuler ne détruit rien de ce qui était là. La commande `download.cancel` part (cancelDownload,
// libs/downloads.js) ; le kernel arrête la copie, ou sort le jeu de la file, le sujet finit « annulé », et la ligne de la
// source redevient elle-même — l'avis le dit (downloadOutcome). Partie avec lui, elle rend la lumière à la ligne qui prend sa
// place. `id` : la clé du bouton qui le porte.
export function useDownloadCancel(running, id) {
    const { t } = useTranslation();
    const [pending, setPending] = useState(false);
    const touched = useRef(false);

    // Touchée, elle se grise le temps de la réponse, et un bouton grisé perd la lumière : on retient qu'elle l'avait.
    useLayoutEffect(() => {
        const pressed = document.querySelector(`[data-key="${id}"]`);
        const list = pressed?.closest(".gf-list");
        const place = list ? Array.from(list.children).indexOf(pressed.closest(".gf-list > *")) : -1;

        return () => {
            if (place >= 0 && (pressed === document.activeElement || (touched.current && document.activeElement === document.body))) {
                requestAnimationFrame(() => {
                    const next = list.isConnected ? list.children[Math.min(place, list.children.length - 1)] : null;
                    focusElement(next?.matches("[data-nav]") ? next : next?.querySelector("[data-nav]") || null, true);
                });
            }
        };
    }, [id]);

    const cancel = async () => {
        touched.current = document.activeElement?.dataset?.key === id;
        setPending(true);
        const answer = await cancelDownload(running);

        if (!answer.ok) {
            setPending(false);
            toast(answer.status === 404 ? t("downloads.alreadyOver") : answer.errorMessage || t("settings.actionFailed"), answer.status === 404 ? "info" : "danger");
        }
    };

    return { pending, cancel };
}

// UN TÉLÉCHARGEMENT, SA SEULE FORME, partout où il se voit (En direct, la page d'un jeu, d'un correctif, d'un émulateur ; le
// porteur, 2026-11-17 : « à droite le bouton annuler », « et pareil pour les téléchargements en attente ») : son nom, sa part
// dessous, son bouton « Annuler » (« Retirer de la file » pour un jeu qui attend) à droite, sa barre, puis son ÉTAPE et
// « reçu sur total » (« Téléchargement », « Vérification »… : libs/downloads.js). `help` remplace ce sous-titre.
const phaseLines = (entry, t) => {
    if (phaseCounts(entry)) {
        return [fact(t("facts.step"), t(phaseText(entry))), fact(t("facts.progress"), t("downloads.countOf", { done: entry.received, total: entry.total }))];
    }
    const received = sizeOrZero(entry.received);

    return [fact(t("facts.step"), t(phaseText(entry))), phaseHasSize(entry)
        ? fact(t("facts.progress"), entry.total ? t("consoles.receivedOf", { received, total: formatSize(entry.total) }) : t("consoles.received", { received })) : null];
};

// `onCancel` : un transfert que le navigateur mène lui-même (une sauvegarde d'un serveur fédéré, Saves.jsx) — la même
// ligne, son annulation à lui (le porteur, 2026-11-23 : « le download doit avoir la progression comme add to library »).
export function DownloadRow({ entry, id, label, help = null, onCancel = null }) {
    const { t } = useTranslation();
    const button = useButton();
    const queued = entry.state === "queued";
    const subtitle = help ?? (queued ? fact(t("facts.queue"), t("facts.position", { position: entry.position })) : phaseLines(entry, t));
    const { pending, cancel } = useDownloadCancel(entry, `${id}-cancel`);
    const percent = !queued && entry.total ? Math.min(100, Math.round((entry.received / entry.total) * 100)) : null;
    // Le téléchargement fini, on ne revient plus en arrière : la décompression et la fiche ne s'annulent pas (le porteur,
    // 2026-11-17 : « Il faut aussi grisé le bouton annuler après le téléchargement »). Un jeu qui change de disque (`move`,
    // `#1065`) s'annule jusqu'au bout : il reste où il était ; « Tout mettre à jour » (`update`) aussi : il s'arrête où il en est.
    const over = (!onCancel && !entry.downloadId) || (entry.phase && !["download", "move", "update"].includes(entry.phase));
    const cancelLabel = t(queued ? "downloads.dequeue" : "downloads.cancel");

    return (
        <div className="gf-row gf-download tone-green" data-key={id}>
            <span className="gf-row-text">
                <span className="gf-row-label">{label}</span>
                {percent !== null && valueLine(`${percent}\u00a0%`)}
            </span>
            {/* UNE SUPPRESSION (`kind: remove`) ne s'annule pas : un jeu à moitié effacé ne servirait plus. */}
            {entry.kind === "remove" ? <span></span> : (
                <button type="button" className={button("other")} data-nav data-key={`${id}-cancel`} aria-label={cancelLabel} title={cancelLabel} disabled={(pending && !onCancel) || over}
                    onClick={onCancel || cancel}>{t("settings.cancel")}</button>
            )}
            {!queued && (
                <span className={`gf-progress ${percent === null ? "gf-unknown" : ""}`} style={{ "--v": percent === null ? undefined : `${percent}%` }} role="progressbar"
                    aria-label={typeof label === "string" ? label : undefined} aria-valuenow={percent ?? undefined} aria-valuemin="0" aria-valuemax="100"></span>
            )}
            {subtitleLines(subtitle)}
        </div>
    );
}
