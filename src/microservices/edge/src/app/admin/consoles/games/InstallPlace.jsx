import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ButtonSection, useFormReply } from "../../../bricks/ButtonSection.jsx";
import { DownloadRow } from "../../../bricks/DownloadRow.jsx";
import { Rows } from "../../../bricks/Rows.jsx";
import { Section } from "../../../bricks/Section.jsx";
import { useConfirm } from "../../../bricks/use-confirm.jsx";
import { fetchInstalls, fetchInstallsPlaces, movePCInstall } from "../../../libs/api.js";
import { followDownload, useDownloads } from "../../../libs/downloads.js";
import { toast } from "../../../shell/Toasts.jsx";
import { Form, FormButton } from "../../../ui/Forms.jsx";
import { PlaceChoice, placeName, PlaceSpace } from "../InstallsPlaces.jsx";

// L'EMPLACEMENT D'UN JEU PC INSTALLÉ (`#1065` ; le porteur, 2026-12-28 : « est-ce que c'est possible de changer l'emplacement des
// jeux installés pour PC ? »), dans sa fiche (Game.jsx) : le choix et la capacité de la pré-installation (InstallsPlaces.jsx), puis
// « Déplacer », confirmé. La copie est une tâche suivie : sa ligne prend la place du choix tant qu'elle dure, et se lit aussi dans En
// direct › Notifications. Arrivé, le jeu a sa fiche au nouvel emplacement (`onMoved`, si l'on est encore sur l'ancienne).
//
// Un jeu sans installateur reste avec sa source : rien à choisir, et la section le dit.
export function InstallPlace({ name, disk, sizeBytes, onMoved }) {
    const { t } = useTranslation();
    const confirm = useConfirm();
    const [places, setPlaces] = useState(undefined);
    const [installs, setInstalls] = useState([]);
    const [to, setTo] = useState(disk);
    const [sending, setSending] = useState(false);
    const reply = useFormReply(to);
    const running = useDownloads().find((entry) => entry.key === `move:pc:${disk}:${name}`) || null;
    const here = useRef(true);

    useEffect(() => {
        here.current = true;
        fetchInstallsPlaces().then((answer) => here.current && setPlaces(answer.ok ? answer.data?.places || [] : []));
        fetchInstalls("pc").then((answer) => here.current && setInstalls((answer.data?.entries || []).filter((entry) => entry.name === name)));

        return () => {
            here.current = false;
        };
    }, [name, disk]);

    const portable = installs.some((entry) => (entry.disk || "") === disk && entry.portable);
    const taken = installs.map((entry) => entry.disk || "").filter((place) => place !== disk);
    const chosen = (places || []).find((place) => place.disk === to);
    const alone = (places || []).length < 2;
    const full = Boolean(chosen?.totalBytes) && to !== disk && chosen.freeBytes < sizeBytes;
    const ready = !portable && !alone && to !== disk && !taken.includes(to) && !full;
    const state = sending ? t("submit.state.pending") : places === undefined ? t("settings.loading") : portable ? t("pcGames.placeNotNeeded")
        : alone ? t("submit.pcMove.alone") : to === disk ? t("submit.pcMove.none") : taken.includes(to) ? t("submit.pcMove.taken")
            : full ? t("submit.pcMove.full") : t("submit.pcMove.ready");

    const move = async () => {
        reply.clear();
        setSending(true);
        const answer = await movePCInstall(name, disk, to);

        if (here.current) {
            setSending(false);
        }
        if (!answer.ok || !answer.data?.downloadId) {
            reply.failed(answer.errorMessage || t("installs.moveFailed", { name }));

            return;
        }
        toast(t("installs.moving", { name, place: placeName(t, to) }), "success");
        const done = await followDownload(answer.data.downloadId);

        if (done.ok) {
            toast(t("installs.moved", { name, place: placeName(t, to) }), "success");
        } else if (done.cancelled) {
            toast(t("installs.moveCancelled", { name }), "info");
        } else if (here.current) {
            // Un échec reste sous les yeux de qui est encore là ; un toast s'en va.
            reply.failed(done.errorMessage || t("installs.moveFailed", { name }));
        } else {
            toast(done.errorMessage || t("installs.moveFailed", { name }), "danger");
        }
        if (done.ok && here.current) {
            onMoved(to);
        }
    };

    const ask = (event) => {
        event.preventDefault();

        if (ready && !sending) {
            confirm({ title: t("installs.move"), message: t("installs.moveConfirm", { name, place: placeName(t, to) }), confirmLabel: t("installs.move"), onConfirm: move });
        }
    };

    if (running) {
        return (
            <Section title={t("installs.place")} help={t("installs.placeHelp")} sense="modify">
                <Rows>
                    <DownloadRow entry={running} id="gm-moving" label={name} />
                </Rows>
            </Section>
        );
    }

    return (
        <Form props={{ onSubmit: ask }}>
            <Section title={t("installs.place")} help={t("installs.placeHelp")} sense="modify">
                <Rows>
                    <PlaceChoice id="gm-place" places={places || []} value={to} onChange={setTo} taken={taken} disabled={portable || alone}
                        help={t(portable ? "pcGames.placeNotNeeded" : "installs.placeChoiceHelp")} />
                    <PlaceSpace places={places || []} value={to} />
                </Rows>
            </Section>
            <ButtonSection state={state} reply={reply.view}>
                <FormButton id="gm-move" label={t("installs.move")} isReplaced pending={sending} disabled={!ready} />
            </ButtonSection>
        </Form>
    );
}
