import { useEffect, useState } from "react";
import { kernel } from "./api.js";

const CHANGED = "gameflex:addons-changed";

export function addonsChanged() {
    window.dispatchEvent(new Event(CHANGED));
}

export const addonPath = (id) => `/settings/addons/${encodeURIComponent(id)}`;
export const addonPagePath = ({ addonId, id }) => `${addonPath(addonId)}/pages/${encodeURIComponent(id)}`;

export function addonRequest(method, body, signal) {
    return {
        method,
        signal,
        ...(body && { body: JSON.stringify(body), headers: { "Content-Type": "application/json" } }),
    };
}

export function addonError(answer, t) {
    const keys = {
        addon_unavailable: "unavailable",
        addon_invalid: "invalidPackage",
        addon_conflict: "conflict",
        addon_repo_unavailable: "repositoryUnavailable",
        addon_operation_failed: "operationFailed",
    };
    const key = keys[answer.errorCode];
    return t(key ? `addons.${key}` : "settings.actionFailed");
}

export function useAddonEntries(enabled, area) {
    const [entries, setEntries] = useState([]);
    useEffect(() => {
        if (!enabled) return;
        let request;
        function reload() {
            request?.abort();
            request = new AbortController();
            const { signal } = request;
            kernel("/addons/entries", { signal }).then((answer) => {
                if (!signal.aborted) setEntries(answer.ok ? answer.data : []);
            });
        }
        reload();
        window.addEventListener(CHANGED, reload);
        return () => {
            window.removeEventListener(CHANGED, reload);
            request?.abort();
        };
    }, [enabled]);
    return enabled ? entries.filter((entry) => entry.area === area) : [];
}
