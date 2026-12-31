import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Avatar } from "../../bricks/Avatar.jsx";
import { playedHost } from "../../libs/api.js";
import { useNames } from "../../libs/display-names.js";
import { useButton } from "../../libs/ui.js";
import { openToast } from "../../shell/Toasts.jsx";

// CE QUI PASSE DEVANT UN JEU TIENT EN UNE BANDE, en haut de son image : le reste reste visible (la charte des bandes, 2026-12-29). Une
// seule à la fois, ce qui presse d'abord :
//   - « TOUJOURS LÀ ? », et le temps qui reste avant de perdre la manette ;
//   - UNE DEMANDE DE MANETTE (chantier 68) : garder, ou prêter — le temps qu'elle vaut. À la manette, elle se répond dans le menu, en
//     première ligne des « Manettes » ; l'icône porte son nombre ;
//   - UNE COUPURE : ce que la page attend, au lieu d'un voile au milieu de l'écran.
// CE QUI PARLE DES AUTRES (une arrivée, un départ, la réponse à ma demande) est un avis, qui repart de lui-même. Les demandes et ces
// avis font sonner la cloche, si le son de la partie est ouvert.

// LE SON DE LA CLOCHE : deux notes synthétisées par la page, aucun fichier à servir.
let audio = null;
function chime() {
    try {
        audio = audio || new (window.AudioContext || window.webkitAudioContext)();
        const start = audio.currentTime;

        [1318.5, 1760].forEach((frequency, index) => {
            const at = start + index * 0.14;
            const tone = audio.createOscillator();
            const gain = audio.createGain();
            tone.type = "sine";
            tone.frequency.value = frequency;
            gain.gain.setValueAtTime(0.0001, at);
            gain.gain.exponentialRampToValueAtTime(0.2, at + 0.01);
            gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.9);
            tone.connect(gain).connect(audio.destination);
            tone.start(at);
            tone.stop(at + 1);
        });
    } catch {
        // Pas de son (un navigateur qui le refuse) : ce qui arrive se voit quand même.
    }
}

// UNE PHRASE QUI NOMME QUELQU'UN : son nom affiché arrive parfois après elle (libs/display-names.js) ; elle se redit alors.
function Told({ username, say }) {
    const names = useNames(username ? [username] : [], playedHost());

    return say(names[username] || username);
}

// `soundRef` : le son de la partie est-il ouvert (une référence : la page la tient à jour après avoir lu ses réglages). Rend :
//   - `tell(phrase, { username, tone })` : un avis ; `phrase` est un texte, ou une fonction du nom de `username` ;
//   - `ask(demande)` : { from, band, confirm, expiresAt, onConfirm, onCancel, onExpire } ; rend son numéro. `answer(id, oui)` y répond,
//     `drop(id)` la retire (le demandeur est parti). Sans réponse à son échéance, `onExpire` la règle (garder ma place) ;
//   - `requests` : celles qui attendent, la plus ancienne d'abord.
export function useGameNotifications(soundRef) {
    const [requests, setRequests] = useState([]);
    const seq = useRef(0);
    const latest = useRef(requests);
    latest.current = requests;
    const ring = useCallback(() => soundRef.current !== false && chime(), [soundRef]);

    const tell = useCallback((phrase, { username = "", tone = "" } = {}) => {
        openToast(typeof phrase === "function" ? <Told username={username} say={phrase} /> : phrase, { tone });
        ring();
    }, [ring]);
    const ask = useCallback((request) => {
        seq.current += 1;
        const id = seq.current;
        setRequests((list) => [...list, { id, ...request }]);
        ring();

        return id;
    }, [ring]);
    const drop = useCallback((id) => setRequests((list) => list.filter((entry) => entry.id !== id)), []);
    const answer = useCallback((id, yes) => {
        const request = latest.current.find((entry) => entry.id === id);

        if (request) {
            drop(id);
            (yes ? request.onConfirm : request.onCancel)?.();
        }
    }, [drop]);

    // L'ÉCHÉANCE D'UNE DEMANDE : une minuterie chacune, aucune cadence.
    const pending = requests.map((entry) => `${entry.id}:${entry.expiresAt}`).join(",");
    useEffect(() => {
        const timers = latest.current.map((entry) => setTimeout(() => {
            drop(entry.id);
            entry.onExpire?.();
        }, Math.max(0, entry.expiresAt - Date.now())));

        return () => timers.forEach(clearTimeout);
    }, [pending, drop]);

    return useMemo(() => ({ requests, tell, ask, answer, drop }), [requests, tell, ask, answer, drop]);
}

function Band({ tone, lead, title, help = null, children }) {
    return (
        <div className={`play-band tone-${tone}`} role="status">
            {lead}
            <div className="play-band-text"><b>{title}</b>{help && <small>{help}</small>}</div>
            {children && <div className="gf-row-actions">{children}</div>}
        </div>
    );
}

// Les secondes qui restent.
function Countdown({ until }) {
    const [now, setNow] = useState(Date.now());

    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 250);

        return () => clearInterval(timer);
    }, []);

    return <span className="play-band-count">{Math.max(0, Math.ceil((until - now) / 1000))}</span>;
}

// `afk` : `{ until }`, la question ; `{ lost: true }`, la manette perdue ; `onAfk(oui)`. `phase` : ce que la page attend (PlayShell.jsx,
// sessionPhase) ; « live », rien. `onlyAfk` : le menu est ouvert, les demandes s'y répondent.
export function GameBands({ notifications, nameOf, afk, onAfk, phase, onlyAfk = false }) {
    const { t } = useTranslation();
    const button = useButton();
    const request = notifications.requests[0];

    if (afk) {
        return afk.lost ? (
            <Band tone="slate" title={t("play.afkLostTitle")} help={t("play.afkLostHelp")}>
                <button type="button" className={button("other")} data-key="pb-close" onClick={() => onAfk(false)}>{t("play.dismiss")}</button>
                <button type="button" className={button("main")} data-key="pb-join" onClick={() => onAfk(true)}>{t("play.join")}</button>
            </Band>
        ) : (
            <Band tone="amber" lead={<Countdown until={afk.until} />} title={t("play.afkTitle")} help={t("play.afkHelp")}>
                <button type="button" className={button("main")} data-key="pb-here" onClick={() => onAfk(true)}>{t("play.afkHere")}</button>
            </Band>
        );
    }
    if (onlyAfk) {
        return null;
    }
    if (request) {
        return (
            <Band tone="sky" lead={<Avatar name={nameOf(request.from)} />} title={request.band.title(nameOf)} help={request.band.help}>
                <button type="button" className={button("other")} data-key="pb-keep" onClick={() => notifications.answer(request.id, false)}>{request.confirm.cancelLabel}</button>
                <button type="button" className={button("main")} data-key="pb-give" onClick={() => notifications.answer(request.id, true)}>{request.confirm.confirmLabel}</button>
            </Band>
        );
    }

    return phase !== "live" && (
        <Band tone="slate" lead={<span className="gf-working" aria-hidden="true"><i></i><i></i><i></i><i></i></span>} title={t(`play.phase.${phase}`)}
            help={phase === "stalling" ? t("play.phase.stallingHelp") : null} />
    );
}
