import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { BandRow } from "../bricks/BandRow.jsx";
import { DangerRow } from "../bricks/DangerRow.jsx";
import { GuideSection } from "../bricks/GuideSection.jsx";
import { InfoRow } from "../bricks/InfoRow.jsx";
import { Listing, matching } from "../bricks/Listing.jsx";
import { Section } from "../bricks/Section.jsx";
import { deleteCacheEntry, fetchCache } from "../libs/api.js";
import { fact, formatSize } from "../libs/format.js";
import { toast } from "../shell/Toasts.jsx";
import SettingsPage, { useOpenRow, useQueryState } from "../settings/SettingsPage.jsx";

// ─── Cache (storage/Cache.jsx) ───────────────────────────────────────────────
// Ce que le premier lancement d'un jeu installe, une fois pour tous les comptes
// (`cache/installs/<console>/`). Tout s'y refait : un seul geste, retirer une entrée —
// refusé pendant une partie de sa console, et la confirmation dit quand un déballé est
// la seule copie d'un jeu dont le .pkg a disparu. Une entrée de la liste s'ouvre sur place (`?open=` ; BandRow, le porteur,
// 2026-12-29) : ce qu'on en sait, puis ce geste.
const CACHE_KINDS = ["unpacked", "firmware", "game-data", "compilation", "shaders"];

const readCache = () => fetchCache().then((answer) => ({
    ok: answer.ok,
    errorMessage: answer.errorMessage,
    total: answer.data?.sizeBytes || 0,
    entries: (answer.data?.consoles || []).flatMap((console) => (console.entries || []).map((entry) => ({ ...entry, consoleId: console.consoleId, console: console.console }))),
}));
const cacheTitle = (entry) => entry.label.split("\n")[0];
const cacheKind = (entry, t) => t(`settings.cacheKinds.${CACHE_KINDS.includes(entry.kind) ? entry.kind : "other"}`);

const keyOf = (entry) => `${entry.consoleId}/${entry.name}`;

function CacheFacts({ entry, onRemoved }) {
    const { t } = useTranslation();
    const remarks = [...entry.label.split("\n").slice(1).filter(Boolean), entry.source === "present" && t("settings.cacheSourcePresent"),
        entry.source === "missing" && t("settings.cacheSourceMissing")].filter(Boolean);

    const remove = async () => {
        const answer = await deleteCacheEntry(entry.consoleId, entry.name);

        toast(answer.ok ? t("settings.cacheDeleted", { name: cacheTitle(entry) }) : answer.errorMessage || t("settings.actionFailed"), answer.ok ? "success" : "danger");
        if (answer.ok) {
            onRemoved();
        }
    };

    return (
        <>
            <InfoRow label={t("settings.cacheKind")} value={cacheKind(entry, t)} help={remarks} />
            <InfoRow label={t("settings.cacheFolder")} value={entry.name} />
            <DangerRow id="cache-remove" label={t("settings.remove")} help={t(entry.inUse ? "settings.cacheInUse" : "settings.cacheRemoveHelp")} disabled={Boolean(entry.inUse)}
                question={t(entry.source === "missing" ? "settings.cacheLastCopy" : "settings.cacheConfirm")} onConfirm={remove} />
        </>
    );
}

// Route : /admin/cache — le cache.
export default function Cache() {
    const { t } = useTranslation();
    const { row, shows, turn, close } = useOpenRow();
    const [read, update] = useQueryState();
    const [entries, setEntries] = useState([]);
    const [total, setTotal] = useState(0);
    const [loading, setLoading] = useState(true);
    const search = read("q");

    useEffect(() => {
        readCache().then((answer) => {
            if (!answer.ok) {
                toast(answer.errorMessage || t("settings.loadFailed"), "danger");
            }
            setEntries(answer.entries);
            setTotal(answer.total);
            setLoading(false);
        });
    }, [t]);

    const filtered = useMemo(() => {
        const matches = matching(search);

        return entries.filter((entry) => matches(entry.label, entry.name, entry.console));
    }, [entries, search]);

    return (
        <SettingsPage title={t("settings.items.cache.label")}>
            <Section title={t("settings.cacheEntries")} help={t("settings.cacheEntriesHelp")} sense="info">
                <Listing items={filtered} loading={loading} search={search} onSearch={(q) => update({ q, page: null, open: null })} page={read("page")} onPage={turn}
                    opened={(entry) => shows(keyOf(entry))}
                    placeholder={t("settings.searchCache")} found={t("settings.cacheFound", { count: filtered.length, size: formatSize(total) })} empty={t("settings.noCache")}
                    render={(entry) => (
                        <BandRow key={keyOf(entry)} id={`cache-${keyOf(entry)}`} label={cacheTitle(entry)} checked={Boolean(entry.inUse)}
                            help={[fact(t("settings.cacheConsole"), entry.console), fact(t("settings.cacheSize"), formatSize(entry.sizeBytes))]} {...row(keyOf(entry))}>
                            <CacheFacts entry={entry} onRemoved={() => {
                                close();
                                setEntries((current) => current.filter((one) => one !== entry));
                                setTotal((current) => Math.max(0, current - (entry.sizeBytes || 0)));
                            }} />
                        </BandRow>
                    )} />
            </Section>
            <GuideSection guides={[["storage", "cache"]]} />
        </SettingsPage>
    );
}
