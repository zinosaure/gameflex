import React, { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { strengthTests } from "../libs/password.js";
import { useButton } from "../libs/ui.js";
import { Form, Ruleset } from "../skeleton/libs/Form.jsx";
import { Table } from "../skeleton/libs/Table.jsx";
import { usePagination } from "../skeleton/libs/Pagination.jsx";

// LES FORMULAIRES, LES TABLEAUX ET LA PAGINATION DU LAUNCHER : CEUX DE SKELETON (le porteur, 2026-11-13 :
// « pour les forms, les tables et la pagination, utilise les libs de Skeleton. Seulement ces trois. Sinon
// chaque form a son propre style et on se perd. Tout doit rester pareil. »). Ses libs sont COPIÉES dans le
// launcher (app/skeleton/libs, chantier 53 P1 ; le porteur, 2026-11-13 : « Du coup faudra copier la lib depuis
// skeleton ») ; le launcher les importe d'ici seulement, avec ce qu'il y ajoute :
//
//   formContext — le contexte d'un formulaire, formé comme la webapp le forme (profile/settings/Password.jsx) ;
//   fieldContext — celui d'un champ seul qui applique ce qu'on y met ;
//   FormButton — le bouton d'un formulaire, le même partout ; FormButtons, deux côte à côte ;
//   NewPassword — un mot de passe qu'une personne choisit, avec la jauge de Skeleton et la règle (chantier 55) ;
//   PadReach — la manette jusqu'aux contrôles que Skeleton dessine lui-même.
//
// Un champ va toujours dans une brique qui porte son libellé ET son aide (TextRow, StackRow ; CODE_CONVENTIONS.md). Un choix, un
// interrupteur, une case n'en sont pas : une ligne qui se touche (SelectRow, SwitchRow, CheckRow).
export { Form, Ruleset, Table, usePagination };

// CE QUE DIT LA RÈGLE D'UN CHAMP, SOUS LUI, À LA PLACE DE SON AIDE (StackRow) : `off`, pourquoi il est désactivé (chantier 81,
// §0 ; le porteur, 2026-11-25 : « on ne fait pas de hide/show mais que du enabled/disabled ») ; `bad`, ce qui y est faux —
// Skeleton le disait dans une bulle posée sur le champ.
export const reasonOf = (context, name) => {
    const rule = context?.rulesets?.[name]?.(context.values);

    return { off: (rule?.state === Ruleset.IS_DISABLED && rule.message) || null, bad: (rule?.state === Ruleset.IS_INVALID && rule.message) || null };
};

// L'ERREUR D'UN CHAMP, MONTRÉE UNE FOIS QU'ON Y A ÉCRIT (un champ vide n'est pas faux, il manque) : `problems`, le texte
// de l'erreur de chaque champ ; la règle de Skeleton qui la montre, pour `formContext`.
export const shownProblem = (problems) => (name) => (data) => (data[name] && problems[name] ? Ruleset.isInvalid(problems[name]) : null);

export const formContext = (values, setValues, rulesets = {}) => ({
    values,
    setValues: (patch) => setValues((previous) => ({ ...previous, ...patch })),
    files: {},
    setFiles: () => {},
    rulesets,
});

// UN CHAMP SEUL QUI APPLIQUE CE QU'ON Y MET : son
// contexte d'un seul nom, sans formulaire autour — la valeur vient de l'appelant, le choix lui revient.
export const fieldContext = (name, value, apply, disabled = false) => ({
    values: { [name]: value },
    setValues: (next) => apply(next[name]),
    files: {},
    setFiles: () => {},
    rulesets: disabled ? { [name]: () => Ruleset.isDisabled(null) } : {},
});

// LE BOUTON D'UN FORMULAIRE (le porteur, 2026-11-14 : « il faut garder le système de isReplaced comme sur webapp. Si un
// formulaire n'est pas modifié ou qu'il est isDisabled ou not isValid alors le bouton affiche par défaut "..." »). Au repos —
// rien de changé (`isReplaced` faux), un champ invalide ou manquant (`disabled`) —, il est grisé, en danger, et dit « ••• » ;
// l'envoi en cours (`pending`), quatre traits s'allument l'un après l'autre à la place de son texte ; sinon son libellé, dans
// la sorte du formulaire (`kind` : main, other, danger ; libs/ui.js, selon le lieu). SA LARGEUR NE CHANGE JAMAIS.
//
// `isReplaced` N'A PAS DE DÉFAUT : chaque formulaire compare ce qu'il montre à ce qui est enregistré
// (CODE_CONVENTIONS.md, « Bouton Enregistrer ») — un formulaire qui l'oublie garde son bouton au repos, il ne ment pas.
// Un formulaire qui ne remplace rien mais fait un geste (détecter, rechercher à nouveau, activer un jeton, quitter) n'a
// rien à comparer : il passe `isReplaced` tel quel.
//
// Il se pose dans sa propre section, après celles des champs qu'il envoie, sous le texte de son état (ButtonSection,
// bricks/ ; `#844`).
export function FormButton({ id, label, isReplaced, pending = false, disabled = false, kind = "main", type = "submit", onClick = undefined }) {
    const button = useButton();
    const idle = !pending && (disabled || !isReplaced);

    return (
        <button type={type} className={button(idle ? "danger" : kind)} data-nav data-key={id} disabled={pending || idle} aria-busy={pending || undefined}
            aria-label={pending || idle ? (typeof label === "string" ? label : undefined) : undefined} onClick={onClick}>
            {pending ? <Working /> : idle ? "•••" : label}
        </button>
    );
}

// QUATRE TRAITS QUI S'ALLUMENT L'UN APRÈS L'AUTRE : ce qui est en cours, dans un bouton, un lancement, une demande.
export function Working() {
    return <span className="gf-working" aria-hidden="true"><i></i><i></i><i></i><i></i></span>;
}

// DEUX BOUTONS, CÔTE À CÔTE, JAMAIS L'UN SUR L'AUTRE (le porteur, 2026-11-24 : « Tu peux faire en colonne de % : 25/75, 50/50,
// 75/25. Mais pas l'un sur l'autre »). `split` : la part du premier d'abord. Les enfants : deux FormButton.
export function FormButtons({ split = "50/50", children }) {
    return <div className={`gf-pair gf-pair-${split.replace("/", "-")}`}>{children}</div>;
}

// UN MOT DE PASSE QU'UNE PERSONNE CHOISIT (chantier 55 ; le porteur, 2026-11-14 : « Normalement, skeleton.Password
// avec PasswordStrength gère ça. Regarde comment l'utiliser. ») : le champ de Skeleton, puis sa jauge
// (`Form.Password.StrengthEvaluation`) avec les tests de la règle (libs/password.js), dits dans la langue de la page — la
// même que le service des comptes. `withStrengthEvaluation` ne transmet pas `tests` à la jauge : elle se pose donc ici,
// sous le champ, comme Form.Password la poserait ; la lib reste telle quelle. La page du lien (Join.jsx) et « Mon mot de
// passe » (TextRow, `kind="new-password"`).
export function NewPassword({ name, context, props = {} }) {
    const { t } = useTranslation();

    return (
        <div>
            <Form.Password name={name} context={context} props={props} />
            <Form.Password.StrengthEvaluation name={`${name}_strength`} following={name} context={context} tests={strengthTests(t)} />
        </div>
    );
}

// LA MANETTE JUSQU'AUX CONTRÔLES DE SKELETON. La croix ne s'arrête que sur `data-nav` (libs/input.js) ;
// Skeleton passe nos `props` au champ de ses Text, Password, Select, Switch…, mais pas aux contrôles qu'il
// dessine seul — les boutons de sa pagination, son choix de fichier, les cases d'un groupe. Ils reçoivent
// `data-nav` ici, dès qu'ils paraissent ; un contrôle sorti exprès de la tabulation (tabindex -1) en reste
// dehors. Une page des réglages l'est tout entière (SettingsPage.jsx) ; ailleurs, on enveloppe le formulaire.
const REACHABLE = "button, a[href], input:not([type=hidden]), select, textarea";
// ET CE QUI N'A PAS DE NOM EN REÇOIT UN (`#1022`) : les flèches de la pagination, une icône seule. Un lecteur d'écran n'en
// disait que « bouton », et le survol rien.
const ARROWS = { "bi-chevron-bar-left": "first", "bi-chevron-left": "previous", "bi-chevron-right": "next", "bi-chevron-bar-right": "last" };
const nameOf = (element, t) => {
    const icon = !element.textContent.trim() && element.querySelector(":scope > .bi");
    const arrow = icon && Object.keys(ARROWS).find((name) => icon.classList.contains(name));

    return arrow ? t(`pagination.${ARROWS[arrow]}`) : null;
};

export function usePadReach(ref) {
    const { t } = useTranslation();

    useEffect(() => {
        const root = ref.current;

        if (!root) {
            return undefined;
        }
        const mark = () => root.querySelectorAll(REACHABLE).forEach((element) => {
            if (!element.hasAttribute("data-nav") && element.getAttribute("tabindex") !== "-1") {
                element.setAttribute("data-nav", "");
            }
            const name = element.hasAttribute("aria-label") ? null : nameOf(element, t);
            if (name) {
                element.setAttribute("aria-label", name);
            }
        });
        mark();
        const observer = new MutationObserver(mark);
        observer.observe(root, { childList: true, subtree: true });

        return () => observer.disconnect();
    }, [ref, t]);
}

export function PadReach({ className = "", children }) {
    const ref = useRef(null);
    usePadReach(ref);

    return <div ref={ref} className={className}>{children}</div>;
}
