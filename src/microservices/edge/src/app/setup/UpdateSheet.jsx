import React from "react";
import { useTranslation } from "react-i18next";
import { subtitleLines } from "../globals/subtitles.jsx";
import { day, fact, formatSize, playTime } from "../libs/format.js";
import { useButton } from "../libs/ui.js";
import { Sheet } from "../shell/Sheet.jsx";
import { useSetup } from "./Shared.jsx";
import { partOf } from "./updates.js";

// UNE MISE À JOUR QUI DESCEND, AU BAS DE L'ÉCRAN (`#1091` ; le porteur, 2026-12-30, la capture d'une autre de ses applications à l'appui : « tu pourras faire
// un truc comme ça pour les mises à jour de MB, OS, DK, FE? ») : la version, sa barre, ce qui est reçu, le temps qui reste, et « Annuler ». Puis ce qu'elle
// attend : au PC et sur GameFlex OS, un redémarrage ; sur Android, la confirmation du système. Ou ce qui l'a empêchée.
//
// REFERMÉE (B, un toucher à côté), ELLE CONTINUE : la ligne qui l'a lancée dit sa part, et la rouvre. Un seul geste, sur toute la largeur ; à deux, celui sans
// danger est à gauche et garde la lumière.
const leftOf = (seconds) => (seconds < 60 ? `${Math.max(1, Math.ceil(seconds))} s` : playTime(seconds));

export function UpdateSheet({ kind }) {
    const { t, i18n } = useTranslation();
    const button = useButton();
    const { updates } = useSetup();
    const { taken, coming, failure, requested, installed } = updates.kinds[kind];
    const version = installed || taken?.version;
    const title = kind === "interface" ? (taken ? t("setup.interfaceOf", { date: day(taken.builtAt, i18n.language) }) : t("setup.interface"))
        : version ? t("setup.updateValue", { version }) : t("setup.update");
    const step = coming ? t("setup.updateGetting") : failure ? t("setup.updateFailed", { detail: failure }) : t(requested ? "setup.updateRequested" : "setup.updateReady");
    const known = Boolean(coming?.total);
    const next = !coming && Boolean(installed || failure);
    const icon = failure ? "bi-exclamation-triangle" : installed ? "bi-check-lg" : "bi-download";

    return (
        <Sheet label={title} tone={failure ? "rose" : "green"} onClose={() => updates.show(kind, false)} foot={(close) => (
            <div className={`gf-pair ${next ? "gf-pair-25-75" : ""}`}>
                {coming ? (
                    <button type="button" className="btn btn-primary" data-nav data-key="up-cancel" data-sound="back" onClick={() => {
                        updates.cancel(kind);
                        close();
                    }}>{t("settings.cancel")}</button>
                ) : (
                    <button type="button" className={next ? button("other") : "btn btn-primary"} data-nav data-key="up-close" data-sound="back" onClick={close}>
                        {t(installed ? "setup.later" : "close")}
                    </button>
                )}
                {next && (
                    <button type="button" className="btn btn-primary" data-nav data-key={installed ? "up-relaunch" : "up-retry"} onClick={installed ? updates.relaunch : () => updates.install(kind)}>
                        {t(installed ? "setup.relaunch" : "setup.retry")}
                    </button>
                )}
            </div>
        )}>
            <div className="gf-sheet-head">
                <span className="gf-tile" aria-hidden="true"><i className={`bi ${icon}`}></i></span>
                <div>
                    <h2 className="gf-sheet-title">{title}</h2>
                    <p className="gf-sheet-text" role="status">{step}</p>
                </div>
            </div>
            {coming && (
                <div className="gf-sheet-progress">
                    <span className={`gf-progress ${known ? "" : "gf-unknown"}`} style={{ "--v": known ? `${(coming.received / coming.total) * 100}%` : undefined }} role="progressbar"
                        aria-label={title} aria-valuenow={known ? Math.floor((coming.received / coming.total) * 100) : undefined} aria-valuemin="0" aria-valuemax="100"></span>
                    {/* Rien reçu encore : ce qu'elle pèse, seul. */}
                    {subtitleLines(!known ? partOf(coming) || " " : !coming.received ? formatSize(coming.total)
                        : [partOf(coming), fact(t("facts.progress"), t("consoles.receivedOf", { received: formatSize(coming.received), total: formatSize(coming.total) })),
                            coming.left === null ? null : t("setup.updateLeft", { time: leftOf(coming.left) })])}
                </div>
            )}
        </Sheet>
    );
}
