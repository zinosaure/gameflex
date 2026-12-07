import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { DangerRow } from "../bricks/DangerRow.jsx";
import { Listing, useListSearch } from "../bricks/Listing.jsx";
import { Note } from "../bricks/Note.jsx";
import NavRow from "../bricks/NavRow.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { Section } from "../bricks/Section.jsx";
import { SubmitRow } from "../bricks/SubmitRow.jsx";
import { TextRow } from "../bricks/TextRow.jsx";
import { useFeedback } from "../bricks/use-feedback.jsx";
import { addonPath, addonRequest, addonsChanged } from "../libs/addons.js";
import { kernel } from "../libs/api.js";
import { can, useAuth, useData } from "../libs/data.jsx";
import { FormButton } from "../ui/Forms.jsx";
import SettingsPage, { usePageText, useSettingsNavigation } from "./SettingsPage.jsx";

function ManagerForm({ id, title, submit, fields, sense, busy, saving, progress, success, onSave }) {
    const { t } = useTranslation();
    const [values, setValues] = useState({});
    const feedback = useFeedback();
    const ready = fields.every(([key]) => values[key]?.trim());

    async function save(event) {
        event.preventDefault();

        if (!ready || busy) {
            return;
        }
        const answer = await onSave(values);

        if (answer.ok) {
            setValues({});
        }
        feedback.result(answer.ok, success, answer.errorMessage || t("settings.actionFailed"));
    }

    return (
        <Section title={title} sense={sense}>
            <form onSubmit={save} aria-busy={saving || undefined}>
                <Rows>
                    {fields.map(([key, label]) => (
                        <TextRow key={key} id={`${id}-${key}`} label={label} value={values[key] || ""}
                            props={{ required: true, disabled: busy }}
                            onChange={(value) => setValues((current) => ({ ...current, [key]: value }))} />
                    ))}
                    <SubmitRow>
                        <FormButton id={id} label={submit} isReplaced={ready} disabled={busy} pending={saving} />
                        {saving && <div role="status"><Note>{progress}</Note></div>}
                    </SubmitRow>
                </Rows>
            </form>
        </Section>
    );
}

function Manager({ entries, snapshot, pending, send }) {
    const { t } = useTranslation();
    const repositories = Object.values(snapshot.repositories || {});
    const versions = repositories.flatMap((repository) =>
        repository.packages?.flatMap((entry) => entry.versions.map((release) => ({ repository, entry, release }))) || []);
    const installed = new Set(entries.map((item) => item.id));
    const busy = Boolean(pending);
    const foundVersions = useListSearch(versions, ({ entry, repository }) => `${entry.name} ${repository.name}`);
    const foundRepositories = useListSearch(repositories, ({ name, url }) => `${name} ${url}`);

    function renderRelease({ repository, entry, release }) {
        const key = `addon-install-${repository.id}-${entry.id}-${release.version}`;
        const compatible = release.apiVersion === 1;
        const present = installed.has(entry.id);
        const status = present ? t("addons.installedStatus") : !compatible ? t("addons.incompatible") : t("addons.installFrom", { repository: repository.name });

        return <NavRow key={key} id={key} label={entry.name} help={`${release.version} • ${status}`}
            checked={present} opens="action" disabled={busy || present || !compatible} pending={pending === key}
            onOpen={() => send(key, "/addons/install", "POST", { id: entry.id, repository: repository.id, version: release.version })} />;
    }

    function renderRepository(repository) {
        return <NavRow key={repository.id} id={`addon-refresh-${repository.id}`} label={repository.name} help={t("addons.refreshRepository")}
            opens="action" disabled={busy} pending={pending === `refresh-${repository.id}`}
            onOpen={() => send(`refresh-${repository.id}`, "/addons/repositories", "POST", { name: repository.name, url: repository.url })} />;
    }

    return <>
        <Section title={t("addons.catalog")} sense="info">
            <Listing items={foundVersions.found} overall={versions.length} search={foundVersions.search} onSearch={foundVersions.onSearch}
                placeholder={t("addons.search")} searchKey="addon-catalog-search" empty={t("addons.emptyCatalog")} render={renderRelease} />
        </Section>
        <Section title={t("addons.repositories")} sense="modify">
            <Listing items={foundRepositories.found} overall={repositories.length} search={foundRepositories.search} onSearch={foundRepositories.onSearch}
                placeholder={t("addons.searchRepository")} searchKey="addon-repository-search" empty={t("addons.emptyRepositories")} render={renderRepository} />
        </Section>
        <ManagerForm id="addon-add-repository" title={t("addons.addRepository")} submit={t("addons.addRepository")}
            fields={[["name", t("addons.repositoryName")], ["url", t("addons.repositoryURL")]]} sense="modify" busy={busy}
            saving={pending === "repository"} progress={t("addons.addingRepository")} success={t("addons.repositoryAdded")}
            onSave={(values) => send("repository", "/addons/repositories", "POST", values, true)} />
        <ManagerForm id="addon-install-image" title={t("addons.installImage")} submit={t("addons.install")}
            fields={[["id", t("addons.addonId")], ["image", t("addons.image")]]} sense="modify" busy={busy}
            saving={pending === "image"} progress={t("addons.installing")} success={t("addons.installSuccess")}
            onSave={(values) => send("image", "/addons/install", "POST", { ...values, id: values.id.trim() }, true)} />
        {repositories.length > 0 && <Section title={t("danger")} sense="danger">
            <Listing items={repositories} render={(repository) => <DangerRow key={repository.id} id={`addon-repository-${repository.id}`}
                label={t("addons.removeRepository", { name: repository.name })}
                question={t("addons.removeRepositoryConfirm")} disabled={busy} pending={pending === `remove-${repository.id}`}
                onConfirm={() => send(`remove-${repository.id}`, `/addons/repositories/${encodeURIComponent(repository.id)}`, "DELETE")} />} />
        </Section>}
    </>;
}

