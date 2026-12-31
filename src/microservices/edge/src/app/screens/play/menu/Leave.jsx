import React from "react";
import { useTranslation } from "react-i18next";
import { ActionButton } from "../../../bricks/ActionButton.jsx";
import NavRow from "../../../bricks/NavRow.jsx";
import { Rows } from "../../../bricks/Rows.jsx";
import { SwitchRow } from "../../../bricks/SwitchRow.jsx";
import { useMenuNav } from "./Frame.jsx";
import { usePlayMenu } from "./shared.js";

// CE QU'ON PEUT FAIRE DE LA PARTIE EN PARTANT (la charte des bandes, « Éteindre la console »), dans l'ordre du porteur (2026-12-30 : « le switch
// sauvegarder l'état en partant doit être en premier, puis le choix Éteindre la console et ensuite "Plus d'options" ») :
//   - L'ÉTAT À SAUVER EN PARTANT (rétro) : il vaut pour chaque façon de partir, et vit le temps de la page (`quitStore`, PlayShell.jsx) ;
//   - L'ÉTEINDRE, pour tout le monde, confirmé — qui peut l'arrêter : le propriétaire, qu'il joue ou qu'il regarde (`#885`). UNE CONSOLE
//     REMOTE PLAY SE MET EN VEILLE au lieu de s'éteindre (chantier 69 ; le porteur, 2026-11-19 : « envoyer un signal d'arrêt à la console ») ;
//   - PLUS D'OPTIONS, une page : la redémarrer, confirmé ; la mettre en pause ; la laisser allumée — cinq minutes au plus, le temps qu'une
//     partie attend un joueur (`unifiedIdleTimeout`, kernel). Ce que l'émulateur ne sait pas faire est grisé, et dit pourquoi : une PS5 ou un
//     conteneur streamex ne se gèlent ni ne se redémarrent. Une console Remote Play n'a qu'un autre choix, la laisser allumée : il est à côté.
//   - qui ne peut pas l'arrêter (il regarde, il a emprunté une manette, il joue chez un autre) : partir, sa seule issue (`#918`).
//
// OÙ VA LA LUMIÈRE EN ENTRANT (`focusOf`, quand le retour arrière ouvre ce panneau) : sur l'arrêt quand on joue seul — « j'ai remarqué que beaucoup
// de gens ne tue pas la session après avoir quitté » (le porteur, 2026-11-14) — ; quand d'autres jouent, sur ce qui la laisse allumée
// (2026-11-19 : « ne pas couper tout de suite la session des autres »).
export const canEnd = ({ isOwner, loan }) => isOwner && !loan?.canReturn;
const isRemote = (session) => session.platform === "remoteplay";
export const focusOf = (game) => (!canEnd(game) ? "pq-go" : !game.othersPlay ? "pq-kill" : isRemote(game.session) ? "pq-leave" : "pq-more");

export function LeavePanel() {
    const { t } = useTranslation();
    const nav = useMenuNav();
    const { session, isWatching, isOwner, loan, machine, emulates, ask, leave, quitChoices, setQuitChoices } = usePlayMenu();

    if (!canEnd({ isOwner, loan })) {
        const kind = loan?.canReturn ? "return" : isWatching ? "watch" : "leave";

        return <ActionButton id="pq-go" label={t(`play.quit.confirm.${kind}`)} note={t(`play.quit.help.${kind}`)} onClick={() => leave(kind)} />;
    }
    const remote = isRemote(session);
    const end = remote ? "standby" : "kill";

    return (
        <Rows>
            {emulates && !isWatching && <SwitchRow id="pq-save" label={t("play.quit.save")} checked={Boolean(quitChoices.saveStateOnQuit)}
                onChange={(on) => setQuitChoices({ saveStateOnQuit: on })} />}
            <NavRow id="pq-kill" label={t(`play.power.${machine}.${end}`)} help={t(`play.power.help.${end}`)} danger opens="confirm"
                onOpen={() => ask({ title: t(`play.power.${machine}.${end}Title`), message: t(`play.power.help.${end}Confirm`), confirmLabel: t(`play.power.${end}Confirm`), danger: true,
                    onConfirm: () => leave(end) })} />
            {remote ? <NavRow id="pq-leave" label={t("play.power.keepOn")} help={t("play.power.help.keepOn")} opens="action" icon="bi-box-arrow-left" onOpen={() => leave("leave")} />
                : <NavRow id="pq-more" label={t("play.power.more")} onOpen={() => nav.open("more")} />}
        </Rows>
    );
}

export function MoreLeavePage() {
    const { t } = useTranslation();
    const { isWatching, machine, emulates, playing, extra, ask, act, leave } = usePlayMenu();
    // Pourquoi une ligne est grisée : qui regarde sa propre partie doit d'abord y prendre une manette ; sinon, son émulateur ne sait pas le faire.
    const why = !emulates ? t(`play.power.${machine}.unable`) : isWatching ? t("play.power.takePad") : null;
    const restarts = playing && emulates && Boolean(extra.reset);

    return (
        <Rows>
            <NavRow id="pm-reset" label={t(`play.power.${machine}.restart`)} help={restarts ? t("play.power.help.restart") : why || t(`play.power.${machine}.unable`)} opens="confirm"
                disabled={!restarts}
                onOpen={() => ask({ title: t(`play.power.${machine}.restartTitle`), message: t("play.reset.confirmMessage"), confirmLabel: t("play.reset.confirm"), danger: true,
                    onConfirm: () => act(() => extra.reset()) })} />
            <NavRow id="pq-pause" label={t(`play.power.${machine}.pause`)} help={why || t("play.power.help.pause")} opens="action" icon="bi-pause-circle" disabled={Boolean(why)}
                onOpen={() => leave("pause")} />
            <NavRow id="pq-leave" label={t(`play.power.${machine}.leave`)} help={t("play.power.help.leave")} opens="action" icon="bi-box-arrow-left" onOpen={() => leave("leave")} />
        </Rows>
    );
}
