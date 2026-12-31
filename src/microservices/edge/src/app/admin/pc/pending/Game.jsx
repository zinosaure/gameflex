// Route : /admin/pc/pending/<référence>[?source=<disque>] — la pré-installation d'un jeu PC.
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ButtonSection, useFormReply } from "../../../bricks/ButtonSection.jsx";
import { DangerRow } from "../../../bricks/DangerRow.jsx";
import { DangerSection } from "../../../bricks/DangerSection.jsx";
import { EmptyState } from "../../../bricks/EmptyState.jsx";
import { GameImages } from "../../../bricks/GameImages.jsx";
import { InfoRow } from "../../../bricks/InfoRow.jsx";
import { Loading } from "../../../bricks/Loading.jsx";
import NavRow from "../../../bricks/NavRow.jsx";
import { Rows } from "../../../bricks/Rows.jsx";
import { Section } from "../../../bricks/Section.jsx";
import { SelectRow } from "../../../bricks/SelectRow.jsx";
import { SwitchRow } from "../../../bricks/SwitchRow.jsx";
import { useConfirm } from "../../../bricks/use-confirm.jsx";
import { confirmPCInstall, deleteInstall, deleteRom, fetchInstallPrograms, fetchInstallsPlaces, gamePreset, markPCPortable } from "../../../libs/api.js";
import { useAuth, useData } from "../../../libs/data.jsx";
import { followDownload } from "../../../libs/downloads.js";
import { formatSize, gameIdOf } from "../../../libs/format.js";
import { useGameMetadata } from "../../../libs/metadata.js";
import { playPath, useLaunch } from "../../../libs/play.js";
import { LaunchOver } from "../../../screens/play/Launch.jsx";
import { coreChoice, streamOf, streamSizesOf, useConsoleFacts } from "../../../screens/library/GameSettings.jsx";
import { PlaceChoice, placeName, PlaceSpace } from "../../consoles/InstallsPlaces.jsx";
import { paramInLanguage } from "../../consoles/params/Emulator.jsx";
import { Form, FormButton } from "../../../ui/Forms.jsx";
import SettingsPage, { NotFound, useSettingsNavigation } from "../../../settings/SettingsPage.jsx";
import { PC_PENDING } from "../../Pc.jsx";
import { readPending } from "../Pending.jsx";
import { Steps } from "./Steps.jsx";
import { toast } from "../../../shell/Toasts.jsx";

