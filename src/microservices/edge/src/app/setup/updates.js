import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { dateTime, formatSize } from "../libs/format.js";
import { toast } from "../shell/Toasts.jsx";
import { call } from "./host.js";

// LES MISES À JOUR, GARDÉES HORS DE LEUR PAGE : elles continuent quand on la quitte, et elle les retrouve en revenant. `app`, l'application elle-même ;
// `interface`, la page de GameFlex seule, là où elle s'installe sans l'application (`state.interface`, chantier 64). Chacune :
//   offer       la version proposée si elle est plus récente ; note, ce que la dernière demande a dit ; busy, une demande est en route ; taken, celle qu'on
//               installe, que la feuille nomme encore quand elle n'est plus à proposer ;
//   coming      ce qui descend, `{ received, total, left }` (`left` : les secondes qui restent, null tant qu'on n'en sait rien) ;
//   failure     ce qui l'a empêchée ; requested, Android demande de confirmer ; installed, la version qui attend un redémarrage ;
//   shown       la feuille qui la suit est ouverte (UpdateSheet.jsx).
const PATHS = { app: "/update", interface: "/interface" };
const QUIET_MS = 6 * 60 * 60 * 1000;
const reasonOf = (answer) => answer.error || (answer.ok ? "" : answer.detail || answer.code || String(answer.status));
const NOTHING = { offer: null, taken: null, note: null, busy: false, coming: null, failure: null, requested: false, installed: null, shown: false };

// LE TEMPS QUI RESTE, au débit des dernières secondes : celui du début ne dit plus rien quand le réseau change. Null avant d'avoir de quoi juger.
const PACE_MS = 5000;
const pace = () => {
    const marks = [];

    return (received, total) => {
        const now = performance.now();
        marks.push({ now, received });

        while (marks.length > 2 && now - marks[0].now > PACE_MS) {
            marks.shift();
        }
        const spent = now - marks[0].now;
        const got = received - marks[0].received;

        return total && spent >= 1000 && got > 0 ? ((total - received) * spent) / got / 1000 : null;
    };
};

// Sa part : « 46 % », ou ce qui est reçu quand le total ne se sait pas.
export const partOf = ({ received, total }) => (total ? `${Math.min(100, Math.floor((received / total) * 100))}\u00a0%` : formatSize(received) || "");

export function useUpdates(state) {
    const { t, i18n } = useTranslation();
    const [kinds, setKinds] = useState({ app: NOTHING, interface: NOTHING });
    const quiet = useRef(0);
    const patch = useCallback((kind, values) => setKinds((all) => ({ ...all, [kind]: { ...all[kind], ...values } })), []);

    const offered = (offer) => t("setup.updateAvailable", { version: offer.version, date: dateTime(offer.builtAt, i18n.language), size: formatSize(offer.size) });
    const search = async (kind) => {
        patch(kind, { busy: true, note: t("setup.updateSearching") });
        const answer = await call(PATHS[kind]);
        const failure = reasonOf(answer);
        patch(kind, {
            busy: false, offer: answer.newer ? answer.offer : null,
            note: failure ? t("setup.updateFailed", { detail: failure }) : answer.newer ? offered(answer.offer) : t(answer.none ? "setup.interfaceNone" : "setup.updateLatest"),
        });
    };

    // INSTALLER, sa progression au fil de la réponse, la feuille ouverte (`shown`). La fin : `done`, elle attend le redémarrage de GameFlex ; `requested`,
    // Android demande de confirmer ; `applied`, elle est en service ; `cancelled`, on l'a arrêtée.
    const install = async (kind, path = PATHS[kind], shown = true) => {
        const left = pace();
        setKinds((all) => ({ ...all, [kind]: { ...NOTHING, offer: all[kind].offer, taken: all[kind].offer, busy: true, coming: { received: 0, total: 0, left: null }, shown } }));
        let end = {};
        const answer = await call(path, "POST", {}, { onLine: (line) => {
            if (line.received === undefined) {
                end = line;
            } else {
                patch(kind, { coming: { ...line, left: left(line.received, line.total) } });
            }
        } });
        const failure = end.error || (answer.code === "update_not_appimage" ? t("setup.updateNotAppImage") : reasonOf(answer));
        const over = { busy: false, coming: null };

        if (end.cancelled) {
            patch(kind, { ...over, shown: false, note: t("setup.updateCancelled") });
        } else if (failure) {
            patch(kind, { ...over, failure, note: t("setup.updateFailed", { detail: failure }) });
        } else if (end.done) {
            patch(kind, { ...over, installed: end.version, offer: null });
        } else if (end.requested) {
            // Refusée dans la question d'Android, elle se propose encore ; acceptée, l'application redémarre sur elle.
            patch(kind, { ...over, requested: true, note: t("setup.updateRequested") });
        } else {
            patch(kind, { ...over, shown: false, offer: null, note: t("setup.interfaceInstalled") });
        }
    };
    const cancel = (kind) => call(PATHS[kind], "DELETE");
    const show = useCallback((kind, shown = true) => patch(kind, { shown }), [patch]);
    const relaunch = async () => {
        const answer = await call("/relaunch", "POST", {});

        if (!answer.ok) {
            toast(t("settings.actionFailed"), "danger");
        }
    };

    // CHERCHER SANS RIEN DIRE, À L'OUVERTURE (le porteur, 2026-11-17 : « c'est possible de faire la recherche des mises à jour auto ? »), et en revenant à la
    // page des heures plus tard : l'application Android la garde ouverte des jours. Une version plus récente marque la ligne « Mise à jour » ; hors ligne,
    // rien ne change. CELLE QU'ON AVAIT LANCÉE AVANT D'OUVRIR GAMEFLEX se retrouve : elle descend encore, ou attend le redémarrage.
    const ready = Boolean(state?.ok) && !state.restricted && !(state.client && state.fixed);
    useEffect(() => {
        if (!ready) {
            return undefined;
        }
        const check = async () => {
            if (document.hidden || Date.now() < quiet.current) {
                return;
            }
            quiet.current = Date.now() + QUIET_MS;
            const answer = await call(PATHS.app);

            if (answer.installed) {
                patch("app", { installed: answer.installed });
            } else if (answer.ok && answer.newer) {
                patch("app", { offer: answer.offer, note: offered(answer.offer) });
                answer.installing && install("app", PATHS.app, false);
            }
        };
        check();
        document.addEventListener("visibilitychange", check);

        return () => document.removeEventListener("visibilitychange", check);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ready, patch]);

    return { kinds, search, install, cancel, show, relaunch };
}
