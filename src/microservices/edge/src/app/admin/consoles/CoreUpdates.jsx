import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActionButton } from "../../bricks/ActionButton.jsx";
import { DownloadRow } from "../../bricks/DownloadRow.jsx";
import NavRow from "../../bricks/NavRow.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { listCoreUpdates, restoreCore } from "../../libs/api.js";
import { downloadOutcome, downloadTone, UPDATE_ALL, updateEmulators, useDownloads } from "../../libs/downloads.js";
import { publishedOn } from "../../libs/format.js";
import { toast } from "../../shell/Toasts.jsx";

// LES ÉMULATEURS RÉTRO, DANS LEUR DERNIÈRE VERSION (`#1069`, issue #220). Leur source officielle les reconstruit chaque nuit ; une installation gardait
// le sien pour toujours, et rien ne disait qu'une version plus récente existait. Rien ne se met à jour tout seul : une version de la nuit peut casser un
// jeu. Celle d'avant reste à côté, et l'on y revient d'un geste.

// Où en sont ceux d'une console, ou tous ; relu quand `epoch` avance. undefined le temps de la lecture, null en échec.
function useCoreUpdates(consoleId, epoch) {
    const [found, setFound] = useState(undefined);

    useEffect(() => {
        let cancelled = false;
        listCoreUpdates(consoleId).then((answer) => !cancelled && setFound(answer.ok ? answer.data : null));

        return () => {
            cancelled = true;
        };
    }, [consoleId, epoch]);

    return found;
}

// DEUX LIGNES SOUS UN ÉMULATEUR INSTALLÉ (Required.jsx) : le mettre à jour, revenir à la version d'avant. Grisées, elles disent pourquoi. `onChanged` :
// la liste relit sa version.
export function CoreVersions({ consoleId, name, onChanged }) {
    const { t, i18n } = useTranslation();
    const [epoch, setEpoch] = useState(0);
    const [restoring, setRestoring] = useState(false);
    const found = useCoreUpdates(consoleId, epoch);
    const state = found?.cores?.find((core) => core.core === name);
    const running = useDownloads().find((entry) => entry.key === `cores/${consoleId}/${name}`);
    const reload = () => {
        setEpoch((value) => value + 1);
        onChanged();
    };

    const update = async () => {
        const answer = await updateEmulators([{ consoleId, core: name }], name);
        toast(answer.ok ? t("consoles.updated", { name }) : downloadOutcome(answer, name, t), downloadTone(answer));
        reload();
    };
    const restore = async () => {
        setRestoring(true);
        const answer = await restoreCore(consoleId, name);
        setRestoring(false);
        toast(answer.ok ? t("consoles.previousRestored", { name, date: publishedOn(state.previous, i18n.language) }) : answer.errorMessage || t("settings.actionFailed"),
            answer.ok ? "success" : "danger");
        reload();
    };

    return (
        <>
            {running ? <DownloadRow entry={running} id="cs-update" label={t("consoles.update")} /> : (
                <NavRow id="cs-update" label={t("consoles.update")} opens="action" icon="bi-arrow-repeat" pending={found === undefined} disabled={!state?.latest} onOpen={update}
                    help={state?.latest ? t("consoles.updateHelp", { date: publishedOn(state.latest, i18n.language) }) : found?.sourceReached ? t("consoles.upToDate")
                        : found === undefined ? null : t("consoles.updateUnreachable")} />
            )}
            <NavRow id="cs-previous" label={t("consoles.previous")} opens="action" icon="bi-arrow-counterclockwise" pending={restoring} disabled={!state?.previous || Boolean(running)} onOpen={restore}
                help={state?.previous ? t("consoles.previousHelp", { date: publishedOn(state.previous, i18n.language) }) : t("consoles.previousNone")} />
        </>
    );
}

// TOUT METTRE À JOUR (le porteur, 2026-12-30, à la question « ou voulez-vous aussi “Tout mettre à jour” ? » : « Tout mettre à jour ») : au-dessus des
// consoles rétro, tous ceux qui ont une version plus récente, l'un après l'autre. Une seule tâche, chez le kernel : la page fermée, elle continue.
export function UpdateAllCores() {
    const { t } = useTranslation();
    const [epoch, setEpoch] = useState(0);
    const [report, setReport] = useState(null);
    const found = useCoreUpdates("", epoch);
    const running = useDownloads().find((entry) => entry.key === UPDATE_ALL);
    const behind = (found?.cores || []).filter((core) => core.latest);

    // Finie, lancée d'ici ou d'une autre page : on relit.
    const before = useRef(false);
    useEffect(() => {
        if (before.current && !running) {
            setEpoch((value) => value + 1);
        }
        before.current = Boolean(running);
    }, [running]);

    const update = async () => {
        setReport(null);
        const answer = await updateEmulators(behind.map(({ consoleId, core }) => ({ consoleId, core })), t("consoles.updateAllTask"));
        const failed = [...new Set((answer.data?.failed || []).map(({ core }) => core))];

        if (answer.ok) {
            toast(t("consoles.updatedCount", { count: answer.data?.updated?.length || 0 }), failed.length ? "warning" : "success");
            setReport(failed.length ? t("consoles.updateLeft", { names: failed.join(", ") }) : null);
        } else {
            toast(downloadOutcome(answer, t("consoles.updateAllTask"), t), downloadTone(answer));
        }
    };
    const note = report || (found === undefined ? t("consoles.updateSearching") : found === null ? t("settings.actionFailed") : !found.sourceReached ? t("consoles.updateUnreachable")
        : behind.length ? t("consoles.updateCount", { count: behind.length }) : t("consoles.updateNone"));

    return (
        <Section title={t("consoles.updateAllTitle")} help={t("consoles.updateAllHelp")} sense="modify">
            {running ? <Rows><DownloadRow entry={running} id="cs-update-all" label={t("consoles.updateAllTask")} /></Rows>
                : <ActionButton id="cs-update-all" label={t("consoles.updateAll")} note={note} kind="other" pending={found === undefined} disabled={!behind.length} onClick={update} />}
        </Section>
    );
}