// LA PRÉ-INSTALLATION D'UN JEU PC (chantier 99), pour tout jeu de « Jeux à installer », installé ou non. Le porteur, 2026-12-06 : « Quand on clique dessus ça ouvre le préinstall avec la
// possibilité de choisir aussi l'emplacement, les paramètres et les infos. Ensuite quand on fait continuer ça ouvre le
// streamex pour installer le jeu. C'est pour ça que seuls les administrateurs peuvent faire ça » ; et, pour un jeu qui
// n'a pas d'installateur : « dans le préinstall on rajoute le switch "jeu sans installeur" ce qui va signaler le jeu
// comme jeu installé sans passer par l'écran d'installation ».
//   - Détails : installé ou non, l'identifiant, la provenance et la taille, rien d'autre (le porteur : « enlève les
//     informations superflues dans détails ») ;
//   - Installateur : « Jeu sans installeur », dans sa propre section (le porteur : « Ça ne doit pas être dans la section
//     installation »), avant ce qu'il grise ; décoché par défaut ; et « Installer en plusieurs étapes » (`#1103` ; le porteur, 2026-12-31 : « ça doit être une
//     option qu'on choisit avant l'installation »), éteint d'office, sauf si la dernière installation en avait ;
//   - Étapes : les programmes à lancer et leur ordre (Steps.jsx), grisées sans cette option ;
//   - Paramètres : l'émulateur et le préréglage du jeu (ceux de son engrenage, GameSettings.jsx), pour l'installation ;
//     grisés pour un jeu sans installateur, qui n'en a pas ;
//   - Installation, un formulaire (le porteur : « dans la section installation tu rajoutes le selectbox "emplacement" et
//     le bouton "continuer" ou "sauvegarder" ») :
//       l'emplacement, et la place qu'il y reste (InstallsPlaces.jsx) — un emplacement où le jeu est déjà installé se
//       choisit : le bouton demande alors de confirmer la réinstallation (le porteur : « quand on veut réinstaller un
//       jeu sur le même emplacement, ça demande une confirmation avant d'ouvrir le streamex installation ») ; grisé sans
//       installateur (« Les jeux sans installeur n'ont pas besoin de connaître l'emplacement […] si on active Jeu sans
//       installateur alors le selectbox se disabled ») : le jeu reste là où est sa source ;
//       le bouton « Lancer l'installation » : l'installateur dans une partie (son écran de lancement, puis sa page, qui ramène ici en
//       partant), ou « Sauvegarder » : le jeu marqué installé, où est sa source ;
//   - Mises à jour (correctif A ; le porteur, 2026-12-06 : « tu as pensé comment on peut faire pour installer les mise à
//     jour ? », puis A), pour un jeu installé par son installateur : les programmes du dossier updates de sa source,
//     un par emplacement où il l'est ; chacun s'installe dans une partie, confirmée d'abord ;
//   - Danger : retirer la source, et supprimer une installation inachevée — Réglages › Consoles › PC › Installations,
//     qui les montrait, est retirée (le porteur : « les installations se font que sur réglages > PC > jeux à
//     installer »).
export default function PendingGame() {
    const { t, i18n } = useTranslation();
    const confirm = useConfirm();
    const navigate = useNavigate();
    const location = useLocation();
    const { reference } = useParams();
    const [query] = useSearchParams();
    const source = query.get("source") || "";
    const { back } = useSettingsNavigation();
    const { consoles, refreshCounts } = useData();
    const { user } = useAuth();
    const launcher = useLaunch();
    const facts = useConsoleFacts("pc");
    const pc = (consoles || []).find((entry) => entry.id === "pc") || null;
    const [entry, setEntry] = useState(() => location.state?.entry || undefined);
    const [places, setPlaces] = useState(undefined);
    const [disk, setDisk] = useState(null);
    const [portable, setPortable] = useState(null);
    const [core, setCore] = useState("");
    const [presetForm, setPresetForm] = useState(undefined);
    const [presetValues, setPresetValues] = useState({});
    const [busy, setBusy] = useState(false);
    // CE QUE SA SOURCE PEUT LANCER (fetchInstallPrograms : undefined en lecture, null quand elle ne se lit pas), l'option et les étapes choisies.
    const [plan, setPlan] = useState(undefined);
    const [several, setSeveral] = useState(null);
    const [steps, setSteps] = useState(null);
    const reply = useFormReply([disk, portable, core, presetValues, several, steps]);
    const metadata = useGameMetadata("pc", entry?.reference, { title: entry?.title, ...(source ? { disk: source } : {}) });
    const language = (i18n.language || "en").split("-")[0];

    // Un lien direct, un rechargement : la source relue.
    useEffect(() => {
        if (entry === undefined) {
            readPending().then((answer) => setEntry(answer.entries.find((other) => other.reference === reference && (other.disk || "") === source) || null));
        }
        let cancelled = false;
        fetchInstallsPlaces().then((answer) => !cancelled && setPlaces(answer.ok ? answer.data?.places || [] : null));
        fetchInstallPrograms(reference, source).then((answer) => !cancelled && setPlan(answer.ok ? answer.data : null));

        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [reference, source]);

    const taken = entry?.installedOn || [];
    const free = (places || []).filter((place) => !taken.includes(place.disk));
    // Par défaut, l'emplacement de sa source s'il est libre, sinon le premier libre, sinon celui de sa source (installé
    // partout : une réinstallation) ; « Jeu sans installeur » décoché (le porteur, 2026-12-06 : « doit être par défaut à
    // unchecked ») : c'est l'administrateur qui le dit.
    const chosenDisk = disk ?? (free.find((place) => place.disk === source) || free[0])?.disk ?? source;
    const withoutInstaller = portable ?? false;
    const reinstall = !withoutInstaller && taken.includes(chosenDisk);
    // EN PLUSIEURS ÉTAPES : il faut au moins deux programmes.
    const programs = plan?.programs || [];
    const alone = programs.length < 2;
    const inSteps = !withoutInstaller && !alone && (several ?? plan.several);
    const chosenSteps = steps ?? plan?.steps ?? [];
    const cores = pc ? coreChoice(pc, facts, { key: `pc-games/${reference}` }, null) : { names: [], selected: "" };
    // L'émulateur de sa dernière installation d'office, qu'une installation inachevée reprend ; sinon celui de la console.
    const chosenCore = core || (cores.names.includes(plan?.core) && cores.installed(plan.core) ? plan.core : cores.selected);

    // Le préréglage du jeu, pour l'émulateur choisi (comme son engrenage) ; celui de la fois d'avant se sait avec ce que la source peut lancer.
    const known = plan !== undefined;
    useEffect(() => {
        setPresetForm(undefined);
        setPresetValues({});
        if (!entry || !chosenCore || !known) {
            return undefined;
        }
        let cancelled = false;
        gamePreset("pc", entry.reference, chosenCore, source ? { disk: source } : {}).then((answer) => !cancelled && setPresetForm(answer.ok ? answer.data : null));

        return () => {
            cancelled = true;
        };
    }, [entry, chosenCore, source, known]);

    const presetRow = (raw) => {
        const param = paramInLanguage(raw, language);
        const id = `pp-param-${param.id}`;
        const value = param.id in presetValues ? presetValues[param.id] : param.value;
        const choose = (chosen, initial) => setPresetValues((current) => {
            const next = { ...current };

            if (chosen === initial) {
                delete next[param.id];
            } else {
                next[param.id] = chosen;
            }

            return next;
        });

        return param.type === "switch"
            ? <SwitchRow key={id} id={id} label={param.label} help={param.description} checked={Boolean(value)} disabled={withoutInstaller}
                onChange={(on) => choose(on, param.value)} />
            : <SelectRow key={id} id={id} label={param.label} help={param.description} value={String(value ?? "")} disabled={withoutInstaller}
                onChange={(chosen) => choose(chosen, String(param.value ?? ""))} options={(param.options || []).map((option) => ({ value: String(option.value), label: option.label }))} />;
    };

    const proceed = async (event) => {
        event.preventDefault();
        if (blocked || busy) {
            return;
        }
        if (withoutInstaller) {
            reply.clear();
            setBusy(true);
            const answer = await markPCPortable(entry.reference, source);
            setBusy(false);

            if (!answer.ok) {
                reply.failed(answer.errorMessage || t("settings.actionFailed"));

                return;
            }
            toast(t("pcGames.marked", { name: entry.title, place: placeName(t, source) }), "success");
            refreshCounts();
            back(PC_PENDING);

            return;
        }
        if (reinstall) {
            confirm({ title: t("pcGames.reinstall"), message: t("pcGames.reinstallConfirm", { name: entry.title, place: placeName(t, chosenDisk) }),
                confirmLabel: t("pcGames.reinstall"), onConfirm: () => install() });

            return;
        }
        install();
    };

    // L'installateur dans une partie — ou une mise à jour (`update`, sur l'emplacement `on`) : son écran de lancement,
    // puis sa page, qui ramène ici en partant.
    const install = async ({ on = chosenDisk, update = "" } = {}) => {
        const choices = Object.keys(presetValues).length ? { values: presetValues, mods: {} } : null;
        const result = await launcher.start({ console: pc, rom: { title: entry.title, reference: entry.reference }, core: chosenCore, choices,
            install: { disk: on, ...(update ? { update } : inSteps ? { steps: chosenSteps } : {}) }, settings: streamOf("pc", streamSizesOf(pc)), username: user?.username });

        if (result.ok) {
            launcher.close();
            navigate(playPath(result.sessionId, { play: true, launch: result.launchId }), { state: { back: PC_PENDING, game: result.game } });
        }
    };

    // Une mise à jour : confirmée, puis installée dans une partie, sur l'installation de cet emplacement.
    const askUpdate = (update, on) => confirm({ title: t("pcGames.updateTitle"), message: t("pcGames.updateConfirm", { update, name: entry.title, place: placeName(t, on) }),
        confirmLabel: t("pcGames.updateGo"), onConfirm: () => install({ on, update }) });
    const unfinished = entry?.unfinished || [];

    // Une installation inachevée, dite bonne (elle rejoint les jeux installés de son emplacement) ou pas (supprimée).
    const settleUnfinished = async (other, good) => {
        const place = placeName(t, other.disk);
        const answer = good ? await confirmPCInstall(other.name, other.disk) : await deleteInstall("pc", other.name, other.disk);

        if (!answer.ok) {
            toast(answer.errorMessage || t("settings.actionFailed"), "danger");

            return;
        }
        toast(good ? t("pcGames.unfinishedConfirmed", { name: entry.title, place }) : t("pcGames.unfinishedRemoved", { place }), "success");
        refreshCounts();
        readPending().then((next) => setEntry(next.entries.find((found) => found.reference === reference && (found.disk || "") === source) || null));
    };
    const updatable = entry?.updatable || [];
    const updates = entry?.updates || [];

    const ready = Boolean(entry) && places !== undefined && known;
    // Le bouton s'éteint quand il n'y a rien à faire : sans installateur, déjà installé où est sa source.
    const blocked = !pc || !ready || (withoutInstaller && taken.includes(source)) || (inSteps && !chosenSteps.length);
    // Ce que fera le bouton, ou pourquoi il est éteint (`#844`).
    const installState = busy ? t("submit.state.pending") : !pc ? t("submit.pcInstall.unavailable") : !ready ? t("settings.loading")
        : withoutInstaller ? (taken.includes(source) ? t("submit.pcInstall.done") : t("submit.pcInstall.readyPortable"))
            : inSteps ? (chosenSteps.length ? t("submit.pcInstall.readySteps", { count: chosenSteps.length }) : t("submit.pcInstall.noStep"))
                : reinstall ? t("submit.pcInstall.readyReinstall") : t("submit.pcInstall.ready");

    return (
        <SettingsPage title={entry?.title || t("pcGames.pending")} parent={PC_PENDING} guides={[["consoles"]]}>
            {entry === undefined || (entry && places === undefined) ? <Section><Loading /></Section> : entry === null ? <NotFound /> : (
                <>
                    <GameImages consoleId="pc" reference={entry.reference} game={{ title: entry.title, ...(source ? { disk: source } : {}) }} />
                    <Section title={t("details")} help={t("pcGames.detailsHelp")} sense="info">
                        <Rows>
                            {/* Installé nulle part, mais commencé quelque part : « Inachevée » (le porteur, 2026-12-09). */}
                            <InfoRow label={t("pcGames.installedOn")} state={taken.length ? "success" : unfinished.length ? "warning" : "danger"}
                                value={taken.length ? taken.map((place) => placeName(t, place)).join(", ") : unfinished.length ? t("pcGames.unfinishedStatus") : t("consoles.missing")} />
                            {unfinished.length > 0 && <InfoRow label={t("pcGames.unfinishedOn")} state="warning" value={unfinished.map((other) => placeName(t, other.disk)).join(", ")} />}
                            <InfoRow label={t("gameAdmin.fields.gameId")} value={gameIdOf(metadata?.gameId) || "-"} />
                            <InfoRow label={t("game.origin")} value={source || t("consoles.sourceHere")} />
                            <InfoRow label={t("game.size")} value={entry.sizeBytes ? formatSize(entry.sizeBytes) : "-"} />
                        </Rows>
                    </Section>
                    <Section title={t("pcGames.installerSection")} help={t("pcGames.installerSectionHelp")} sense="modify">
                        <Rows>
                            <SwitchRow id="pp-portable" label={t("pcGames.withoutInstaller")} help={t("pcGames.withoutInstallerHelp")} checked={withoutInstaller}
                                onChange={setPortable} />
                            <SwitchRow id="pp-several" label={t("pcGames.several")} help={t("pcGames.severalHelp")} checked={inSteps} disabled={withoutInstaller || alone}
                                note={withoutInstaller ? t("pcGames.severalPortable") : plan === undefined ? t("settings.loading") : plan === null ? t("settings.loadFailed")
                                    : alone ? t("pcGames.severalAlone") : null}
                                onChange={setSeveral} />
                        </Rows>
                    </Section>
                    <Steps programs={programs} steps={chosenSteps} disabled={!inSteps} onChange={setSteps} />
                    <Section title={t("pcGames.settingsSection")} help={t(withoutInstaller ? "pcGames.settingsSectionPortableHelp" : "pcGames.settingsSectionHelp")}
                        sense="play">
                        <Rows>
                            {cores.names.length > 0 && (
                                <SelectRow id="pp-core" label={t("gear.emulator")} help={t("gear.emulatorHelp")} value={chosenCore} onChange={setCore} disabled={withoutInstaller}
                                    options={cores.names.map((name) => ({ value: name, label: name, disabled: !cores.installed(name) }))} />
                            )}
                            {presetForm === undefined ? <Loading /> : presetForm?.params?.map(presetRow)}
                        </Rows>
                    </Section>
                    <Form props={{ onSubmit: proceed }}>
                        <Section title={t("pcGames.installSection")} help={t(withoutInstaller ? "pcGames.installSectionPortableHelp" : "pcGames.installSectionHelp")}
                            sense="play">
                            <Rows>
                                {!places ? <EmptyState icon="bi-hdd" text={t("settings.loadFailed")} /> : (
                                    <>
                                        <PlaceChoice id="pp-place" places={places} taken={taken} disabled={withoutInstaller} onChange={setDisk}
                                            value={(withoutInstaller ? source : chosenDisk) ?? ""}
                                            help={withoutInstaller ? t(taken.includes(source) ? "pcGames.portableTaken" : "pcGames.placeNotNeeded")
                                                : t(reinstall ? "pcGames.reinstallHere" : "pcGames.placeHelp")} />
                                        <PlaceSpace places={places} value={withoutInstaller ? source : chosenDisk} />
                                    </>
                                )}
                            </Rows>
                        </Section>
                        <ButtonSection state={installState} reply={reply.view}>
                            <FormButton id="pp-install" label={t(withoutInstaller ? "pcGames.save" : "pcGames.startInstall")} isReplaced pending={busy} disabled={blocked} />
                        </ButtonSection>
                    </Form>
                    {updatable.length > 0 && (
                        <Section title={t("pcGames.updatesSection")} help={t("pcGames.updatesSectionHelp")} sense="play">
                            <Rows>
                                {updates.length === 0 ? <EmptyState icon="bi-arrow-up-circle" text={t("pcGames.noUpdates")} />
                                    : updates.flatMap((update) => updatable.map((on) => (
                                        <NavRow key={`${update}-${on}`} id={`pp-update-${update}-${on}`} label={update} opens="confirm"
                                            help={t("pcGames.updateOn", { place: placeName(t, on) })} disabled={!pc} onOpen={() => askUpdate(update, on)} />
                                    )))}
                            </Rows>
                        </Section>
                    )}
                    <Section title={t("pcGames.unfinishedSection")} help={t("pcGames.unfinishedSectionHelp")} sense="modify" disabled={unfinished.length === 0}>
                        <Rows>
                            {(unfinished.length ? unfinished : [null]).map((other) => {
                                const place = other ? placeName(t, other.disk) : null;
                                const key = other ? other.disk || "server" : "none";

                                return (
                                    <React.Fragment key={key}>
                                        <NavRow id={`pp-unfinished-done-${key}`} label={t("pcGames.unfinishedDone")} help={t("pcGames.unfinishedDoneHelp")}
                                            value={place} disabled={!other} opens="confirm" onOpen={() => confirm({ title: t("pcGames.unfinishedDone"),
                                                message: t("pcGames.unfinishedDoneConfirm", { name: entry.title, place }), confirmLabel: t("pcGames.unfinishedDoneGo"),
                                                onConfirm: () => settleUnfinished(other, true) })} />
                                        <NavRow id={`pp-unfinished-remove-${key}`} label={t("pcGames.unfinishedRemove")} help={t("pcGames.unfinishedRemoveHelp")}
                                            value={place} danger={Boolean(other)} disabled={!other} opens="delete" onOpen={() => confirm({ title: t("pcGames.unfinishedRemove"),
                                                message: t("pcGames.unfinishedRemoveConfirm", { name: entry.title, place }), confirmLabel: t("pcGames.unfinishedRemoveGo"),
                                                onConfirm: () => settleUnfinished(other, false) })} />
                                    </React.Fragment>
                                );
                            })}
                        </Rows>
                    </Section>
                    <DangerSection>
                        <DangerRow id="pp-remove" label={t(source ? "gameAdmin.removeFromDisk" : "gameAdmin.remove")}
                            help={source ? t("pcGames.removeDiskHelp", { name: source }) : t("pcGames.removeHelp")}
                            question={t("gameAdmin.removeConfirm", { name: entry.title })} onConfirm={async () => {
                                const answer = await deleteRom("pc", entry.reference, source || null);

                                if (!answer.ok || !answer.data?.downloadId) {
                                    toast(answer.errorMessage || t("consoles.removeFailed"), "danger");

                                    return;
                                }
                                toast(t("consoles.removing", { name: entry.title }), "success");
                                back(PC_PENDING);
                                followDownload(answer.data.downloadId).then((done) => {
                                    toast(done.ok ? t("consoles.removed", { name: entry.title }) : done.errorMessage || t("consoles.removeFailed"), done.ok ? "success" : "danger");
                                    refreshCounts();
                                });
                            }} />
                    </DangerSection>
                </>
            )}
            {launcher.screen && (
                <LaunchOver game={launcher.screen.game} label={t("play.launching")} steps={launcher.screen.steps} failure={launcher.screen.failure}
                    conflict={launcher.screen.conflict} onConflict={() => {
                        const other = launcher.screen.conflict;
                        launcher.close();
                        navigate(playPath(other.id, { play: true }), { state: { back: PC_PENDING } });
                    }} onInstall={launcher.install} onCancel={launcher.cancel} />
            )}
        </SettingsPage>
    );
}