export default function Addons() {
    const { t } = useTranslation();
    const text = usePageText("addons");
    const { open } = useSettingsNavigation();
    const { isAdmin } = useAuth();
    const { capabilities } = useData();
    const canManage = isAdmin && can(capabilities, "addonManagement");
    const [answer, setAnswer] = useState(null);
    const [manager, setManager] = useState(null);
    const [revision, setRevision] = useState(0);
    const [pending, setPending] = useState("");
    const [error, setError] = useState("");
    const entries = answer?.ok ? answer.data : [];
    const found = useListSearch(entries, ({ id, name }) => `${name || ""} ${id}`);

    useEffect(() => {
        const request = new AbortController();

        kernel("/addons", { signal: request.signal }).then((result) => {
            if (!request.signal.aborted) {
                setAnswer(result);
            }
        });

        if (canManage) {
            kernel("/addons/manager", { signal: request.signal }).then((result) => {
                if (!request.signal.aborted) {
                    setManager(result);
                }
            });
        }

        return () => request.abort();
    }, [canManage, revision]);

    async function send(operation, endpoint, method, data, inline = false) {
        setPending(operation);
        setError("");
        const result = await kernel(endpoint, addonRequest(method, data));

        if (!result.ok && !inline) {
            setError(result.errorMessage || t("settings.actionFailed"));
        }
        setPending("");
        setRevision((value) => value + 1);
        addonsChanged();

        return result;
    }

    return (
        <SettingsPage {...text} guides={[["addons"]]}>
            <Section title={t("addons.installed")} sense="info">
                <Listing items={found.found} overall={entries.length} loading={!answer} search={found.search} onSearch={found.onSearch}
                    placeholder={t("addons.search")} searchKey="addon-installed-search" empty={answer?.ok ? t("addons.empty") : t("settings.loadFailed")}
                    render={({ id, enabled, name, version }) => <NavRow key={id} id={`addon-${id}`} label={name || id}
                        help={[version, enabled ? t("addons.enabled") : t("addons.disabled")].filter(Boolean).join(" • ")}
                        checked={enabled} onOpen={() => open(addonPath(id), `addon-${id}`)} />} />
            </Section>
            {error && <div role="alert"><Note>{error}</Note></div>}
            {canManage && manager && (manager.ok
                ? <Manager entries={entries} snapshot={manager.data} pending={pending} send={send} />
                : <div role="alert"><Note>{t("settings.loadFailed")}</Note></div>)}
        </SettingsPage>
    );
}
