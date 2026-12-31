import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import i18n from "../i18n.js";
import { localeOf } from "../libs/format.js";
import { useOverlayRoot } from "../libs/fullscreen.js";
import { glyphsOf, useInputKind } from "../libs/glyphs.js";
import { pointing, revealWhole, takeX } from "../libs/input.js";
import { toast } from "../shell/Toasts.jsx";
import { Glyphs } from "./Glyphs.jsx";

// LE DÉCOMPTE AVANT D'ENREGISTRER (`#1093` ; le porteur, 2026-12-30 : « Pour les champs auto-commit, tu peux rajouter un mécanisme de décompte de 2 secondes
// (à définir) avant de faire la sauvegarde automatique. […] si pendant le décompte un autre champ est modifié, alors le décompte redevient à 2 secondes. […] tu
// penses quoi si on rajoute aussi un bouton annuler ? »).
//
// UN SEUL POUR TOUTE LA PAGE : ce qu'on change dans plusieurs sections s'additionne, chaque geste le remet à son début, et tout part ensemble. « Annuler » remet
// ce qui a changé comme c'était. CE QU'ON REMET SOI-MÊME COMME AVANT NE COMPTE PLUS : sans rien à enregistrer, il s'en va.
//
// AU BAS DE L'ÉCRAN (« Remplace le toast par le bottom offcanvas plutôt. C'est plus visible »), COMME LA FEUILLE D'UNE MISE À JOUR (setup/UpdateSheet.jsx ; « Tu peux
// faire comme l'image de référence que je t'ai envoyé, le bouton annuler en bas et width 100%. Tu remplaces la bar de progression par le décompte et tu
// remplaces les textes de pourcentage par les milli secondes ») : combien de choses, la barre qui se vide, ce qui reste, et « Annuler ». SANS RETENIR LA PAGE :
// ni voile, ni lumière, on continue de changer autre chose au-dessus d'elle. « Annuler » se touche, et à la manette, c'est X, sans que la lumière quitte sa ligne (« À voir si le bouton annuler
// sera accessible par la manette après sans gêner les autres modifications » ; libs/input.js, takeX) : le bouton dit sa touche. Enregistré, il s'en va, et un
// toast le dit (« Tu gardes le toast pour qu'après avoir Sauvegarder ») ; un refus, avec sa raison.
//
// RIEN NE SE PERD EN PARTANT : la page quittée ou une autre application devant enregistrent tout de suite ; l'onglet qui se ferme, tout d'un coup, et
// l'envoi lui survit (libs/api.js, `outliving`).
//
// Une entrée est un `useAutoSave` : `changes()`, combien de choses y attendent ; `send()`, les envoyer, qui rend `{ok, text, count}` ou null quand il n'y avait
// rien ; `revert()`, les remettre. L'UNE APRÈS L'AUTRE : l'envoi d'une section part de ce que la page sait, et la réponse de la précédente vient de le changer.
export const SAVE_DELAY_MS = 2000;
const REREAD_MS = 30;
const LEAVE_MS = 180;
// Une glissière qu'on tire enregistre à chaque pas (`immediate`) : le dernier seul se dit.
const QUIET_MS = 300;

const held = new Set();
// Ce que le décompte a rendu, et qui n'est pas encore parti.
const queued = new Set();
let timer = 0;
let saying = 0;
let freeX = () => {};
const total = () => [...held].reduce((sum, entry) => sum + entry.changes(), 0);

// CE QUE MONTRE LA FEUILLE : `{count, run}` pendant le décompte (`run` le relance), `sending` de plus pendant l'envoi, null sinon.
let shown = null;
let runs = 0;
const listeners = new Set();
const show = (next) => {
    shown = next;
    listeners.forEach((listener) => listener());
};
const subscribe = (listener) => {
    listeners.add(listener);

    return () => listeners.delete(listener);
};

// Ce qui attendait n'attend plus : ses entrées.
const take = () => {
    const entries = [...held];
    clearTimeout(timer);
    held.clear();
    freeX();

    return entries;
};

export function holdSave(entry) {
    if (entry.changes()) {
        held.add(entry);
    } else {
        held.delete(entry);
    }
    clearTimeout(timer);
    const count = total();

    if (!count) {
        take();
        show(null);

        return;
    }
    freeX();
    freeX = takeX(cancelSaves);
    runs += 1;
    show({ count, run: runs });
    timer = setTimeout(sendSaves, SAVE_DELAY_MS);
}

function cancelSaves() {
    take().forEach((entry) => entry.revert());
    show(null);
}

