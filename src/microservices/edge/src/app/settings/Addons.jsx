import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { EmptyRow } from "../bricks/EmptyRow.jsx";
import { DangerRow } from "../bricks/DangerRow.jsx";
import { Note } from "../bricks/Note.jsx";
import NavRow from "../bricks/NavRow.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { Section } from "../bricks/Section.jsx";
import { SubmitRow } from "../bricks/SubmitRow.jsx";
import { TextRow } from "../bricks/TextRow.jsx";
import { addonError, addonPath, addonRequest, addonsChanged } from "../libs/addons.js";
import { kernel } from "../libs/api.js";
import { can, useAuth, useData } from "../libs/data.jsx";
import { FormButton } from "../ui/Forms.jsx";
import SettingsPage, { usePageText, useSettingsNavigation } from "./SettingsPage.jsx";

function ManagerForm({ id, title, submit, fields, sense, busy, saving, progress, success, onSave }) {
    const { t } = useTranslation();
    const [values, setValues] = useState({});
    const [feedback, setFeedback] = useState(null);
    const ready = fields.every(([key]) => values[key]?.trim());

    async function save(event) {
        event.preventDefault();
        if (!ready || busy) return;
        setFeedback(null);
        const answer = await onSave(values);
        if (answer.ok) setValues({});
        setFeedback({ ok: answer.ok, message: answer.ok ? success : addonError(answer, t) });
    }

    return (
        <Section title={title} sense={sense}>
            <form onSubmit={save} aria-busy={saving || undefined}>
                <Rows>
                    {fields.map(([key, label]) => (
                        <TextRow key={key} id={`${id}-${key}`} label={label} value={values[key] || ""}
                            props={{ required: true, disabled: busy }}
                            onChange={(value) => {
                                setFeedback(null);
                                setValues((current) => ({ ...current, [key]: value }));
                            }} />
                    ))}
                    <SubmitRow>
                        <FormButton id={id} label={submit} isReplaced={ready} disabled={busy} pending={saving} />
                        <div role="status" aria-atomic="true">
                            {saving && <p className="small text-body-secondary mt-2 mb-0">{progress}</p>}
                            {feedback?.ok && (
                                <p className="gf-addon-saved small text-success-emphasis mt-2 mb-0 d-flex align-items-center gap-2">
                                    <i className="bi bi-check-circle-fill" aria-hidden="true"></i>{feedback.message}
                                </p>
                            )}
                        </div>
                        {feedback && !feedback.ok && <p role="alert" className="small text-danger-emphasis mt-2 mb-0">{feedback.message}</p>}
                    </SubmitRow>
                </Rows>
            </form>
        </Section>
    );
}

