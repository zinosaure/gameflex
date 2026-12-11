import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "../shell/Shell.jsx";

// UN RÉGLAGE À ÉTAT PRÉDÉFINI S'ENREGISTRE AU CHANGEMENT (`#845` ; le porteur, 2026-12-07 : « dorenanvant les switches
// seront autocommit (on change) et aura comme feedback un toast », puis « Toujours en auto-commit car les selecteur, les
// range input, switches sont des champs à etat predifinie. Le onChange ne pose pas de probleme. C'est seulement quand il
// y a un input ou textarea (onInput) qu'on doit rajouter le bouton formulaire », « Rajoute un delai de debounce avant de
// prendre le changement en compte », « pas de confirmation, il part tout de suite ») — défait, pour eux, la règle du
// 2026-11-25 (journal 849 : un bouton partout).
//
//   const auto = useAutoSave({ saved, onSave, success });
//   <SwitchRow checked={auto.values.on} onChange={(on) => auto.set({ on })} />
//
// `set(change)` : un interrupteur, un sélecteur, une glissière, un choix a changé. Il est pris AUTO_SAVE_DELAY après le
// dernier geste (une glissière qu'on tire, des interrupteurs basculés à la suite partent en un seul envoi) :
// `onSave({ ...ce qui est enregistré, ...ces changements })` → la réponse ({ok, detail | errorMessage}). Réussi : un toast
// (`success`, un texte ou `(valeurs) => texte`, sinon « Enregistré. »). Refusé : les champs reviennent à ce qui est
// enregistré, et le toast dit pourquoi. Un envoi à la fois : ce qui change pendant qu'il part attend sa fin, puis part.
// Rien n'est grisé pendant l'envoi : un champ désactivé perd la lumière de la manette. Un retour à la valeur enregistrée
// avant le délai n'envoie rien. La page quittée avant le délai envoie tout de suite.
//
// `setValues` : un champ texte (formContext) — lui attend le bouton du formulaire (SaveSection) ; `takeAll()` le dit au
// moment d'envoyer tout le formulaire : ce qui attendait son délai part avec lui. `autoKeys` : les champs qui sont passés
// par `set`, ceux qui ne comptent pas pour le bouton. `saved` : ce qui est enregistré ; quand il change (une relecture),
// les champs le suivent, sauf ce qui attend encore son envoi et un texte en cours de frappe.
export const AUTO_SAVE_DELAY = 600;

export function useAutoSave({ saved, onSave, success = null, disabled = false, delay = AUTO_SAVE_DELAY }) {
    const { t } = useTranslation();
    const [base, setBaseState] = useState(saved);
    const [values, setValues] = useState(saved);
    const [pending, setPending] = useState(false);
    const baseRef = useRef(saved);
    const waiting = useRef({});
    const autoKeys = useRef(new Set());
    const timer = useRef(0);
    const sending = useRef(false);
    const latest = useRef(null);
    latest.current = { onSave, success, disabled, delay, t };
    const key = JSON.stringify(saved);
    const setBase = (next) => {
        baseRef.current = next;
        setBaseState(next);
    };

    // Une relecture : les champs suivent ce qui est enregistré, sauf ce qui attend son envoi et un texte en cours de
    // frappe (un champ qui diffère de ce qui était enregistré avant elle).
    useEffect(() => {
        const before = baseRef.current;
        setBase(saved);
        setValues((current) => {
            const typing = Object.keys(current).filter((name) => JSON.stringify(current[name]) !== JSON.stringify(before[name]));

            return { ...saved, ...Object.fromEntries(typing.map((name) => [name, current[name]])), ...waiting.current };
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [key]);

    const flush = async () => {
        clearTimeout(timer.current);
        timer.current = 0;

        if (sending.current) {
            return;
        }
        const sent = waiting.current;
        waiting.current = {};
        const payload = { ...baseRef.current, ...sent };

        if (latest.current.disabled || JSON.stringify(payload) === JSON.stringify(baseRef.current)) {
            return;
        }
        sending.current = true;
        setPending(true);
        const answer = await latest.current.onSave(payload);
        sending.current = false;
        setPending(false);
        const { success: said, t: translate } = latest.current;

        if (answer?.ok) {
            setBase(payload);
            toast((typeof said === "function" ? said(payload) : said) || translate("settings.saved"), "success");
        } else {
            const back = Object.keys(sent).filter((name) => !(name in waiting.current)).map((name) => [name, baseRef.current[name]]);
            setValues((current) => ({ ...current, ...Object.fromEntries(back) }));
            toast(answer?.detail || answer?.errorMessage || translate("settings.saveFailed"), "danger");
        }
        if (Object.keys(waiting.current).length) {
            timer.current = setTimeout(flush, latest.current.delay);
        }
    };

    useEffect(() => () => {
        if (timer.current) {
            flush();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const set = (change) => {
        Object.keys(change).forEach((name) => autoKeys.current.add(name));
        waiting.current = { ...waiting.current, ...change };
        setValues((current) => ({ ...current, ...change }));
        clearTimeout(timer.current);
        timer.current = setTimeout(flush, latest.current.delay);
    };
    const takeAll = () => {
        clearTimeout(timer.current);
        timer.current = 0;
        waiting.current = {};
    };

    return { values, setValues, base, setBase, set, takeAll, pending, autoKeys: autoKeys.current };
}
