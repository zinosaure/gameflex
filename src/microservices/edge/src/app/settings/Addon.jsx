import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router-dom";
import { DangerRow } from "../bricks/DangerRow.jsx";
import { EmptyRow } from "../bricks/EmptyRow.jsx";
import { InfoRow } from "../bricks/InfoRow.jsx";
import { Listing, useListSearch } from "../bricks/Listing.jsx";
import { Note } from "../bricks/Note.jsx";
import NavRow from "../bricks/NavRow.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { Section } from "../bricks/Section.jsx";
import { SubmitRow } from "../bricks/SubmitRow.jsx";
import { SwitchRow } from "../bricks/SwitchRow.jsx";
import { TextRow } from "../bricks/TextRow.jsx";
import { addonPagePath, addonRequest, addonsChanged } from "../libs/addons.js";
import { kernel } from "../libs/api.js";
import { useAuth } from "../libs/data.jsx";
import { FormButton } from "../ui/Forms.jsx";
import SettingsPage, { useSettingsNavigation } from "./SettingsPage.jsx";

function ActionForm({ action, busy, pending, onRun }) {
    const [values, setValues] = useState({});
    const prefix = `addon-action-${action.id}`;

    return (
        <Section title={action.label} sense="info">
            <form onSubmit={(event) => {
                event.preventDefault();

                if (!busy) {
                    onRun(action.id, values);
                }
            }}>
                <Rows>
                    {action.fields?.map((field) => (
                        <TextRow key={field.id} id={`${prefix}-${field.id}`} label={field.label}
                            value={values[field.id] ?? ""}
                            props={{ required: field.required, maxLength: 256, disabled: busy }}
                            onChange={(value) => setValues((current) => ({ ...current, [field.id]: value }))} />
                    ))}
                    <SubmitRow><FormButton id={prefix} label={action.label} isReplaced pending={pending} disabled={busy} /></SubmitRow>
                </Rows>
            </form>
        </Section>
    );
}

function AddonResult({ result, canGoBack, busy, onOpen, onBack }) {
    const { t } = useTranslation();
    const items = result.items || [];
    const matchingItems = useListSearch(items, (item) => `${item.title} ${item.description || ""}`);

    return (
        <Section title={t("addons.results")} sense="info">
            <Listing items={matchingItems.found} overall={items.length} search={matchingItems.search} onSearch={matchingItems.onSearch}
                placeholder={t("addons.searchResults")} searchKey="addon-result-search" empty={result.message ? null : t("addons.noResults")} head={<>
                {canGoBack && <NavRow id="addon-result-back" opens="action" label={t("addons.previousResults")} onOpen={onBack} disabled={busy} />}
                {result.message && <div role="status"><Note className="px-3 py-2">{result.message}</Note></div>}
            </>} render={(item, index) => item.action ? (
                    <NavRow key={index} id={`addon-result-${index}`} label={item.title} help={item.description}
                        opens="action" disabled={busy}
                        onOpen={() => onOpen(item.action.id, item.action.values || {}, true)} />
                ) : <InfoRow key={index} label={item.description ? item.title : null} value={item.description || item.title} pill={false} />} />
        </Section>
    );
}

