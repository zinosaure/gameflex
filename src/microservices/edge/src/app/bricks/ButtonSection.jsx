import React, { useCallback, useEffect, useMemo, useState } from "react";

// LE BOUTON D'UN FORMULAIRE DANS SA PROPRE SECTION (`#844` ; le porteur, 2026-12-07 : « il faut les rendre dans une
// section indépendante »), après celles de ses champs, dans le même <Form> qu'eux. SANS TITRE NI DESCRIPTION (`#917`).
//
// `state` : ce que le bouton ferait maintenant. Un formulaire qui s'enregistre le dit par saveState. Un geste qui
// n'enregistre rien a le sien : « Rien n'a encore été mesuré », puis ce qu'il a mesuré.
//
// `reply` : CE QUE LE FORMULAIRE A RÉPONDU, À LA PLACE DE L'ÉTAT (`#917` ; le porteur, 2026-12-09 : « on peut tout
// simplement mettre le message retour dans la partie texte du FormButton ») — la valeur `view` de useFormReply, ci-dessous.
// L'icône plus grande que le texte, en haut à gauche, tout le texte dans la couleur de la réponse ; une réponse qui a
// plusieurs choses à dire (`lines`) les met en puces sous son texte. L'ÉTAT A LA SIENNE AUSSI, le « i » : la section a la
// même forme avant et après la réponse. `data-tone` dit laquelle est montrée. Lue par un lecteur d'écran (`aria-live`) ;
// rien ne bouge, la lumière de la manette reste sur le bouton.
// Les enfants : un FormButton, ou un FormButtons (deux gestes côte à côte).
const REPLIES = { success: "bi-check-circle-fill", failed: "bi-x-circle-fill", warning: "bi-exclamation-triangle-fill", info: "bi-info-circle-fill" };

export function ButtonSection({ state, reply = null, children }) {
    return (
        <section className="gf-section gf-submit">
            <div className="gf-reply" data-tone={reply ? reply.tone : "state"} aria-live="polite">
                <i className={`bi ${reply ? REPLIES[reply.tone] : "bi-info-circle-fill"}`} aria-hidden="true"></i>
                <div>
                    {reply ? reply.text : state}
                    {reply?.lines?.length > 0 && <ul>{reply.lines.map((line) => <li key={line}>{line}</li>)}</ul>}
                </div>
            </div>
            {children}
        </section>
    );
}

// LA RÉPONSE D'UN FORMULAIRE, POUR SA ButtonSection (`#917`) — jamais dans une fenêtre. CE QUI N'A PAS DE BOUTON OÙ RÉPONDRE PASSE PAR UN TOAST DE SA COULEUR (shell/Shell.jsx,
// `toast(texte, ton)` ; le porteur, 2026-12-09, issue #101 : « Oui un toast avec l'état », « Toast aussi avec état si
// réussit ») : une ligne qui agit, un geste de « Danger », la réussite d'un formulaire qui quitte sa page. Son échec,
// lui, reste ici : la page ne se quitte pas sur un refus.
//
//   const reply = useFormReply(values);
//   reply.success(t("settings.saved"));  reply.failed(answer.detail);  reply.warning(…);  reply.info(…);
//   reply.success(t("gear.probeDone"), [latence, débit, réglage]);  — un texte, puis ses puces (`lines`).
//   reply.result(answer.ok, t("…saved"), answer.detail || t("…failed"));  — l'un ou l'autre selon `ok`.
//   <ButtonSection state={…} reply={reply.view}>…
//
// `watch` : les valeurs du formulaire. La réponse vaut pour celles qu'elle accompagne : elle s'efface au premier champ
// retouché, et l'état revient. Un formulaire vidé par sa réussite (un mot de passe changé) garde la sienne : elle se
// rattache aux valeurs du rendu qui la montre.
export function useFormReply(watch) {
    const [reply, setReply] = useState(null);
    const key = JSON.stringify(watch ?? null);

    useEffect(() => {
        if (reply && reply.at === undefined) {
            setReply({ ...reply, at: key });
        }
    }, [reply, key]);

    const answer = useCallback((tone, text, lines = null) => setReply({ tone, text, lines }), []);

    return useMemo(() => ({
        view: reply && (reply.at === undefined || reply.at === key) ? reply : null,
        success: (text, lines) => answer("success", text, lines),
        failed: (text, lines) => answer("failed", text, lines),
        warning: (text, lines) => answer("warning", text, lines),
        info: (text, lines) => answer("info", text, lines),
        result: (ok, success, failed) => answer(ok ? "success" : "failed", ok ? success : failed),
        clear: () => setReply(null),
    }), [reply, key, answer]);
}

// L'ÉTAT D'UN FORMULAIRE QUI S'ENREGISTRE : rien de changé, des changements à enregistrer, un champ à corriger, l'envoi
// en cours. Les mêmes mots partout ; `changed`, `broken` et `pending` sont ceux que le formulaire passe à son FormButton
// (`isReplaced`, `disabled`, `pending`).
export function saveState(t, { changed, broken = false, pending = false }) {
    if (pending) {
        return t("submit.state.pending");
    }
    if (broken) {
        return t("submit.state.broken");
    }
    if (changed) {
        return t("submit.state.changed");
    }

    return t("submit.state.unchanged");
}
