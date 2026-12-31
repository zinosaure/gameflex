// Route : /setup/update — LA MISE À JOUR (updates.js) : la version en service ; chercher, puis — plus récente — l'installer, suivie dans une feuille au bas
// de l'écran (UpdateSheet.jsx) ; refermée, sa ligne dit où elle en est, et la rouvre. Au PC, « Redémarrer GameFlex » passe dessus ; Android demande de
// confirmer, et remplace l'application.
//
// L'INTERFACE, SEULE (chantier 64 ; le porteur, 2026-11-18 : « C'est soit on met à jour l'interface en rajoutant un .zip ou soit on recherche la mise à jour
// depuis les sources officielles »), là où elle ne vient pas avec l'application : la chercher, prendre un fichier, revenir à celle de l'application.
import React from "react";
import { useTranslation } from "react-i18next";
import { fact, day } from "../libs/format.js";
import { toast } from "../shell/Toasts.jsx";
import { ActionButton } from "../bricks/ActionButton.jsx";
import { InfoRow } from "../bricks/InfoRow.jsx";
import NavRow from "../bricks/NavRow.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { Section } from "../bricks/Section.jsx";
import { useConfirm } from "../bricks/use-confirm.jsx";
import { call } from "./host.js";
import { SetupPage, useSetup } from "./Shared.jsx";
import { partOf } from "./updates.js";

// CE QUE DIT LE BOUTON D'UNE MISE À JOUR : ce qui descend (il rouvre sa feuille), sinon la version à installer, sinon chercher.
const actionLabel = (t, { coming, offer }, check) => (coming ? t("setup.updateComing", { part: partOf(coming) }) : offer ? t("setup.updateInstall", { version: offer.version }) : t(check));

function Interface() {
    const { t, i18n } = useTranslation();
    const { state, updates } = useSetup();
    const confirm = useConfirm();
    const { version, builtAt, source } = state.interface;
    const { offer, note, busy, coming } = updates.kinds.interface;

    // UN FICHIER : l'hôte le fait choisir et le lit ; fait pour une autre version de l'application, il ne s'installe qu'en le sachant.
    const pick = async () => {
        const answer = await call("/interface/file", "POST");

        if (answer.picked && answer.fits) {
            updates.install("interface", "/interface/file/install", false);
        } else if (answer.picked) {
            confirm({ title: t("setup.interfaceForeign"), message: t("setup.interfaceForeignMessage"), confirmLabel: t("setup.interfaceInstallFile"),
                onConfirm: () => { updates.install("interface", "/interface/file/install", false); } });
        } else if (!answer.ok) {
            toast(t("setup.updateFailed", { detail: answer.detail || answer.status }), "danger");
        }
    };

    return (
        <Section title={t("setup.interface")} help={t("setup.interfaceHelp")} sense="modify">
            <Rows>
                <InfoRow label={t("setup.interfaceCurrent")}
                    value={[version, fact(t("setup.version"), builtAt ? day(builtAt, i18n.language) : ""), t(`setup.interfaceSources.${source}`)].filter(Boolean)} />
                <NavRow id="dc-interface-action" label={actionLabel(t, updates.kinds.interface, "setup.interfaceCheck")}
                    help={note} opens="action" icon={coming || offer ? "bi-download" : "bi-arrow-repeat"} pending={busy && !coming}
                    onOpen={() => (coming ? updates.show("interface") : offer ? updates.install("interface") : updates.search("interface"))} />
                <NavRow id="dc-interface-file" label={t("setup.interfaceFile")} help={t("setup.interfaceFileHelp")} opens="action" icon="bi-file-earmark-zip" disabled={busy} onOpen={pick} />
                <NavRow id="dc-interface-back" label={t("setup.interfaceBack")} help={t("setup.interfaceBackHelp")} opens="confirm" disabled={busy || source === "apk"}
                    onOpen={() => confirm({ title: t("setup.interfaceBack"), message: t("setup.interfaceBackMessage"), confirmLabel: t("setup.interfaceBackConfirm"),
                        onConfirm: () => { updates.install("interface", "/interface/back"); } })} />
            </Rows>
        </Section>
    );
}

export default function Update() {
    const { t, i18n } = useTranslation();
    const { state, updates } = useSetup();
    const { offer, note, busy, coming, installed } = updates.kinds.app;

    return (
        <SetupPage title={t("setup.update")} guides={[["update"]]}>
            <Section title={t("setup.thisApp")} help={t("setup.thisAppHelp")} sense="info">
                <Rows>
                    <InfoRow label={t("setup.version")} value={state.version} />
                    {state.builtAt && <InfoRow label={t("setup.built")} value={day(state.builtAt, i18n.language)} />}
                </Rows>
            </Section>
            <Section title={t("setup.update")} help={t(state.fixed ? "setup.updateNotAppImage" : "setup.updateSectionHelp")} sense="play">
                {installed ? (
                    <ActionButton id="dc-relaunch" label={t("setup.relaunch")} note={t("setup.relaunchHelp", { version: installed })} onClick={updates.relaunch} />
                ) : (
                    <ActionButton id="dc-update-action" label={actionLabel(t, updates.kinds.app, "setup.updateCheck")}
                        note={note} pending={busy && !coming} disabled={Boolean(offer) && Boolean(state.fixed)}
                        onClick={() => (coming ? updates.show("app") : offer ? updates.install("app") : updates.search("app"))} />
                )}
            </Section>
            {state.interface && <Interface />}
        </SetupPage>
    );
}
