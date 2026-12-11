import { useCallback, useEffect, useRef, useState } from "react";

// LE MENU D'UNE PARTIE, À LA MANETTE ET SANS BARRE (#408, #409 — le porteur,
// 2026-10-19). Le bouton de la manette qui l'ouvre, Home sur toutes les consoles
// (`#880`), ou le rôle qu'on lui donne (`#105`) : engine/libs/gamepad-preferences.js
// (PAD_ROLE_DEFAULTS), suivi par libs/play.js (usePadActions).

// LE BOUTON ROND D'UN ÉCRAN DE JEU — la croix qui annule un lancement (le
// porteur, 2026-10-29 : « un ✖️ dans un cercle (comme pour le bouton du menu) »),
// la cloche, la roue des shaders. Sa forme s'écrit ici, une fois ; chacun pose sa
// place. Le bouton du menu est l'un des ronds d'une partie (PlayShell.jsx), au style des touches de la manette à l'écran.
export const ROUND_BUTTON_LOOK = {
    width: "48px",
    height: "48px",
    background: "rgba(0, 0, 0, 0.55)",
    border: "1px solid rgba(255, 255, 255, 0.35)",
};

// Trois secondes sans un geste.
const IDLE_MS = 3000;

/**
 * LES TEXTES POSÉS SUR L'IMAGE S'ESTOMPENT PENDANT QU'ON JOUE, et reviennent au
 * premier geste — la souris qui bouge, un doigt posé n'importe où sur l'écran.
 * Sauf sur un BOUTON de la manette à l'écran (`data-btn-name`, le stick dessiné
 * compris) : on ne le quitte pas, et le texte reviendrait à chaque appui.
 *
 * @param {boolean} playing vrai quand on doit les estomper
 * @returns {boolean} faut-il les montrer
 */
export function useIdleVisibility(playing) {
    const [visible, setVisible] = useState(true);

    useEffect(() => {
        if (!playing) {
            setVisible(true);

            return undefined;
        }

        let timer = setTimeout(() => setVisible(false), IDLE_MS);
        const wake = (event) => {
            if (event.pointerType !== "mouse" && event.target?.closest?.("[data-btn-name]")) {
                return;
            }
            setVisible(true);
            clearTimeout(timer);
            timer = setTimeout(() => setVisible(false), IDLE_MS);
        };
        // À la capture : la manette arrête la propagation de ses gestes (le stick flottant), ils n'arriveraient pas ici.
        window.addEventListener("pointermove", wake, { capture: true, passive: true });
        window.addEventListener("pointerdown", wake, { capture: true, passive: true });

        return () => {
            clearTimeout(timer);
            window.removeEventListener("pointermove", wake, { capture: true });
            window.removeEventListener("pointerdown", wake, { capture: true });
        };
    }, [playing]);

    return visible;
}

/**
 * LES RONDS D'UNE PARTIE S'ESTOMPENT, à 10 % et jamais tout à fait (`#926` ; le
 * porteur, 2026-12-09 : « les boutons se fade out jusqu'à 0.10 opacité automatique
 * comme avant. Se réactive que si on clique dessus », « Le délai avant fade out c'est
 * 3 secondes ») : trois secondes après le dernier appui sur eux. Un geste ailleurs
 * sur l'écran ne les rallume pas ; un appui sur un rond estompé les rallume, et ne
 * fait que ça — le bouton touché n'agit pas. Home, ou Échap, ouvrent le menu sans eux.
 *
 * Qui regarde, ou attend sa manette, les garde allumés : c'est par le menu qu'on
 * prend la manette ou qu'on s'en va.
 *
 * @param {boolean} active vrai quand ils doivent s'estomper (on joue, aucun panneau
 *        ouvert, ni retour ni avance rapide allumé)
 * @returns {{ faded: boolean, handlers: object }} estompés ou non, et les
 *          gestionnaires à poser sur leur conteneur
 */
export function useFadingButtons(active) {
    const [faded, setFaded] = useState(false);
    const fadedRef = useRef(false);
    const timerRef = useRef(null);
    fadedRef.current = active && faded;

    const wake = useCallback(() => {
        setFaded(false);
        clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => setFaded(true), IDLE_MS);
    }, []);

    useEffect(() => {
        if (!active) {
            clearTimeout(timerRef.current);
            setFaded(false);

            return undefined;
        }
        wake();

        return () => clearTimeout(timerRef.current);
    }, [active, wake]);

    return {
        faded: active && faded,
        handlers: {
            // À la capture, avant le bouton : estompés, l'appui (doigt, souris, Entrée) ne fait que les rallumer.
            onClickCapture: (event) => {
                if (fadedRef.current) {
                    event.preventDefault();
                    event.stopPropagation();
                }
                if (active) {
                    wake();
                }
            },
        },
    };
}
