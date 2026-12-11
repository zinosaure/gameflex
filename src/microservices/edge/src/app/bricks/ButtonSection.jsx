import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Rows } from "./Rows.jsx";

// LE BOUTON D'UN FORMULAIRE DANS SA PROPRE SECTION (`#844` ; le porteur, 2026-12-07 : « il faut les rendre dans une
// section indépendante. Avec toujours un texte juste au dessus de la ligne horizontale »). Elle suit les sections de
// ses champs, dans le même <Form> qu'eux. SANS TITRE NI DESCRIPTION (`#917` ; le porteur, 2026-12-09 : « Pour la section
// FormButton, exceptionnellement, on ne mets pas de titre er sous-titres. On va juste garder un espace de mt-3 entre les
// sections ») : son encadré seul, à `mt-3` de la section du dessus. Dedans, son ÉTAT, le trait et le bouton. Le trait vit
// dans FormButton et FormButtons (ui/Forms.jsx).
//
// `state` : ce que le bouton ferait maintenant. Un formulaire qui s'enregistre le dit par saveState. Un geste qui
// n'enregistre rien a le sien : « Rien n'a encore été mesuré », puis ce qu'il a mesuré.
//
// `reply` : CE QUE LE FORMULAIRE A RÉPONDU, À LA PLACE DE L'ÉTAT (`#917` ; le porteur : « au lieu d'avoir le
// skeleton.Modal. On peut tout simplement mettre le message retour dans la partie texte du FormButton. Par exemple tu
// peux mettre check-circle en success, l'icône cross-circle quand c'est failed en danger. Et à côté le texte du
// response ») — la valeur `view` de useFormReply, ci-dessous. L'ICÔNE PLEINE, PLUS GRANDE QUE LE TEXTE, ET TOUT LE TEXTE
// DANS LA COULEUR DE LA RÉPONSE (le porteur, 2026-12-09 : « mets l'icône en plus gros. Je pense que c'est mieux aussi de
// mettre tout le texte en couleur success, danger, info, warning […] Et les icones en -full comme: check-circle-fill ») ;
// L'ICÔNE EN HAUT À GAUCHE, LE TEXTE À SA DROITE (« mettre en flex l'icône à gauche en haut et le texte à droite »), À
// LA MÊME HAUTEUR QUE SA PREMIÈRE LIGNE (« Faut que ça soit sur la même hauteur ») : l'icône, en `lh-1`, a son milieu sur
// celui de la première ligne du texte (mesuré au pixel dans Chrome : 23,5 et 24 sur 46) ; un texte long passe à la ligne
// à côté d'elle, jamais dessous. UNE RÉPONSE QUI A PLUSIEURS CHOSES À DIRE LES MET EN LISTE
// (« les messages qui on besoin de saut de ligne ou en bullet points. Au lieu de tout mettre sur une seule ligne ») :
// `lines`, des puces sous le texte. L'ÉTAT A LA SIENNE AUSSI, le « i » dans la couleur de l'état (le porteur, 2026-12-09 :
// « Pourquoi pas rajouter un icone aussi quand c'est neutre ? L'icône "i" par exemple ») : la section a la même forme
// avant et après la réponse. `data-tone` dit laquelle est montrée (« state », ou le ton de la réponse). Lue par un
// lecteur d'écran (`aria-live`) ; rien ne bouge, la lumière de la manette reste sur le bouton.
// Les enfants : un FormButton, ou un FormButtons (deux gestes côte à côte).
const REPLIES = {
    success: ["bi-check-circle-fill", "success"],
    failed: ["bi-x-circle-fill", "danger"],
    warning: ["bi-exclamation-triangle-fill", "warning"],
    info: ["bi-info-circle-fill", "info"],
};
const STATE = ["bi-info-circle-fill", "body-secondary"];

export function ButtonSection({ state, reply = null, children }) {
    const [icon, color] = reply ? REPLIES[reply.tone] : STATE;

    return (
        <section className="mt-3">
            <Rows>
                <div className="list-group-item gf-row gf-row-submit">
                    <div className={`gf-button-state small mb-3 d-flex align-items-start gap-2 text-${color}`} data-tone={reply ? reply.tone : "state"} aria-live="polite">
                        <i className={`bi ${icon} fs-4 lh-1 flex-shrink-0`} aria-hidden="true"></i>
                        <div>
                            {reply ? reply.text : state}
                            {reply?.lines?.length > 0 && <ul className="mb-0 mt-1 ps-3">{reply.lines.map((line) => <li key={line}>{line}</li>)}</ul>}
                        </div>
                    </div>
                    {children}
                </div>
            </Rows>
        </section>
    );
}

// LA RÉPONSE D'UN FORMULAIRE, POUR SA ButtonSection (`#917`) — à la place de la fenêtre de Skeleton, qui ne reste que pour
// une double confirmation (useConfirm). CE QUI N'A PAS DE BOUTON OÙ RÉPONDRE PASSE PAR UN TOAST DE SA COULEUR (shell/Shell.jsx,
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
