// Route : /setup/disks/add — AJOUTER UN DISQUE : son nom et son dossier, vérifiés par l'hôte (cmd/desktop/disks.go, Library.java). LES DISQUES
// BRANCHÉS (`media` : montés sous /media ou /run/media, GameFlex OS le fait de lui-même, un bureau Linux aussi ; une clé, une carte SD sur Android) se
// proposent d'abord : en choisir un remplit le formulaire — rien à taper à la manette. Celui qui ne peut pas servir dit pourquoi (`problem`). Là où l'hôte a son
// choix de dossier (`picks`), « Un dossier… » le remplit aussi. L'état se relit à l'ouverture de la page, pour voir un disque branché depuis.
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import NavRow from "../../bricks/NavRow.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { ButtonSection, useFormReply } from "../../bricks/ButtonSection.jsx";
import { TextRow } from "../../bricks/TextRow.jsx";
import { Form, formContext, FormButton } from "../../ui/Forms.jsx";
import { DISK_GUIDES } from "../Disks.jsx";
import { call } from "../host.js";
import { SetupPage, useSetup } from "../Shared.jsx";
import { toast } from "../../shell/Toasts.jsx";

const DISK_ERRORS = ["disk_name_refused", "disk_not_absolute", "disk_folder_unreadable", "disk_not_a_folder", "disk_name_taken", "disk_already_declared",
    "disk_overlaps", "disk_overlaps_library", "disk_brings_nothing"];

// Le nom proposé pour un disque branché : son étiquette, aux caractères qu'un nom de disque accepte (disks.go, diskName).
const nameOf = (label) => label.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[^A-Za-z0-9]+/, "") || "disk";

export default function DiskAdd() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { state, setState } = useSetup();
    const [values, setValues] = useState({ name: "", root: "" });
    const [pending, setPending] = useState(false);
    const form = formContext(values, setValues);
    const reply = useFormReply(values);
    const ready = Boolean(values.name.trim() && values.root.trim());
    const declared = new Set((state.disks || []).map((disk) => disk.root));
    const media = (state.media || []).filter((item) => !declared.has(item.root));
    const example = state.picks ? "/storage/emulated/0/games" : "/media/games";

    useEffect(() => {
        call("").then((answer) => answer.ok && setState(answer));
    }, [setState]);

    const pick = async () => {
        const { name, root, code } = await call("/disks/pick", "POST");

        if (code) {
            toast(t(`setup.pickErrors.${code}`), "danger");
        } else if (root) {
            setValues({ name, root });
        }
    };

    return (
        <SetupPage title={t("setup.diskAdd")} parent="/disks" guides={DISK_GUIDES}>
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
                    toast(t("setup.diskAdded", { name: values.name.trim() }), "success");
                    navigate("/disks");
                } else {
                    reply.failed(DISK_ERRORS.includes(answer.code) ? t(`setup.errors.${answer.code}`, { detail: answer.detail || "" }) : t("settings.actionFailed"));
                }
            } }}>
                {(media.length > 0 || state.picks) && (
                    <Section title={t("setup.diskPlugged")} help={t("setup.diskPluggedHelp")} sense="add">
                        <Rows>
                            {media.map((item) => (
                                <NavRow key={item.root || item.label} id={`dc-media-${item.root || item.label}`} label={item.label} value={item.root}
                                    help={item.problem ? t(`setup.diskProblems.${item.problem}`) : item.readOnly ? t("setup.diskReadOnly") : null} disabled={Boolean(item.problem)}
                                    opens="action" icon="bi-check2-circle" checked={values.root === item.root} onOpen={() => setValues({ name: nameOf(item.label), root: item.root })} />
                            ))}
                            {state.picks && <NavRow id="dc-disk-pick" label={t("setup.diskPick")} help={t("setup.diskPickHelp")} opens="action" icon="bi-folder2-open" onOpen={pick} />}
                        </Rows>
                    </Section>
                )}
                <Section title={t("setup.diskAdd")} help={t("setup.diskAddText")} sense="add">
                    <Rows>
                        <TextRow id="name" label={t("setup.diskName")} help={t("setup.diskNameHelp")} context={form}
                            props={{ autoComplete: "off", placeholder: "games", "data-key": "dc-disk-name" }} />
                        <TextRow id="root" label={t("setup.diskFolder")} help={t("setup.diskFolderHelp", { example })} context={form}
                            props={{ autoComplete: "off", placeholder: example, "data-key": "dc-disk-root" }} />
                    </Rows>
                </Section>
                <ButtonSection state={pending ? t("submit.state.pending") : ready ? t("submit.diskAdd.ready") : t("submit.diskAdd.idle")} reply={reply.view}>
                    <FormButton id="dc-disk-save" label={t("setup.diskAddConfirm")} isReplaced={ready} pending={pending} />
                </ButtonSection>
            </Form>
        </SetupPage>
    );
}
