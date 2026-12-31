import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { DangerRow } from "../../bricks/DangerRow.jsx";
import { DownloadRow } from "../../bricks/DownloadRow.jsx";
import { EmptyRow } from "../../bricks/EmptyRow.jsx";
import { InfoRow } from "../../bricks/InfoRow.jsx";
import NavRow from "../../bricks/NavRow.jsx";
import { PlaceholderRow } from "../../bricks/PlaceholderRow.jsx";
import { useConfirm } from "../../bricks/use-confirm.jsx";
import { deleteInstalled, fetchAvailability, fetchRequired, setConsoleDefaults } from "../../libs/api.js";
import { useData } from "../../libs/data.jsx";
import { downloadOutcome, downloadTone, installEmulator, runDownload, useDownloads } from "../../libs/downloads.js";
import { formatMegabytes, labelled } from "../../libs/format.js";
import { toast } from "../../shell/Toasts.jsx";
import { inService } from "../Consoles.jsx";
import { CoreVersions } from "./CoreUpdates.jsx";

// Une source de « Le récupérer », sa clé (celle du registre des téléchargements) et son nom.
const sourceKey = (source) => (source.source === "official" ? "official" : `server:${source.serverId}`);
const sourceLabel = (source, item,
    t) => (source.source === "official" ? t(item.package ? "consoles.sourceStreamex" : "consoles.sourceOfficial") : source.name || t("consoles.serverNamed", { id: source.serverId }));
// La raison d'une source qui ne l'a pas : injoignable, notre jeton refusé, pas pour cet appareil (un cœur d'une autre
// architecture, #872, ou un émulateur qu'il ne fait pas tourner), ou elle ne l'a pas.
export const reasonOf = (reason, t) => t(reason === "unreachable" ? "consoles.sourceUnreachable" : reason === "denied" ? "consoles.sourceDenied"
    : reason === "not for this device" ? "consoles.sourceNotForDevice" : "consoles.sourceLacks");
const hostOf = (address) => {
    try {
        return new URL(address).host;
    } catch {
        return null;
    }
};