function Manager({ entries, snapshot, pending, send }) {
    const { t } = useTranslation();
    const repositories = Object.values(snapshot?.repositories || {});
    const versions = repositories.flatMap((repo) => repo.packages?.flatMap((entry) => entry.versions.map((release) => ({ repo, entry, release }))) || []);
    const installed = new Set(entries.map((item) => item.id));
    const busy = Boolean(pending);

    return <>
        <Section title={t("addons.catalog")} sense="info">
            <Rows>
                {versions.length ? versions.map(({ repo, entry, release }) => {
                    const key = `addon-install-${repo.id}-${entry.id}-${release.version}`;
                    const compatible = release.apiVersion === 1;
                    return (
                        <NavRow key={key} id={key} label={entry.name} icon="bi-download" value={release.version}
                            help={installed.has(entry.id) ? t("addons.installed") : !compatible ? t("addons.incompatible") : t("addons.installFrom", { repository: repo.name })}
                            checked={installed.has(entry.id)}
                            opens="action" disabled={busy || installed.has(entry.id) || !compatible} pending={pending === key}
                            onOpen={() => send(key, "/addons/install", "POST", { id: entry.id, repository: repo.id, version: release.version })} />
                    );
                }) : <EmptyRow text={t("addons.emptyCatalog")} />}
            </Rows>
        </Section>
        <Section title={t("addons.repositories")} sense="modify">
            <Rows>
                {repositories.length ? repositories.map((repo) => (
                    <React.Fragment key={repo.id}>
                        <NavRow id={`addon-refresh-${repo.id}`} label={repo.name} help={t("addons.refreshRepository")} icon="bi-arrow-clockwise"
                            value={repo.url} opens="action" disabled={busy} pending={pending === `refresh-${repo.id}`}
                            onOpen={() => send(`refresh-${repo.id}`, "/addons/repositories", "POST", { name: repo.name, url: repo.url })} />
                        <DangerRow id={`addon-repository-${repo.id}`} label={t("addons.removeRepository", { name: repo.name })}
                            question={t("addons.removeRepositoryConfirm")} disabled={busy} pending={pending === `remove-${repo.id}`}
                            onConfirm={() => send(`remove-${repo.id}`, `/addons/repositories/${encodeURIComponent(repo.id)}`, "DELETE")} />
                    </React.Fragment>
                )) : <EmptyRow text={t("addons.emptyRepositories")} />}
            </Rows>
        </Section>
        <ManagerForm id="addon-add-repository" title={t("addons.addRepository")} submit={t("addons.addRepository")}
            fields={[["name", t("addons.repositoryName")], ["url", t("addons.repositoryURL")]]} sense="modify" busy={busy}
            saving={pending === "repository"} progress={t("addons.addingRepository")} success={t("addons.repositoryAdded")}
            onSave={(values) => send("repository", "/addons/repositories", "POST", values, true)} />
        <ManagerForm id="addon-install-image" title={t("addons.installImage")} submit={t("addons.install")}
            fields={[["id", t("addons.addonId")], ["image", t("addons.image")]]} sense="modify" busy={busy}
            saving={pending === "image"} progress={t("addons.installing")} success={t("addons.installSuccess")}
            onSave={(values) => send("image", "/addons/install", "POST", { ...values, id: values.id.trim() }, true)} />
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

    useEffect(() => {
        const request = new AbortController();
        kernel("/addons", { signal: request.signal }).then((result) => {
            if (!request.signal.aborted) setAnswer(result);
        });
        if (canManage) kernel("/addons/manager", { signal: request.signal }).then((result) => {
            if (!request.signal.aborted) setManager(result);
        });
        return () => request.abort();
    }, [canManage, revision]);

    async function send(operation, endpoint, method, data, inline = false) {
        setPending(operation);
        setError("");
        const result = await kernel(endpoint, addonRequest(method, data));
        if (!result.ok && !inline) setError(addonError(result, t));
        setPending("");
        setRevision((value) => value + 1);
        addonsChanged();
        return result;
    }

    const entries = answer?.data || [];

    return (
        <SettingsPage {...text}>
            <Section title={t("addons.installed")} sense="info">
                <Rows>
                    {!answer ? <div role="status"><EmptyRow text={t("addons.loading")} /></div>
                        : !answer.ok ? <div role="alert"><EmptyRow text={t("settings.loadFailed")} /></div>
                        : entries.length ? entries.map(({ id, enabled, name, version }) => (
                            <NavRow key={id} id={`addon-${id}`} label={name || id} value={version} icon="bi-puzzle"
                                help={t(enabled ? "addons.enabled" : "addons.disabled")}
                                checked={enabled}
                                onOpen={() => open(addonPath(id), `addon-${id}`)} />
                        )) : <EmptyRow text={t("addons.empty")} />}
                </Rows>
            </Section>
            {error && <div role="alert"><Note>{error}</Note></div>}
            {canManage && manager && (manager.ok
                ? <Manager entries={entries} snapshot={manager.data} pending={pending} send={send} />
                : <div role="alert"><Note>{t("settings.loadFailed")}</Note></div>)}
        </SettingsPage>
    );
}
