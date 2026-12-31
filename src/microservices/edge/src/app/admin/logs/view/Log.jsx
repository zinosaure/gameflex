// Route : /admin/logs/view/* — `*` : le chemin du journal, tel que le kernel le nomme (`q`, `nolevel`, `page` dans
// l'adresse).
import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useParams } from "react-router-dom";
import { deleteLog, fetchLogs, fetchLogTail, logFileUrl } from "../../../libs/api.js";
import SettingsPage, { NotFound, useQueryState, useSettingsNavigation } from "../../../settings/SettingsPage.jsx";
import { DangerSection } from "../../../bricks/DangerSection.jsx";
import { checkGroup } from "../../../bricks/FilterGroups.jsx";
import { GuideSection } from "../../../bricks/GuideSection.jsx";
import { InfoRow } from "../../../bricks/InfoRow.jsx";
import { Listing, matching } from "../../../bricks/Listing.jsx";
import { Loading } from "../../../bricks/Loading.jsx";
import { LogRow } from "../../../bricks/LogRow.jsx";
import NavRow from "../../../bricks/NavRow.jsx";
import { Note } from "../../../bricks/Note.jsx";
import { PlaceholderRow } from "../../../bricks/PlaceholderRow.jsx";
import { Rows } from "../../../bricks/Rows.jsx";
import { Section } from "../../../bricks/Section.jsx";
import { hiddenOf, toggleHidden } from "../../../globals/filters.js";
import { LOGS } from "../../Logs.jsx";
import { toast } from "../../../shell/Toasts.jsx";
import { labelled } from "../../../libs/format.js";

// UN JOURNAL : ses 100 dernières lignes (cherchées, filtrées par niveau, 25 par page), le télécharger, le supprimer.

// Une ligne sans niveau (la sortie brute d'un émulateur).
const RAW_LEVEL = "__raw__";

// LE TÉLÉCHARGER, comme le lien qu'il était (un onglet à part, que le serveur sert en pièce jointe) : une ligne
// n'est pas un lien, elle en ouvre un (le même geste que GameSettings.jsx).
const openDownload = (href) => {
    const link = document.createElement("a");
    link.href = href;
    link.target = "_blank";
    link.rel = "noreferrer";
    document.body.appendChild(link);
    link.click();
    link.remove();
};

function LogLines({ log }) {
    const { t } = useTranslation();
    const { back } = useSettingsNavigation();
    const [entries, setEntries] = useState(null);
    const [failed, setFailed] = useState("");
    const [read, update] = useQueryState({ q: "", nolevel: "", page: "1" });
    const hiddenLevels = hiddenOf(read("nolevel"));

    useEffect(() => {
        fetchLogTail(log.path).then((answer) => {
            if (answer.ok) {
                setEntries(answer.data?.entries || []);
            } else {
                setFailed(answer.errorMessage || t("logs.loadFailed"));
            }
        });
    }, [log.path, t]);

    const present = useMemo(() => [...new Set((entries || []).map((entry) => entry.level || RAW_LEVEL))].sort(), [entries]);
    const matches = matching(read("q"));
    const filtered = (entries || []).filter((entry) => !hiddenLevels.includes(entry.level || RAW_LEVEL)
        && matches(entry.message, entry.details, entry.raw, entry.clock));

    // Les niveaux en filtre, un interrupteur chacun (ceux que ce journal contient), comme les statuts d'une liste de jeux ;
    // en basculer un remet la page 1.
    // Une ligne : son heure, son niveau, puis son message, coupé où il faut (un chemin d'API n'a pas d'espace ; LogRow).
    const levelName = (level) => t(`logs.level.${level.toLowerCase()}`, { defaultValue: level });

    return (
        <>
            <Section title={t("details")} help={t("logs.detailsHelp")} sense="info">
                <Rows>
                    <InfoRow label={t("resources.filePath")} value={log.path} />
                </Rows>
            </Section>
            <Section title={t("logs.lastLines")} help={t("logs.lastLinesHelp")} sense="modify">
                {/* Un journal illisible : la raison en ligne atténuée, plus en alerte (le porteur, 2026-11-16). */}
                {failed ? <Note>{failed}</Note> : (
                    <Listing items={filtered} overall={(entries || []).length} loading={entries === null} search={read("q")} onSearch={(q) => update({ q, page: 1 })} placeholder={t("logs.searchLine")}
                        pageSize={25}
                        placeholderRow={() => <PlaceholderRow />}
                        page={Number(read("page")) || 1} onPage={(page) => update({ page })} found={t("logs.linesFound", { count: filtered.length })} empty={t("logs.noLine")}
                        filterCount={hiddenLevels.length} filters={[checkGroup({ key: "levels", title: t("logs.filterLevel"), help: t("logs.filterLevelHelp"), id: "lg-filter-level",
                            hidden: hiddenLevels,
                            onChange: (value, on) => update({ nolevel: toggleHidden(hiddenLevels, value, on), page: 1 }),
                            choices: present.map((value) => ({ value, label: value === RAW_LEVEL ? t("logs.rawLine") : levelName(value) })) })]}
                        render={(entry, index) => (
                            <LogRow key={`${entry.time || entry.clock || ""}-${index}`} time={entry.clock} level={entry.level} name={entry.level ? levelName(entry.level) : t("logs.rawLine")}
                                text={entry.message || entry.raw ? labelled(entry.message || entry.raw, entry.details) : entry.details} />
                        )} />
                )}
            </Section>
            {/* « Plus » APRÈS la liste de ses lignes (le porteur, 2026-11-14 : « Les sections sont toujours après les
                listings ») : le télécharger. */}
            <Section title={t("more")} help={t("logs.moreHelp")} sense="play">
                <Rows>
                    <NavRow id="lg-download" label={t("logs.download")} help={t("logs.downloadHelp")} opens="download" onOpen={() => openDownload(logFileUrl(log.path))} />
                </Rows>
            </Section>
            {/* LE SUPPRIMER, ici et plus sur sa ligne de la liste ; fait, retour à la liste. */}
            <DangerSection id="lg-del" help={t("logs.deleteHelp")} label={t("logs.delete")} question={t("logs.deleteConfirm")} onConfirm={async () => {
                const answer = await deleteLog(log.path);
                toast(answer.ok ? t("logs.deleted", { name: log.name }) : answer.errorMessage || t("logs.deleteFailed"), answer.ok ? "success" : "danger");

                if (answer.ok) {
                    back(LOGS);
                }
            }} />
        </>
    );
}

// Le journal que la liste a passé, sinon relu dans la liste du kernel.
export default function Log() {
    const location = useLocation();
    const path = useParams()["*"] || "";
    const given = location.state?.log?.path === path ? location.state.log : null;
    const [log, setLog] = useState(given || undefined);

    useEffect(() => {
        if (given) {
            return undefined;
        }
        let cancelled = false;
        fetchLogs().then((answer) => {
            if (!cancelled) {
                setLog((answer.ok ? answer.data?.logs || [] : []).find((entry) => entry.path === path) || null);
            }
        });

        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [path]);

    return (
        <SettingsPage title={log?.name || path.split("/").pop()} parent={LOGS}>
            {log === undefined ? <Section><Loading /></Section> : log === null ? <NotFound /> : <LogLines log={log} />}
            <GuideSection guides={[["storage", "logs"], ["troubleshooting", "find-out-what-happened"]]} />
        </SettingsPage>
    );
}