// « LE RÉCUPÉRER » (le porteur, 2026-11-13) : la source officielle (un cœur rétro chez libretro, un émulateur de
// bureau chez son éditeur), puis chaque serveur fédéré, demandés à la source quand la ligne s'ouvre
// (storage_availability.go) ; ceux qui ne l'ont pas à la suite, grisés, avec leur raison. Toucher une source pose la question,
// puis le téléchargement part en tâche de fond (libs/downloads.js) : la ligne de la source devient celle
// du téléchargement (DownloadRow : sa progression, son étape, « Annuler ») ; les autres sources grisées le temps qu'il
// dure. La taille qu'un serveur fédéré annonce se lit dans la copie de son listing.
function FetchSources({ section, consoleId, item }) {
    const { t } = useTranslation();
    const confirm = useConfirm();
    const key = `${section}/${consoleId}/${item.name}`;
    const running = useDownloads().find((entry) => entry.key === key) || null;
    const [sources, setSources] = useState(undefined);
    const [failure, setFailure] = useState("");
    const [offered, setOffered] = useState({});

    useEffect(() => {
        let cancelled = false;

        fetchAvailability(consoleId, section, item.name).then((answer) => {
            if (cancelled) {
                return;
            }
            const found = answer.ok ? answer.data?.sources || [] : null;
            setSources(found);
            // La raison, dite (« Pas encore sur cet appareil » au téléphone, libs/api.js), plutôt qu'un échec brut.
            setFailure(answer.ok ? "" : answer.errorMessage);

            for (const source of (found || []).filter((candidate) => candidate.source === "server" && candidate.available)) {
                fetchRequired(section, `peer:${source.serverId}`).then((listed) => {
                    const theirs = (listed.ok ? listed.data?.consoles || [] : []).filter((listedConsole) => listedConsole.consoleId === consoleId).flatMap((listedConsole) => listedConsole.items || [])
                        .find((candidate) => candidate.name === item.name && candidate.installed);

                    if (!cancelled && theirs) {
                        setOffered((current) => ({ ...current, [source.serverId]: theirs }));
                    }
                });
            }
        });

        return () => {
            cancelled = true;
        };
    }, [section, consoleId, item.name]);

    const start = async (source) => {
        const total = Number(offered[source.serverId]?.sizeBytes) || 0;
        const answer = source.source === "official" ? await installEmulator(consoleId, item.name) : await runDownload({ key, label: item.name, source: sourceKey(source),
            command: { route: "server", server: String(source.serverId), section, body: { consoleId, name: item.name }, ...(total ? { total } : {}) } });
        toast(downloadOutcome(answer, item.name, t), downloadTone(answer));
    };

    const ask = (source) => {
        const size = formatMegabytes(offered[source.serverId]?.sizeBytes);
        const from = sourceLabel(source, item, t);

        confirm({
            title: t("consoles.fetchFrom", { source: from }),
            message: t(size ? "consoles.fetchConfirmSized" : "consoles.fetchConfirm", { name: item.name, source: from, size }),
            confirmLabel: t("consoles.download"),
            onConfirm: () => start(source),
        });
    };

    if (!sources) {
        return sources === null ? <EmptyRow icon="bi-exclamation-triangle" text={failure || t("settings.actionFailed")} /> : <PlaceholderRow />;
    }
    if (!sources.length) {
        return <EmptyRow text={t("consoles.noSource")} />;
    }

    return [...sources].sort((one, other) => Number(other.available) - Number(one.available)).map((source) => {
        const name = sourceKey(source);
        const id = `cs-source-${name}`;
        const label = labelled(t("consoles.download"), sourceLabel(source, item, t));
        const theirs = offered[source.serverId];

        return running?.source === name ? <DownloadRow key={name} entry={running} id={id} label={label} /> : (
            <NavRow key={name} id={id} label={label} disabled={!source.available || Boolean(running)} opens="confirm" onOpen={() => ask(source)}
                help={!source.available ? reasonOf(source.reason, t) : source.source === "official" ? hostOf(item.source)
                    : [t("consoles.federatedServer"), theirs?.version, formatMegabytes(theirs?.sizeBytes)].filter(Boolean)} />
        );
    });
}