function AddonPage({ id, pageId }) {
    const { t } = useTranslation();
    const { isAdmin } = useAuth();
    const navigate = useNavigate();
    const { open } = useSettingsNavigation();
    const [answer, setAnswer] = useState(null);
    const [retry, setRetry] = useState(0);
    const [pending, setPending] = useState("");
    const [error, setError] = useState("");
    const [results, setResults] = useState([]);
    const currentRequest = useRef(null);
    const path = `/addons/${encodeURIComponent(id)}`;

    useEffect(() => {
        const request = new AbortController();

        kernel(path, { signal: request.signal }).then((response) => {
            if (!request.signal.aborted) {
                setAnswer(response);
            }
        });

        return () => {
            request.abort();
        };
    }, [path, retry]);

    useEffect(() => () => {
        currentRequest.current?.abort();
        currentRequest.current = null;
    }, []);

    const addon = answer?.data;
    const manifest = addon?.manifest;
    const page = manifest?.pages?.find((entry) => entry.id === pageId);
    const actions = pageId ? manifest?.actions?.filter((action) => page?.actions.includes(action.id)) : manifest?.actions;
    const result = results.at(-1);
    const busy = Boolean(pending);

    async function send(operation, endpoint, method, body, onSuccess) {
        if (currentRequest.current) {
            return;
        }
        const request = new AbortController();
        currentRequest.current = request;
        setPending(operation);
        setError("");
        const response = await kernel(endpoint, addonRequest(method, body, request.signal));

        if (request.signal.aborted) {
            return;
        }
        currentRequest.current = null;
        setPending("");

        if (response.ok) {
            onSuccess(response.data);
        } else {
            setError(response.errorMessage || t("settings.actionFailed"));

            if (operation === "toggle" || operation === "restart" || operation === "remove") {
                setRetry((current) => current + 1);
                addonsChanged();
            }
        }
    }

    function toggle(enabled) {
        send("toggle", `${path}/enabled`, "PUT", { enabled }, (status) => {
            setAnswer((current) => ({ ...current, data: { ...current.data, ...status } }));
            setResults([]);
            setRetry((current) => current + 1);
            addonsChanged();
        });
    }

    function restart() {
        send("restart", `${path}/restart`, "POST", null, () => {
            setResults([]);
            setRetry((current) => current + 1);
            addonsChanged();
        });
    }

    function remove() {
        send("remove", path, "DELETE", null, () => {
            addonsChanged();
            navigate("/settings/addons", { replace: true });
        });
    }

    function run(action, values, fromResult = false) {
        send(action, `${path}/actions/${encodeURIComponent(action)}`, "POST", values, (data) => {
            setResults((current) => fromResult ? [...current.slice(-9), data] : [data]);
        });
    }

    return (
        <SettingsPage title={page?.label || manifest?.name || addon?.name || id}
            parent={pageId ? (page?.area === "navigation" ? null : "/settings") : "/settings/addons"}
            guides={!pageId ? [["addons"]] : null}>
            {(!pageId || !page) && <Section title={t("addons.status")} sense="info" help={manifest?.description}>
                <Rows>
                    {!answer && <div role="status"><EmptyRow text={t("addons.loading")} /></div>}
                    {answer && !answer.ok && <div role="alert"><EmptyRow text={t("settings.loadFailed")} /></div>}
                    {answer?.ok && pageId && !page && <EmptyRow text={t("addons.unavailable")} />}
                    {(manifest?.version || addon?.version) && <InfoRow label={t("addons.version")} value={manifest?.version || addon.version} />}
                    {addon?.runtime && <InfoRow label={t("addons.containerStatus")}
                        value={t(`addons.runtime.${addon.runtime}`, { defaultValue: t("addons.runtime.unavailable") })} />}
                    {addon?.enabled && !manifest && <NavRow id="addon-retry" icon="bi-arrow-clockwise"
                        label={t("addons.retry")} help={t("addons.unavailable")} opens="action" disabled={Boolean(pending)}
                        onOpen={() => { setAnswer(null); setRetry((current) => current + 1); }} />}
                </Rows>
            </Section>}
            {!pageId && isAdmin && addon && <Section title={t("addons.manage")} sense="modify">
                <Rows>
                    <SwitchRow id="addon-enabled" label={t("addons.activation")} checked={addon.enabled}
                        texts="enabled" disabled={busy} onChange={toggle} />
                    {addon.managed && <NavRow id="addon-restart" icon="bi-arrow-clockwise" label={t("addons.restart")}
                        opens="action" disabled={busy || !addon.enabled} pending={pending === "restart"} onOpen={restart} />}
                </Rows>
            </Section>}
            {error && <div role="alert"><Note>{error}</Note></div>}
            {!pageId && addon?.enabled && !!manifest?.pages?.length && <Section title={t("more")} sense="info">
                <Listing items={manifest.pages} render={(item) => {
                    const key = `addon-page-${item.id}`;

                    return <NavRow key={key} id={key} label={item.label}
                        onOpen={() => open(addonPagePath({ ...item, addonId: id }), key)} />;
                }} />
            </Section>}
            {addon?.enabled && result && <AddonResult result={result} canGoBack={results.length > 1}
                busy={Boolean(pending)} onOpen={run} onBack={() => setResults((current) => current.slice(0, -1))} />}
            {addon?.enabled && actions?.filter((action) => !action.resultOnly).map((action) => (
                <ActionForm key={action.id} action={action} busy={Boolean(pending)} pending={pending === action.id} onRun={run} />
            ))}
            {!pageId && isAdmin && addon?.managed && <Section title={t("danger")} sense="danger">
                <Rows><DangerRow id="addon-remove" label={t("addons.remove")} question={t("addons.removeConfirm")}
                    disabled={busy} pending={pending === "remove"} onConfirm={remove} /></Rows>
            </Section>}
        </SettingsPage>
    );
}

export default function Addon() {
    const { addonId, pageId } = useParams();

    return <AddonPage key={`${addonId}/${pageId || ""}`} id={addonId} pageId={pageId} />;
}
