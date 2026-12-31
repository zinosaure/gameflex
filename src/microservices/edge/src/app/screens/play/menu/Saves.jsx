import React, { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { GhostCard, SaveCard } from "../../../bricks/Cards.jsx";
import NavRow from "../../../bricks/NavRow.jsx";
import { Rows } from "../../../bricks/Rows.jsx";
import { Slides } from "../../../bricks/Slides.jsx";
import { deleteSaveSlot, listSaveSlots, playedHost } from "../../../libs/api.js";
import { valueLine } from "../../../globals/subtitles.jsx";
import { dateTime, playTime, shortDate } from "../../../libs/format.js";
import { usePlayedStates } from "../../../libs/played.js";
import { slotName } from "../../library/GameSettings.jsx";
import { usePlayMenu } from "./shared.js";

// SAUVER OU CHARGER UN ÉTAT, et le dire dans un avis — écrit une fois, pour les sauvegardes du menu et pour les boutons
// d'une manette qui en font une sauvegarde ou un chargement rapides (#105, PlayShell.jsx). `saves` : celles de la partie
// (`input.extraProps.saves`).
export function saveStateNow(saves, slot, context, t) {
    saves.saveState(slot, (refusal) => context.toast.open(refusal ? stateRefusal(refusal, "play.states.saveFailed", t) : t("play.states.saved"),
        { variant: refusal ? "error" : "success" }));
}

export function loadStateNow(saves, slot, context, t) {
    saves.loadState(slot, (refusal) => context.toast.open(refusal ? stateRefusal(refusal, "play.states.loadFailed", t) : t("play.states.loaded"),
        { variant: refusal ? "error" : "success" }));
}

// CE QU'UN REFUS DIT AU JOUEUR : l'état d'un autre cœur (il ne se charge que dans l'émulateur qui l'a écrit), la raison de
// l'hôte, sinon ce qui a échoué (`failed`, une clé).
export const stateRefusal = (refusal, failed, t) => (refusal.code === "state-refused"
    ? t("play.states.refused", { core: refusal.stateCore || refusal.core })
    : refusal.detail || t(failed));

// LES SAUVEGARDES D'ÉTAT, EN TÊTE DU PANNEAU « SESSION » (le porteur, 2026-12-29) : dix emplacements qui défilent, chacun une image, le
// temps de jeu qu'on avait et sa date. Le premier est celui que GameFlex fait en partant, montré quand il existe : on n'y
// sauvegarde pas. TOUCHER UN EMPLACEMENT LIBRE Y SAUVE aussitôt ; toucher une sauvegarde demande quoi en faire, au bas de l'écran. CHARGER,
// ÉCRASER ET SUPPRIMER SE CONFIRMENT, la question disant ce qui est perdu (le porteur, 2026-12-30, `#1080` : « Quand on fait charger ou écrasé,
// tu peux rajouter une confirmation avant ? ») ; seuls les boutons d'une manette le font d'un appui (PlayShell.jsx). Sauver ou charger rend la
// partie, pour qu'on la voie repartir. À PLUSIEURS ON SAUVE MAIS ON NE CHARGE PAS (`soloOnly`, `#1042`).
const SLOTS = 10;
const SHOWN = { portrait: 2, short: 4, other: 3 };

// LUES DÈS QUE LE MENU S'OUVRE : elles sont là quand on entre dans « Session », et la lumière va à la première.
export function useStates(session, enabled) {
    const [slots, setSlots] = useState(null);
    const refresh = useCallback(() => listSaveSlots(session.consoleId, session.reference, "", playedHost()).then((answer) => setSlots(answer.ok ? answer.data || [] : [])),
        [session.consoleId, session.reference]);

    useEffect(() => {
        if (enabled) {
            refresh();
        }
    }, [enabled, refresh]);

    return { slots: usePlayedStates(session.consoleId, session.reference, slots, playedHost()), refresh };
}

export function SaveStrip() {
    const { t, i18n } = useTranslation();
    const { session, extra, context, ask, act, soloOnly, states: { slots, refresh } } = usePlayMenu();

    const info = (slot) => (slots || []).find((entry) => entry.slot === slot && entry.exists) || null;
    const at = (slot) => ({ consoleId: session.consoleId, reference: session.reference, slot, host: playedHost(), version: info(slot)?.timestamp || "" });
    const save = (slot) => act(() => saveStateNow(extra.saves, slot, context, t));
    const load = (slot) => act(() => loadStateNow(extra.saves, slot, context, t));
    const remove = async (slot) => {
        const answer = await deleteSaveSlot(session.consoleId, session.reference, slot, "", playedHost());

        if (!answer.ok) {
            context.toast.open(t("play.states.deleteFailed"), { variant: "error" });

            return;
        }
        refresh();
    };
    const open = (slot) => {
        const state = info(slot);
        const name = slotName(slot, t);
        const date = shortDate(t, state.timestamp, i18n.language);
        const when = [state.playedSeconds > 0 ? playTime(state.playedSeconds) : null, dateTime(state.timestamp, i18n.language)].filter(Boolean).join(" • ");

        ask({
            title: name, choice: true,
            body: (pick) => (
                <>
                    <p className="gf-sheet-text">{when}</p>
                    <Rows>
                        <NavRow id="ps-load" label={t("play.states.load")} help={soloOnly || t("play.states.loadHelp")} opens="confirm" disabled={Boolean(soloOnly)}
                            onOpen={() => pick(() => ask({ title: t("play.states.loadTitle", { name }), message: t("play.states.loadConfirm", { date }), confirmLabel: t("play.states.load"),
                                onConfirm: () => load(slot) }))} />
                        {slot !== 0 && <NavRow id="ps-save" label={t("play.states.overwrite")} help={t("play.states.overwriteHelp")} opens="confirm"
                            onOpen={() => pick(() => ask({ title: t("play.states.overwriteTitle", { name }), message: t("play.states.overwriteConfirm", { date }),
                                confirmLabel: t("play.states.overwrite"), danger: true, onConfirm: () => save(slot) }))} />}
                        <NavRow id="ps-delete" label={t("play.states.delete")} danger opens="delete"
                            onOpen={() => pick(() => ask({ title: t("play.states.deleteTitle", { name }), message: t("play.states.deleteConfirm"), confirmLabel: t("play.states.delete"),
                                danger: true, onConfirm: () => remove(slot) }))} />
                    </Rows>
                </>
            ),
        });
    };
    const kept = (slots || []).filter((entry) => entry.exists).length;

    return (
        <>
            <div className="play-strip-head gf-row-text">
                <span className="gf-row-label">{t("play.states.title")}</span>
                {valueLine(slots ? t("play.states.count", { kept, max: SLOTS }) : "\u00a0")}
            </div>
            <Slides kind="save" shown={SHOWN}>
                {slots === null ? [0, 1, 2, 3].map((index) => <GhostCard key={index} kind="save" />)
                    : Array.from({ length: SLOTS }, (_, slot) => slot).filter((slot) => slot !== 0 || info(0)).map((slot) => (
                        <SaveCard key={slot} id={`ps-slot-${slot}`} slot={slot} state={info(slot)} at={info(slot) ? at(slot) : null} onOpen={() => (info(slot) ? open(slot) : save(slot))} />
                    ))}
            </Slides>
        </>
    );
}
