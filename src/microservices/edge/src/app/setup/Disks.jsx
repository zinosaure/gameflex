// Route : /setup/disks — LES DISQUES : d'autres dossiers de jeux de cette machine, rangés comme la
// bibliothèque ; une ligne par disque, qui s'ouvre sur place (`?open=` ; BandRow, le porteur, 2026-12-29) : son accès, le retirer ;
// puis « Plus » : Ajouter.
import React from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { fact, spaceText } from "../libs/format.js";
import { BandRow } from "../bricks/BandRow.jsx";
import { DangerRow } from "../bricks/DangerRow.jsx";
import { EmptyRow } from "../bricks/EmptyRow.jsx";
import { InfoRow } from "../bricks/InfoRow.jsx";
import NavRow from "../bricks/NavRow.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { Section } from "../bricks/Section.jsx";
import { useOpenRow } from "../settings/SettingsPage.jsx";
import { toast } from "../shell/Toasts.jsx";
import { call } from "./host.js";
import { SetupPage, useSetup } from "./Shared.jsx";

export const DISK_GUIDES = [["storage", "more-disks-of-games"]];

export default function Disks() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { state, setState } = useSetup();
    const { row, close } = useOpenRow();
    const disks = state.disks || [];

    const remove = async (disk) => {
        const answer = await call(`/disks/${encodeURIComponent(disk.name)}`, "DELETE");

        toast(answer.ok ? t("setup.diskRemoved", { name: disk.name }) : t("settings.actionFailed"), answer.ok ? "success" : "danger");
        if (answer.ok) {
            close();
            setState(answer);
        }
    };

    return (
        <SetupPage title={t("setup.disks")} guides={DISK_GUIDES}>
            <Section title={t("setup.disksTitle")} help={t("setup.disksHelp")} sense="modify">
                <Rows>
                    {disks.length === 0 ? <EmptyRow icon="bi-device-hdd" text={t("setup.disksNone")} /> : disks.map((disk) => (
                        <BandRow key={disk.name} id={`dc-disk-${disk.name}`} label={disk.name}
                            help={[fact(t("setup.diskFolder"), disk.root), disk.present ? fact(t("setup.space"), spaceText(t, disk) || t("setup.spaceUnreadable")) : t("setup.diskAbsent")]}
                            {...row(disk.name)}>
                            {disk.present && <InfoRow label={t("setup.diskAccess")} value={t(disk.writable ? "setup.diskReadWrite" : "setup.diskReadOnly")} />}
                            <DangerRow id="dc-disk-remove" label={t("setup.diskRemove")} help={t("setup.diskRemoveHelp")} question={t("setup.diskRemoveConfirm")}
                                confirmLabel={t("setup.remove")}
                                onConfirm={() => remove(disk)} />
                        </BandRow>
                    ))}
                </Rows>
            </Section>
            <Section title={t("setup.more")} help={t("setup.disksMoreHelp")} sense="add">
                <Rows>
                    <NavRow id="dc-disk-add" label={t("setup.diskAdd")} help={t("setup.diskAddHelp")} onOpen={() => navigate("/disks/add")} />
                </Rows>
            </Section>
        </SetupPage>
    );
}
