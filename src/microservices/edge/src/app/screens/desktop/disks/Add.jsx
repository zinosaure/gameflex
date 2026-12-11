// Route : /desktop/disks/add — AJOUTER UN DISQUE : son nom et son dossier, vérifiés par le lanceur (disks.go). LES DISQUES
// BRANCHÉS (montés sous /media ou /run/media : GameFlex OS le fait de lui-même, un bureau Linux aussi) se proposent
// d'abord : en choisir un remplit le formulaire — rien à taper à la manette. L'état se relit à l'ouverture de la page,
// pour voir un disque branché depuis.
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import NavRow from "../../../bricks/NavRow.jsx";
import { Rows } from "../../../bricks/Rows.jsx";
import { Section } from "../../../bricks/Section.jsx";
import { ButtonSection, useFormReply } from "../../../bricks/ButtonSection.jsx";
import { TextRow } from "../../../bricks/TextRow.jsx";
import { Form, formContext, FormButton } from "../../../ui/Forms.jsx";
import { DISK_GUIDES } from "../Disks.jsx";
import { call, DesktopPage, useDesktopState } from "../Shared.jsx";
import { toast } from "../../../shell/Shell.jsx";

const DISK_ERRORS = ["disk_name_refused", "disk_not_absolute", "disk_folder_unreadable", "disk_not_a_folder", "disk_name_taken", "disk_already_declared",
    "disk_overlaps", "disk_overlaps_library", "disk_brings_nothing"];

// Le nom proposé pour un disque branché : son étiquette, aux caractères qu'un nom de disque accepte (disks.go, diskName).
const nameOf = (label) => label.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[^A-Za-z0-9]+/, "") || "disk";

export default function DiskAdd() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { state, setState } = useDesktopState();
    const [values, setValues] = useState({ name: "", root: "" });
    const [pending, setPending] = useState(false);
    const form = formContext(values, setValues);
    const reply = useFormReply(values);
    const ready = Boolean(values.name.trim() && values.root.trim());
    const declared = new Set((state.disks || []).map((disk) => disk.root));
    const media = (state.media || []).filter((item) => !declared.has(item.root));

    useEffect(() => {
        call("").then((answer) => answer.ok && setState(answer));
    }, [setState]);

    return (
        <DesktopPage title={t("desktop.diskAdd")} parent="/desktop/disks" guides={DISK_GUIDES}>
            <Form props={{ onSubmit: async (event) => {
                event.preventDefault();

                if (!ready || pending) {
                    return;
                }
                reply.clear();
                setPending(true);
                const answer = await call("/disks", "POST", { name: values.name.trim(), root: values.root.trim() });
                setPending(false);

                if (answer.ok) {
                    setState(answer);
                    toast(t("desktop.diskAdded", { name: values.name.trim() }), "success");
                    navigate("/desktop/disks");
                } else {
                    reply.failed(DISK_ERRORS.includes(answer.code) ? t(`desktop.errors.${answer.code}`, { detail: answer.detail || "" }) : t("settings.actionFailed"));
                }
            } }}>
                {media.length > 0 && (
                    <Section title={t("desktop.diskPlugged")} help={t("desktop.diskPluggedHelp")} sense="add">
                        <Rows>
                            {media.map((item) => (
                                <NavRow key={item.root} id={`dc-media-${item.root}`} icon="bi-usb-drive" label={item.label} value={item.root} opens="action"
                                    checked={values.root === item.root} onOpen={() => setValues({ name: nameOf(item.label), root: item.root })} />
                            ))}
                        </Rows>
                    </Section>
                )}
                <Section title={t("desktop.diskAdd")} help={t("desktop.diskAddText")} sense="add">
                    <Rows>
                        <TextRow id="name" label={t("desktop.diskName")} help={t("desktop.diskNameHelp")} context={form}
                            props={{ autoComplete: "off", placeholder: "games", "data-key": "dc-disk-name" }} />
                        <TextRow id="root" label={t("desktop.diskFolder")} help={t("desktop.diskFolderHelp")} context={form}
                            props={{ autoComplete: "off", placeholder: "/media/games", "data-key": "dc-disk-root" }} />
                    </Rows>
                </Section>
                <ButtonSection state={pending ? t("submit.state.pending") : ready ? t("submit.diskAdd.ready") : t("submit.diskAdd.idle")} reply={reply.view}>
                    <FormButton id="dc-disk-save" label={t("desktop.diskAddConfirm")} isReplaced={ready} pending={pending} />
                </ButtonSection>
            </Form>
        </DesktopPage>
    );
}