// UN ÉMULATEUR OU UN BIOS, SOUS SA LIGNE (BandRow ; le porteur, 2026-12-29), dans sa liste (Consoles.jsx, ItemsPage).
//   - ce que sa ligne ne dit pas : son paquet (un émulateur), s'il est testé avec cette version, sa taille ;
//   - installé, EN FAIRE CELUI DE LA CONSOLE : « Utiliser cette version » (un émulateur de bureau : la version en service, qui fait de
//     son émulateur celui par défaut), l'émulateur ou le BIOS par défaut (une console rétro qui en a plusieurs) — enregistré par la
//     console (console_defaults.go) ; déjà choisi, revenir à celui qu'elle prend d'office. La fiche d'un jeu choisit toujours pour un
//     lancement (le porteur, 2026-11-13, réponse 4 du chantier 53) ;
//   - installé, un émulateur rétro : le mettre à jour, revenir à sa version d'avant (CoreUpdates.jsx) ;
//   - le supprimer de cette machine ;
//   - absent : « Le récupérer » (FetchSources).
// `rows`, `defaults` : la liste et les choix de la console ; `onChanged` : les relire.
export function RequiredLinks({ section, consoleId, retro, item, rows, defaults, onChanged }) {
    const { t } = useTranslation();
    const { capabilities } = useData();
    const [running, setRunning] = useState(false);

    // LE CHOIX DE LA CONSOLE que cette ligne règle : ce qu'elle dit régler (`choose`, écrit par le kernel — chantier
    // 54 : au téléphone, la Switch est une console Streamex dont le choix est l'émulateur), et quand il a un sens. Une
    // version d'un émulateur de bureau du serveur (`emulatorFile`) se met en service, si l'image la reconnaît
    // (`tested`) ; un cœur, un émulateur du téléphone ou un BIOS, seulement quand la console en a plusieurs — ou quand c'est
    // déjà lui qui est enregistré.
    const field = item.installed ? item.choose : null;
    const stored = (field && defaults?.stored?.[field]) === item.name;
    const several = rows.filter((row) => row.choose === field && (section === "bios" ? row.installed : true)).length > 1;
    const offers = field && (field === "emulatorFile" || several || stored);
    const chosen = inService(section, item, defaults?.inUse);
    const known = field !== "emulatorFile" || item.tested !== undefined;

    // AU TOUCHER, SANS QUESTION (`#845` ; le porteur, 2026-12-07 : « pas de confirmation, il part tout de suite »).
    const choose = async (on) => {
        setRunning(true);
        const answer = await setConsoleDefaults(consoleId, { [field]: on ? item.name : "" });
        setRunning(false);
        toast(answer.ok ? t(on ? "consoles.defaultSaved" : "consoles.defaultCleared", { name: item.name }) : answer.errorMessage || t("settings.actionFailed"), answer.ok ? "success" : "danger");

        if (answer.ok) {
            onChanged();
        }
    };
    const remove = async () => {
        const answer = await deleteInstalled(section, consoleId, item.name);
        toast(answer.ok ? t("consoles.removed", { name: item.name }) : answer.errorMessage || t("consoles.removeFailed"), answer.ok ? "success" : "danger");

        if (answer.ok) {
            onChanged();
        }
    };
    // Un paquet du téléphone, ou un cœur du rétro sur le téléphone, qui le fait tourner lui-même.
    const phone = item.package === "phone" || (capabilities?.emulatorPackage === "phone" && retro);
    const remarks = [item.tested === true && t("consoles.tested"), item.tested === false && t("consoles.untested"), item.installed && item.scoped === false && t("consoles.unfiled")].filter(Boolean);

    return (
        <>
            {section === "cores" && <InfoRow label={t("resources.typeLabel")} value={t(phone ? "consoles.packagePhone" : "consoles.packageServer")} />}
            <InfoRow label={t("games.status")} value={remarks} />
            {item.installed && <InfoRow label={t("game.size")} value={formatMegabytes(item.sizeBytes)} />}
            {offers && (stored && chosen ? (
                <NavRow id="cs-default" label={t("consoles.clearDefault")} help={t("consoles.clearDefaultHelp")} opens="action" icon="bi-x-circle" pending={running} onOpen={() => choose(false)} />
            ) : (
                <NavRow id="cs-default" label={t(field === "emulatorFile" ? "consoles.useVersion" : section === "bios" ? "consoles.makeDefaultBios" : "consoles.makeDefaultEmulator")}
                    help={t(!known ? "consoles.useVersionUnknown" : chosen ? "consoles.defaultImplicit" : field === "emulatorFile" ? "consoles.useVersionHelp" : "consoles.defaultHelp")}
                    disabled={!known || chosen || defaults === null} opens="action" icon="bi-check-circle" pending={running} onOpen={() => choose(true)} />
            ))}
            {item.installed && section === "cores" && retro && <CoreVersions consoleId={consoleId} name={item.name} onChanged={onChanged} />}
            {item.installed ? (
                <DangerRow id="cs-remove" label={t(section === "bios" ? "consoles.removeBios" : "consoles.removeEmulator")} help={t("consoles.removeHelp")}
                    question={t("consoles.removeConfirm", { name: item.name })} confirmLabel={t("consoles.remove")} onConfirm={remove} />
            ) : <FetchSources section={section} consoleId={consoleId} item={item} />}
        </>
    );
}
