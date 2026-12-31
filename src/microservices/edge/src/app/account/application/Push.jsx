import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { listNotificationPreferences } from "../../libs/api.js";
import { pushSubscriptionState, secureContext, subscribeToPush, unsubscribeFromPush } from "../../libs/push.js";
import { InfoRow } from "../../bricks/InfoRow.jsx";
import { MultiSelectRow } from "../../bricks/MultiSelectRow.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";

// LES NOTIFICATIONS (profile/settings/Notifications.jsx de la webapp), sur la page Application
// (Application.jsx) : l'abonnement de CET appareil (les invitations, même la page fermée) est un interrupteur en
// tête de la page (usePush) ; cette section dit l'autorisation du navigateur et les types de notification du
// compte — tous grisés, comme dans la webapp : seules les invitations sont envoyées pour l'instant. Sur une
// adresse qui n'est pas sûre (http hors localhost), le navigateur refuse service worker et push : on le dit,
// et l'interrupteur reste grisé plutôt que de faire semblant.

const PERMISSIONS = { granted: "push.permissionGranted", denied: "push.permissionDenied", default: "push.permissionDefault" };
const TYPES = [
    ["general", "push.notifGeneral"],
    ["join_request", "push.notifJoinRequest"],
    ["user_connected", "push.notifUserConnected"],
    ["stream_started", "push.notifStreamStarted"],
    ["maintenance", "push.notifMaintenance"],
];

// L'ABONNEMENT DE CET APPAREIL : son état (`device` : null tant qu'il se lit, true, false, ou « unsupported »),
// et le geste qui l'allume ou l'éteint. `enabled` faux (l'hôte n'a ni comptes ni notifications) : rien ne se lit.
export function usePush(enabled) {
    const { t } = useTranslation();
    const [device, setDevice] = useState(null);
    const permission = typeof Notification !== "undefined" ? Notification.permission : "denied";

    useEffect(() => {
        let cancelled = false;

        if (enabled) {
            pushSubscriptionState().then((state) => !cancelled && setDevice(state)).catch(() => !cancelled && setDevice("unsupported"));
        }

        return () => {
            cancelled = true;
        };
    }, [enabled]);

    // ALLUMER OU ÉTEINDRE, au changement de l'interrupteur (Application.jsx, SaveSection, `#845`) : la réponse lui revient
    // (`{ ok, detail | errorMessage }`), qu'elle montre dans un toast.
    const toggle = async (wanted) => {
        setDevice(wanted);

        if (!wanted) {
            await unsubscribeFromPush().catch(() => {});

            return { ok: true, detail: t("push.disabledToast") };
        }
        const result = await subscribeToPush().catch(() => ({ ok: false }));

        if (result.ok) {
            return { ok: true, detail: t("push.grantedToast") };
        }
        setDevice(result.reason === "unsupported" ? "unsupported" : false);

        return { ok: false, errorMessage: t({ denied: "push.deniedToast", unsupported: "push.unsupported" }[result.reason] || "push.failedToast") };
    };

    return { device, permission, secure: secureContext(), blocked: device === "unsupported" || permission === "denied", toggle };
}

export function PushSection({ push }) {
    const { t } = useTranslation();
    const [preferences, setPreferences] = useState(null);

    useEffect(() => {
        let cancelled = false;
        listNotificationPreferences().then((answer) => {
            if (!cancelled && answer.ok) {
                setPreferences(Object.fromEntries((answer.items || []).map((item) => [item.notification_type, item.enabled])));
            }
        });

        return () => {
            cancelled = true;
        };
    }, []);

    // Pourquoi cet appareil n'en reçoit pas : une adresse qui n'est pas sûre, une autorisation refusée, un navigateur qui ne sait pas.
    const reason = [!push.secure ? t("push.insecure", { origin: location.origin }) : push.permission === "denied" && t("push.permissionDeniedHelp"),
        push.device === "unsupported" && t("push.unsupported")];

    return (
        <Section title={t("settings.items.push.label")} help={t("settings.items.push.help")} sense="modify">
            <Rows>
                <InfoRow label={t("push.browserPermission")} value={t(PERMISSIONS[push.permission] || PERMISSIONS.denied)} help={reason} />
                {preferences && <MultiSelectRow id="pu-types" label={t("push.typesLabel")} note={t("push.notSent")} value={TYPES.map(([key]) => key).filter((key) => preferences[key] !== false)}
                    onChange={() => {}} options={TYPES.map(([key, name]) => ({ value: key, label: t(name), disabled: true }))} />}
            </Rows>
        </Section>
    );
}
