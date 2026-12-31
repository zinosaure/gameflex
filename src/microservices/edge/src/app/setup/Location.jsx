// Route : /setup/location — L'EMPLACEMENT du dossier GameFlex : où il est, sa place, son accès ; le changer redémarre le serveur. Au PC, un chemin se tape ; là où
// l'hôte a son choix de dossier (`picks`, Android), on le parcourt, et la question dit ce qui arrivera à CE dossier-là.
import React from "react";
import { useTranslation } from "react-i18next";
import { spaceText } from "../libs/format.js";
import { ActionButton } from "../bricks/ActionButton.jsx";
import { CopyField } from "../bricks/CopyField.jsx";
import { InfoRow } from "../bricks/InfoRow.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { Section } from "../bricks/Section.jsx";
import { useConfirm } from "../bricks/use-confirm.jsx";
import { toast } from "../shell/Toasts.jsx";
import { call } from "./host.js";
import { SettingForm, SetupPage, useSetup } from "./Shared.jsx";

const GUIDES = [["library"], ["storage"]];

function MainFolder() {
    const { t } = useTranslation();
    const { state } = useSetup();

    return (
        <Section title={t("setup.mainFolder")} help={t("setup.mainFolderHelp")} sense="info">
            <Rows>
                {state.picks && <CopyField id="dc-folder" label={t("setup.diskFolder")} value={state.library} />}
                <InfoRow label={t("setup.space")} value={spaceText(t, state.space) || t("setup.spaceUnreadable")} />
                {state.access && (
                    <InfoRow label={t("setup.filesAccess")} value={t(state.access === "granted" ? "setup.filesGranted" : "setup.filesDenied")}
                        state={state.access === "granted" ? "success" : "warning"} />
                )}
            </Rows>
        </Section>
    );
}

function Picked() {
    const { t } = useTranslation();
    const { state, save } = useSetup();
    const confirm = useConfirm();
    const move = async (path) => {
        toast(t("setup.moving"), "info");

        if (await save({ library: path })) {
            toast(t("setup.moved"), "success");
        }
    };

    const pick = async () => {
        const { path, holds, code } = await call("/location/pick", "POST");

        if (code) {
            toast(t(`setup.pickErrors.${code}`), "danger");
        } else if (path && holds === "same") {
            toast(t("setup.alreadyThere"), "info");
        } else if (path && holds === "other") {
            confirm({ title: t("setup.unsuitable"), message: `${path}\n\n${t("setup.unsuitableHelp")}`, confirmLabel: t("setup.pickAnother"), onConfirm: () => { pick(); } });
        } else if (path) {
            confirm({ title: t("setup.locationChange"), message: `${path}\n\n${t(holds === "library" ? "setup.moveLibrary" : "setup.moveEmpty")}\n\n${t("setup.moveRestart")}`,
                confirmLabel: t("setup.moveConfirm"), onConfirm: () => { move(path); } });
        }
    };

    return (
        <SetupPage title={t("setup.location")} guides={GUIDES}>
            <MainFolder />
            {state.access === "denied" && (
                <Section title={t("setup.filesAccess")} help={t("setup.filesDeniedHelp")} sense="modify">
                    <ActionButton id="dc-files" label={t("setup.filesAllow")} note={t("setup.filesAllowHelp")} onClick={() => { call("/access", "POST"); }} />
                </Section>
            )}
            <Section title={t("setup.locationChange")} help={t("setup.locationHelp")} sense="modify">
                {/* LE SERVEUR ARRÊTÉ, ses comptes ne se copient pas : le dossier ne change pas sans eux. */}
                <ActionButton id="dc-pick" label={t("setup.locationPick")} note={t(state.running ? "setup.locationPickHelp" : "setup.locationStopped")} kind="other"
                    disabled={!state.running} onClick={pick} />
            </Section>
        </SetupPage>
    );
}

export default function Location() {
    const { t } = useTranslation();
    const { state, save } = useSetup();

    return state.picks ? <Picked /> : <SettingForm field="library" title={t("setup.location")} help={t("setup.locationHelp")} guides={GUIDES} lead={<MainFolder />}
        apply={(value, refused) => save({ library: value }, refused)} />;
}
