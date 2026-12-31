import React, { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useButton } from "../libs/ui.js";
import { openSheet, Sheet } from "../shell/Sheet.jsx";

// LA CONFIRMATION, AU BAS DE L'ÉCRAN (shell/Sheet.jsx) — TOUTE confirmation de l'interface. `confirm({ title, message,
// confirmLabel, onConfirm, onCancel })` : la question, ce qu'elle entraîne, deux boutons côte à côte. LE GESTE SANS DANGER EST
// À GAUCHE ET REÇOIT LA LUMIÈRE ; l'autre est rouge quand il détruit (`danger`), et le trait de la feuille avec lui. B, Échap
// ou un toucher à côté annulent.
//
// `body` : un contenu à la place du message — un champ à remplir avant de confirmer (la note d'un backup ; le mot de passe
// redemandé). Ce qu'il garde se lit à la confirmation.
//
// `cancelLabel` : le mot du refus quand « Annuler » ne dit pas ce qu'il fait (une demande de manette : « Garder »).
//
// UNE CONFIRMATION EN DEUX TEMPS : `then`, les mêmes champs pour une seconde question, plus explicite — arrêter la partie
// d'un autre (Live.jsx ; le porteur, 2026-10-25 : deux confirmations « pour éviter les erreurs »). La seconde s'ouvre une
// fois la première partie, jamais par-dessus elle. Seul le `onConfirm` de la dernière agit.
//
// UN CHOIX (`choice`, `#880`) : le choix est dans le corps, le pied n'a qu'Annuler. `body` est alors une fonction qui reçoit
// `pick(action)` : la feuille s'en va, PUIS l'action part — elle peut ouvrir un panneau sans que celle qui s'en va lui
// reprenne la lumière.
//
// `onClose` : la feuille partie, quelle que soit la réponse. Rend de quoi la refermer sans y répondre.
export function useConfirm() {
    const { t } = useTranslation();
    const button = useButton();

    return useCallback(function confirm({ title, message = null, body = null, confirmLabel = null, cancelLabel = null, danger = false, onConfirm = null, onCancel = null, onClose = null,
        then = null, choice = false }) {
        const handle = { close: () => {} };
        // Ce qui part une fois la feuille en bas : la question suivante, l'action choisie, l'annulation.
        let after = null;

        openSheet((leave) => {
            const gone = () => {
                leave();
                onClose?.();
                after?.();
            };
            const cancel = (close) => {
                after = onCancel;
                close();
            };

            return (
                <Sheet title={title} tone={danger ? "rose" : "sky"} focusKey="sheet-cancel" onClose={gone} foot={(close) => {
                    handle.close = close;

                    return (
                        <div className="gf-pair">
                            <button type="button" className={button("other")} data-nav data-key="sheet-cancel" data-sound="back"
                                onClick={() => cancel(close)}>{cancelLabel || t("settings.cancel")}</button>
                            {!choice && (
                                <button type="button" className={`btn ${danger ? "btn-danger" : "btn-primary"}`} data-nav data-key="sheet-confirm" onClick={() => {
                                    if (then) {
                                        after = () => confirm(then);
                                    } else {
                                        onConfirm?.();
                                    }
                                    close();
                                }}>{confirmLabel || title}</button>
                            )}
                        </div>
                    );
                }}>
                    {(close) => (typeof body === "function" ? body((action) => {
                        after = action;
                        close();
                    }) : body || (message && <p className="gf-sheet-text">{message}</p>))}
                </Sheet>
            );
        });

        return () => handle.close();
    }, [t, button]);
}

// UN RENSEIGNEMENT (chantier 107 ; le porteur, 2026-12-16 : un serveur hors ligne ne se choisit pas, sa ligne « ouvre le
// modal skeleton avec le message serveur hors ligne ») : la même feuille, un seul bouton. `tone` : sa couleur.
export function useAlert() {
    const { t } = useTranslation();
    const button = useButton();

    return useCallback(({ title, message, tone = "sky" }) => openSheet((leave) => (
        <Sheet title={title} tone={tone} onClose={leave} foot={(close) => (
            <div className="gf-pair"><button type="button" className={button("other")} data-nav data-key="sheet-ok" onClick={close}>{t("ok")}</button></div>
        )}>
            <p className="gf-sheet-text">{message}</p>
        </Sheet>
    )), [t, button]);
}
