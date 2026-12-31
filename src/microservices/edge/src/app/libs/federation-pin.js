import { useCallback, useRef, useState } from "react";
import { fetchMe } from "./api.js";

// « MON CODE PIN DE FÉDÉRATION » AVANT CHAQUE PARTIE (chantier 107 ; le porteur, 2026-12-23 : « Le code PIN FE, s'il est
// exigé, alors avant chaque lancement il faut le taper. Pas d'exception. ») — L'ÉCRAN DE LANCEMENT VERROUILLÉ, PAS UNE
// FENÊTRE : il s'ouvre fermé (screens/play/Launch.jsx, `lock`), ses quatre cases sur l'image du jeu, et la partie ne part
// qu'avec le code. La page ne le retient jamais, ni le temps d'une session ni d'une partie à l'autre : le serveur du compte
// le juge à chaque lancement (`pin` dans le corps de `launch`), et refuse sans lui (`pinRequired`), avec un mauvais
// (`pinRefused`) — l'écran se referme, le refus dessus — ou après cinq faux de suite (`pinBlocked`, l'échec du lancement).
// Jamais par console : l'exigence est celle de la connexion, pour toutes ses consoles.
//
// `host.pinRequired` : la session de l'entrée de ma liste le dit (federationSession) ; une session qui ne le savait pas
// reçoit `pinRequired` au lancement, et l'écran se ferme alors. Mais elle le dit tel qu'à son ouverture, et elle dure
// des jours : une exigence coupée depuis (Mes fédérations, chez le serveur du compte) laissait l'écran fermé devant qui
// ne connaît pas le code. Avant de le fermer, la page relit l'exigence chez lui (pinStillRequired).
export const PIN_REFUSALS = new Set(["pinRequired", "pinRefused"]);

// L'EXIGENCE RELUE AU LANCEMENT : `pin_required` de `/auth/me` chez le serveur du compte, avec la session de là-bas. Sans
// réponse, l'écran se ferme quand même : c'est ce serveur qui juge, et un code inutile n'y empêche rien.
export async function pinStillRequired(host) {
    const answer = await fetchMe(host);

    return !(answer.ok && answer.item?.pin_required === false);
}

// L'ATTENTE DU CODE : `lock` — `{account, server, refused}` tant que l'écran est fermé, null sinon (le code part, l'écran
// dit le lancement) ; `ask(host, refused, words)` → le code tapé, ou null quand l'écran est abandonné (`unlock(null)` : la
// croix, B). Un seul code attendu à la fois : en demander un autre abandonne le précédent.
//
// `words` — LE CODE D'UN AUTRE : une console Remote Play protégée demande le sien pendant le lancement (`#1071`), sur le même
// écran, avec ses mots à elle (`label`, `help`, `refusal`).
export function usePinLock() {
    const [lock, setLock] = useState(null);
    const waiter = useRef(null);

    const unlock = useCallback((pin) => {
        const resolve = waiter.current;
        waiter.current = null;
        setLock(null);
        resolve?.(pin);
    }, []);

    const ask = useCallback((host, refused = false, words = {}) => {
        waiter.current?.(null);

        return new Promise((resolve) => {
            waiter.current = resolve;
            // Le nom affiché du compte là-bas, jamais son identifiant (le porteur, 2026-12-23).
            setLock({ account: host?.accountName || host?.username || "", server: host?.serverName || "", refused, ...words });
        });
    }, []);

    return { lock, ask, unlock };
}