// Chaque refus avec sa raison ; une section seule, son texte à elle ; plusieurs, combien de choses sont enregistrées.
async function send(entries, say) {
    const answers = [];
    entries.forEach((entry) => queued.add(entry));

    for (const entry of entries) {
        if (queued.delete(entry)) {
            answers.push(await entry.send());
            await new Promise((resolve) => setTimeout(resolve, REREAD_MS));
        }
    }
    const kept = answers.filter((answer) => answer?.ok);
    answers.filter((answer) => answer && !answer.ok).forEach(({ text }) => toast(text || i18n.t("settings.saveFailed"), "danger"));

    if (kept.length) {
        say(entries.length === 1 ? kept[0].text || i18n.t("settings.saved") : i18n.t("settings.savedMany", { count: kept.reduce((sum, { count }) => sum + count, 0) }));
    }
}

async function sendSaves() {
    const entries = take();

    if (entries.length) {
        shown && show({ ...shown, sending: true });
        await send(entries, (text) => toast(text, "success"));
        // Un décompte a pu reprendre pendant l'envoi : la feuille est à lui.
        shown?.sending && show(null);
    }
}
document.addEventListener("visibilitychange", () => document.hidden && sendSaves());
window.addEventListener("pagehide", () => {
    const rest = [...take(), ...queued];
    queued.clear();
    rest.forEach((entry) => entry.send());
});

// TOUT DE SUITE, sans décompte : une préférence de l'appareil (`immediate`), ou une question vient d'en décider.
export const saveNow = (entry) => {
    held.delete(entry);
    send([entry], (text) => {
        clearTimeout(saying);
        saying = setTimeout(() => toast(text, "success"), QUIET_MS);
    });
};
// La section s'en va, et la page avec elle le plus souvent.
export const leaveSave = (entry) => held.has(entry) && sendSaves();

// CE QUI RESTE, EN MILLISECONDES, écrit à chaque image de l'écran, sans redessiner la feuille.
function Left() {
    const { i18n: { language } } = useTranslation();
    const text = useRef(null);

    useEffect(() => {
        const end = performance.now() + SAVE_DELAY_MS;
        const number = new Intl.NumberFormat(localeOf(language));
        let frame = 0;
        const write = () => {
            const left = Math.max(0, Math.round(end - performance.now()));
            text.current.textContent = `${number.format(left)}\u00a0ms`;
            frame = left ? requestAnimationFrame(write) : 0;
        };
        write();

        return () => cancelAnimationFrame(frame);
    }, [language]);

    return <span ref={text} className="gf-row-help"></span>;
}

// SA FEUILLE, montée une fois (index.js). À la manette, la ligne en lumière reste en vue au-dessus d'elle ; au doigt, la page ne bouge pas.
export function SaveCountdown() {
    const { t } = useTranslation();
    const kind = useInputKind();
    const root = useOverlayRoot();
    const now = useSyncExternalStore(subscribe, () => shown);
    const [last, setLast] = useState(null);

    // Elle redescend avant de s'en aller, sur ce qu'elle montrait.
    useEffect(() => {
        if (now) {
            setLast(now);

            return undefined;
        }
        const leaving = setTimeout(() => setLast(null), LEAVE_MS);

        return () => clearTimeout(leaving);
    }, [now]);
    useEffect(() => {
        if (now && !pointing()) {
            revealWhole(document.activeElement);
        }
    }, [Boolean(now)]);
    const { count = 0, run, sending } = now || last || {};

    return createPortal((now || last) && (
        <section className={`gf-sheet gf-saving tone-amber ${now ? "" : "gf-leaving"}`} role="timer" aria-live="off" aria-label={t("settings.autoSaved")}>
            <div>
                <div className="gf-sheet-head">
                    <span className="gf-tile" aria-hidden="true"><i className="bi bi-lightning-charge-fill"></i></span>
                    <div>
                        <b className="gf-sheet-title">{t("settings.changes", { count })}</b>
                        <p className="gf-sheet-text">{t(sending ? "settings.savingNow" : "settings.savingIn", { count })}</p>
                    </div>
                </div>
                <div className="gf-sheet-progress">
                    <span className="gf-countdown" style={{ "--time": `${SAVE_DELAY_MS}ms` }}><i key={run}></i></span>
                    <Left key={`left-${run}`} />
                </div>
            </div>
            <div className="gf-sheet-foot">
                <div className="gf-pair">
                    <button type="button" className="btn btn-primary" data-key="save-cancel" disabled={Boolean(sending)} onClick={cancelSaves}>
                        {t("settings.cancel")}{kind && <span className="gf-key-glyph" aria-hidden="true"><Glyphs text={glyphsOf(kind).x} /></span>}
                    </button>
                </div>
            </div>
        </section>
    ), root);
}
