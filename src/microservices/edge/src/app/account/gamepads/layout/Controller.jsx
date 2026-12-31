import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { CONTROLLER_PRESETS } from "../../../engine/controllers/presets.js";
import ControllerLayout, { groupStep, mergeSavedLayout, padHeight, PadLookContext, reachOf, within } from "../../../engine/stream/onscreen/Controllers.jsx";
import { DEFAULT_PAD_OPACITY } from "../../../engine/stream/onscreen/pad-opacity.js";
import { PAD_LOOK } from "../../../libs/pad-look.jsx";
import { credential } from "../../../libs/api.js";
import { focusElement, navigable, useScreenInput, writable } from "../../../libs/input.js";
import { BandFacts } from "../../../shell/Page.jsx";
import { toast } from "../../../shell/Toasts.jsx";
import { fieldContext, FormButton } from "../../../ui/Forms.jsx";
import SettingsPage, { NotFound, useSettingsNavigation } from "../../../settings/SettingsPage.jsx";
import { DangerSection } from "../../../bricks/DangerSection.jsx";
import { GuideSection } from "../../../bricks/GuideSection.jsx";
import { PadOpacityRow } from "../../../bricks/PadOpacityRow.jsx";
import { Rows } from "../../../bricks/Rows.jsx";
import { Section } from "../../../bricks/Section.jsx";
import { SelectRow } from "../../../bricks/SelectRow.jsx";
import { ButtonSection, saveState, useFormReply } from "../../../bricks/ButtonSection.jsx";
import { SwitchRow } from "../../../bricks/SwitchRow.jsx";
import { TextRow } from "../../../bricks/TextRow.jsx";

// LA DISPOSITION DE LA MANETTE À L'ÉCRAN (profile/settings/gamepad/ButtonPositioning.jsx de la webapp) :
// cinq dispositions par manette virtuelle (`/key-positioning`), dont une en jeu ; l'opacité ; la
// position et la taille d'un bouton ou d'un groupe — en portrait et en paysage, deux jeux de valeurs,
// celui de l'orientation affichée. La manette dessinée est CELLE DES PARTIES (engine/stream/onscreen, venue
// de la webapp) : on la touche et on la glisse ; à la manette, on choisit un bouton
// ou un groupe dans la liste et on règle ses valeurs. Sa page : /account/gamepads/layout/<manette>
// (11-disposition des modèles), à deux écarts près, pour que la croix atteigne tout : supprimer la disposition
// est en bas de la page, dans « Danger » (accolé au sélecteur, la croix ne l'atteint pas : GAUCHE et DROITE y
// changent d'option) ; l'opacité est sous la position (juste sous l'interrupteur, BAS passait l'un des deux).
//
// LA MANETTE EST AU BAS DE L'ÉCRAN, COMME EN PARTIE (chantier 103, `#897` ; le porteur, 2026-12-08 : « la partie bouton
// amovible doit être fixée au bas comme sur un écran de streaming. […] il doit pas avoir du padding et bordure. Ça doit
// être un réplique comme streaming. En portrait et en landscape ») : une surface noire, d'un bord à l'autre, à la hauteur
// qu'elle a en partie (padHeight), hors de ce qui défile (`stage`, SettingsPage.jsx). Elle était dans un cadre de la page,
// moins large que l'écran et bordé : la même fraction y tombait sur un autre pixel. Un bouton posé ici est au même endroit
// en jeu, au pixel près (tools/recette/pad-layout.js le mesure).
//   - ÉCRAN DEBOUT : les réglages défilent au-dessus d'elle ;
//   - EN PAYSAGE, elle a tout l'écran, et les réglages passent dans un panneau (ses réponses, 1.A, 2.A, 3.A) : le rond du
//     coin l'ouvre, celui d'à côté quitte la page, à la place du menu et du chevron d'une partie (`.play-buttons`) : on
//     voit aussi où ils tombent. C'est le panneau du menu d'une partie, du côté opposé au bouton choisi : on voit ce qu'on règle ;
//   - UN ÉCRAN DEBOUT TROP COURT pour les deux (le demi-écran d'une manette clipsée, un petit téléphone) : comme en
//     paysage.

const DEFAULT_BUTTON_SIZE = 50;
const SIZES = [16, 140];
const SLOTS = [1, 2, 3, 4, 5];
// Ce qu'il faut au moins au-dessus de la manette, debout, pour y régler quelque chose (en px) : la barre du haut et une ligne.
const ROOM_ABOVE = 200;

const positioningPath = (params) => `/key-positioning?${new URLSearchParams(params)}`;
const listPositioning = (controllerName) => credential(positioningPath({ controller_name: controllerName }));
const savePositioning = (controllerName, slotIndex, layout, isDefault, opacity) => credential("/key-positioning", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ controller_name: controllerName, slot_index: slotIndex, layout, is_default: isDefault, opacity }),
});
const deletePositioning = (controllerName, slotIndex) => credential(positioningPath({ controller_name: controllerName, slot_index: String(slotIndex) }), { method: "DELETE" });

// La position d'un bouton dans l'orientation affichée (le paysage a ses propres valeurs, `xl`).
function readGeometry(button, landscape) {
    const source = landscape ? { ...button, ...(button.xl || {}) } : button;

    return { x: Number(source.x ?? 0), y: Number(source.y ?? 0), size: Number(source.size ?? DEFAULT_BUTTON_SIZE) };
}

const writeGeometry = (button, landscape, patch) => (landscape ? { ...button, xl: { ...readGeometry(button, true), ...patch } } : { ...button, ...patch });
const round = (value) => Math.round(value * 10000) / 10000;

function groupGeometry(members, landscape) {
    const positions = members.map((button) => readGeometry(button, landscape));
    const sizes = new Set(positions.map((position) => position.size));

    return { x: Math.min(...positions.map((p) => p.x)), y: Math.min(...positions.map((p) => p.y)), size: sizes.size === 1 ? [...sizes][0] : null };
}

// Déplacer un groupe : chaque bouton d'autant, sans qu'aucun n'aille trop loin (groupStep, Controllers.jsx).
function moveGroup(members, landscape, patch, current) {
    const { dx, dy } = groupStep(members, (member) => readGeometry(member, landscape), (patch.x ?? current.x) - current.x, (patch.y ?? current.y) - current.y);

    return members.map((member) => {
        const at = readGeometry(member, landscape);

        return writeGeometry(member, landscape, { x: round(at.x + dx), y: round(at.y + dy), ...(patch.size !== undefined ? { size: patch.size } : {}) });
    });
}

// L'ÉCRAN, SUIVI : `landscape`, la même mesure que la manette d'une partie (Controllers.jsx) ; `full`, la manette a tout
// l'écran — en paysage, ou debout quand elle (`standing`, sa hauteur) ne laisse pas assez de place aux réglages. La hauteur
// de l'écran est celle de l'application (`#app`), que le demi-écran d'une manette clipsée réduit. LE CLAVIER D'UN TÉLÉPHONE
// peut la réduire aussi, sans toucher à la largeur : tant qu'on écrit dans un champ, rien ne change, sinon il disparaîtrait
// sous le doigt.
const screenShape = (standing) => {
    const landscape = window.innerWidth > window.innerHeight;

    return { landscape, full: landscape || document.getElementById("app").clientHeight - standing < ROOM_ABOVE, width: window.innerWidth };
};

function useScreenShape(standing) {
    const [shape, setShape] = useState(() => screenShape(standing));

    useEffect(() => {
        const observer = new ResizeObserver(() => setShape((current) => {
            const next = screenShape(standing);
            const typing = writable(document.activeElement) && next.width === current.width;

            return typing || Object.keys(next).every((name) => next[name] === current[name]) ? current : next;
        }));
        observer.observe(document.getElementById("app"));

        return () => observer.disconnect();
    }, [standing]);

    return shape;
}

const presetButtons = (controllerName) => CONTROLLER_PRESETS[controllerName].buttons.map((button) => ({ ...button }));
// LA DISPOSITION D'UN EMPLACEMENT, TELLE QUE LA PARTIE LA DESSINE : les boutons du gabarit, à la place que
// l'enregistrement leur donne. Un emplacement vide est le gabarit ; une disposition vide aussi (créée par la glissière
// d'opacité du menu d'une partie, pad-opacity.js).
const layoutOf = (controllerName, slot) => mergeSavedLayout(controllerName, slot?.layout).map((button) => ({ ...button }));

// Une disposition en texte, chaque objet à clés triées : deux dispositions égales s'écrivent pareil.
const canonical = (value) => JSON.stringify(value, (key, item) => (item && typeof item === "object" && !Array.isArray(item)
    ? Object.fromEntries(Object.entries(item).sort(([left], [right]) => left.localeCompare(right)))
    : item));

// LES RÉGLAGES, PAR-DESSUS LA MANETTE QUI A TOUT L'ÉCRAN : le panneau du menu d'une partie (styles/play.css), à gauche ou à droite. La
// lumière va à `firstKey` ; B le referme.
function StagePanel({ label, facts, side, firstKey, onClose, children }) {
    const { t } = useTranslation();
    const box = useRef(null);

    useEffect(() => {
        const commands = navigable().filter((element) => box.current.contains(element) && !writable(element));
        focusElement(commands.find((element) => element.dataset.key === firstKey) || commands[0], true);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    useScreenInput({ back: onClose, switchTab: () => {}, select: () => {}, start: () => {} });

    return (
        <div className="play-menu" data-nav-layer onClick={(event) => event.target === event.currentTarget && onClose()}>
            <section ref={box} className={`play-panel play-panel-side tone-green ${side === "start" ? "at-start" : ""}`} role="dialog" aria-label={label}>
                <header className="play-panel-head">
                    <div><b>{label}</b><BandFacts list={facts} /></div>
                    <button type="button" className="play-panel-turn" tabIndex={-1} data-key="ly-close" data-sound="back" aria-label={t("close")} title={t("close")}
                        onClick={onClose}><i className="bi bi-x-lg"></i></button>
                </header>
                <div className="play-lines" data-scroller data-nav-zone><div>{children}</div></div>
            </section>
        </div>
    );
}

function LayoutEditor({ controllerName, title, parent }) {
    const { t } = useTranslation();
    const { back } = useSettingsNavigation();
    const standing = padHeight(presetButtons(controllerName), false);
    const { landscape, full } = useScreenShape(standing);
    // Le panneau des réglages, quand la manette a tout l'écran : le bord par où il entre, ou rien.
    const [panel, setPanel] = useState(null);
    const menu = useRef(null);
    const [slotIndex, setSlotIndex] = useState(1);
    const [slots, setSlots] = useState([]);
    const [layout, setLayout] = useState(() => presetButtons(controllerName));
    const [selectedName, setSelectedName] = useState("");
    const [selectedGroup, setSelectedGroup] = useState("");
    const [isDefault, setIsDefault] = useState(false);
    const [opacity, setOpacity] = useState(DEFAULT_PAD_OPACITY);
    const [pending, setPending] = useState(false);
    // CE QU'ON TAPE dans X, Y ou la taille, tel quel : « 0. » s'écrit avant « 0.5 » ; la valeur ne
    // s'applique qu'une fois lisible, et le brouillon tombe quand la sélection change ou qu'on glisse.
    const [drafts, setDrafts] = useState({});
    const reply = useFormReply([layout, opacity]);
    const selectedButton = layout.find((button) => button.name === selectedName) || null;
    const members = selectedGroup ? layout.filter((button) => button.group === selectedGroup) : [];
    const geometry = selectedGroup ? groupGeometry(members, landscape) : selectedButton ? readGeometry(selectedButton, landscape) : null;
    const groups = [...new Set(layout.map((button) => button.group).filter(Boolean))];
    // Jusqu'où vont X, Y et la taille : les bornes de Controllers.jsx, les plus larges de ses boutons pour un groupe.
    const reaches = (selectedGroup ? members : [selectedButton].filter(Boolean)).map(reachOf);
    const rangeOf = (axis) => (reaches.length ? [Math.min(...reaches.map((reach) => reach[axis][0])), Math.max(...reaches.map((reach) => reach[axis][1]))] : [0, 1]);
    const ranges = { x: rangeOf("x"), y: rangeOf("y"), size: SIZES };
    const groupName = (group) => t(`layout.group.${group}`, { defaultValue: group.replace(/_/g, " ") });
    // CE QUI EST ENREGISTRÉ DANS CET EMPLACEMENT, comparé à ce qu'on voit (CODE_CONVENTIONS.md, `isReplaced`) ; un
    // emplacement vide s'enregistre toujours — c'est le créer. Les boutons se comparent clés triées : le serveur ne les
    // rend pas dans l'ordre du modèle.
    const saved = slots.find((slot) => slot.slot_index === slotIndex);
    const isReplaced = !saved || isDefault !== Boolean(saved.is_default) || opacity !== (saved.opacity ?? DEFAULT_PAD_OPACITY)
        || canonical(layout) !== canonical(layoutOf(controllerName, saved));

    useEffect(() => {
        let cancelled = false;
        listPositioning(controllerName).then((answer) => {
            if (cancelled) {
                return;
            }
            const items = answer.ok ? answer.items || [] : [];
            const existing = items.find((slot) => slot.slot_index === slotIndex);
            setSlots(items);
            setLayout(layoutOf(controllerName, existing));
            setIsDefault(existing ? existing.is_default : false);
            setOpacity(existing ? existing.opacity ?? DEFAULT_PAD_OPACITY : DEFAULT_PAD_OPACITY);
            setSelectedName("");
            setSelectedGroup("");
        });

        return () => {
            cancelled = true;
        };
    }, [controllerName, slotIndex]);

    useEffect(() => setDrafts({}), [selectedName, selectedGroup, landscape]);

    // LA MANETTE PREND TOUT L'ÉCRAN (on tourne le téléphone) : la lumière va au rond du menu, ce qui la portait n'est plus là.
    // Dans l'autre sens, les réglages reviennent dans la page : le panneau se ferme.
    useEffect(() => {
        setPanel(null);

        if (full) {
            focusElement(menu.current, true);
        }
    }, [full]);

    const patchSelected = (patch) => {
        if (selectedGroup) {
            setLayout((current) => {
                const moved = new Map(moveGroup(current.filter((button) => button.group === selectedGroup), landscape, patch, geometry).map((button) => [button.name, button]));

                return current.map((button) => moved.get(button.name) || button);
            });

            return;
        }
        setLayout((current) => current.map((button) => (button.name === selectedName ? writeGeometry(button, landscape, patch) : button)));
    };

    // Enregistrer : sans autre disposition en jeu, celle-ci le devient.
    const save = async () => {
        reply.clear();
        setPending(true);
        const effective = isDefault || !slots.some((slot) => slot.is_default && slot.slot_index !== slotIndex);
        const answer = await savePositioning(controllerName, slotIndex, layout, effective, opacity);
        setPending(false);

        if (!answer.ok) {
            reply.failed(answer.detail || t("layout.saveFailed"));

            return;
        }
        setIsDefault(effective);
        reply.success(t("layout.saved"));
        setSlots((previous) => [...previous.filter((slot) => slot.slot_index !== slotIndex).map((slot) => (effective ? { ...slot, is_default: false } : slot)),
            ...(answer.item ? [answer.item] : [])].sort((a, b) => a.slot_index - b.slot_index));
    };

    // X, Y et la taille : trois champs de nombre, chacun sa ligne. Le nombre tapé s'applique dans ses bornes ; le champ
    // quitté montre ce qui s'applique.
    const axis = (name, label, help, step) => {
        const shown = geometry ? String(name === "size" ? geometry.size ?? DEFAULT_BUTTON_SIZE : geometry[name]) : "";
        const context = fieldContext(`ly-${name}`, drafts[name] ?? shown, (typed) => {
            setDrafts((current) => ({ ...current, [name]: typed }));

            if (typed !== "" && typed !== null && !String(typed).endsWith(".") && Number.isFinite(Number(typed))) {
                patchSelected({ [name]: within(ranges[name], Number(typed)) });
            }
        }, !geometry);

        return <TextRow id={`ly-${name}`} kind="number" label={label} help={help} context={context} min={ranges[name][0]} max={ranges[name][1]} step={step} props={{ onBlur: () => setDrafts({}) }} />;
    };

    const remove = async () => {
        const answer = await deletePositioning(controllerName, slotIndex);

        if (!answer.ok) {
            toast(answer.detail || t("settings.actionFailed"), "danger");

            return;
        }
        setSlots((previous) => previous.filter((slot) => slot.slot_index !== slotIndex));
        setLayout(presetButtons(controllerName));
        setIsDefault(false);
        setOpacity(DEFAULT_PAD_OPACITY);
        toast(t("layout.deleted"), "success");
    };

    // LES RÉGLAGES, dans la page ou dans le panneau.
    const settings = (
        <>
            <Section title={t("layout.slotTitle")} help={t("layout.slotSectionHelp")} sense="modify">
                <Rows>
                    <SelectRow id="ly-slot" label={t("layout.slotLabel")} help={t("layout.slotHelp")} value={String(slotIndex)} onChange={(value) => setSlotIndex(Number(value))}
                        options={SLOTS.map((index) => {
                            const saved = slots.find((slot) => slot.slot_index === index);

                            return { value: String(index), label: `${t("layout.slot", { index })}${saved ? (saved.is_default ? " ★" : "") : ` (${t("layout.emptySlot")})`}` };
                        })} />
                    <SwitchRow id="ly-default" label={t("layout.isDefault")} help={t("layout.isDefaultHelp")} checked={isDefault} onChange={setIsDefault} />
                </Rows>
            </Section>
            <Section title={t("layout.editorTitle")} help={selectedGroup ? t("layout.selectedGroupHelp") : t(landscape ? "layout.selectedHelpLandscape" : "layout.selectedHelpPortrait")}
                sense="modify">
                <Rows>
                    <SelectRow id="ly-button" label={t("layout.button")} help={t("layout.buttonHelp")} value={selectedGroup ? "" : selectedName} onChange={(value) => {
                        setSelectedGroup("");
                        setSelectedName(value || "");
                    }} options={[{ value: "", label: "—" }, ...layout.map((button) => ({ value: button.name, label: button.name.replace(/_/g, " ") }))]} />
                    {groups.length > 0 && (
                        <SelectRow id="ly-group" label={t("layout.groups")} help={t("layout.groupsHelp")} value={selectedGroup} onChange={(value) => {
                            setSelectedName("");
                            setSelectedGroup(value || "");
                        }} options={[{ value: "", label: "—" }, ...groups.map((group) => ({ value: group, label: groupName(group) }))]} />
                    )}
                    {axis("x", t("layout.axisX"), t("layout.axisXHelp"), 0.01)}
                    {axis("y", t("layout.axisY"), t("layout.axisYHelp"), 0.01)}
                    {axis("size", t("layout.size"), t("layout.sizeHelp"), 1)}
                    <PadOpacityRow id="ly-opacity" help={t("layout.opacityHelp")} value={opacity} onChange={setOpacity} />
                </Rows>
            </Section>
            <ButtonSection state={saveState(t, { changed: isReplaced, pending })} reply={reply.view}>
                <FormButton id="ly-save" type="button" label={t("settings.save")} isReplaced={isReplaced} pending={pending} onClick={save} />
            </ButtonSection>
            <DangerSection id="ly-delete" label={t("layout.delete")} help={t("layout.deleteHelp")} question={t("layout.deleteConfirm")} disabled={pending} onConfirm={remove} />
            <GuideSection guides={[["controllers", "the-on-screen-controller"]]} />
        </>
    );
    const pad = (
        <PadLookContext.Provider value={PAD_LOOK}>
            <ControllerLayout name={controllerName} callbacks={{}} opacity={opacity} editable layoutOverride={layout} onLayoutChange={(next) => {
                setDrafts({});
                setLayout(next);
            }}
                selectedName={selectedGroup ? null : selectedName || null} selectedNames={selectedGroup ? new Set(members.map((button) => button.name)) : null}
                dragGroup={Boolean(selectedGroup)} onSelectButton={(name) => {
                    // Un bouton du groupe choisi : c'est le groupe qu'on glisse, il reste choisi.
                    if (members.some((button) => button.name === name)) {
                        return;
                    }
                    setSelectedGroup("");
                    setSelectedName(name || "");
                }} />
        </PadLookContext.Provider>
    );
    // Sa hauteur ne descend pas sous celle du gabarit : un bouton qu'on glisse vers le bas ne fait pas bouger la page.
    const height = Math.max(standing, padHeight(layout, false));
    const chosen = selectedButton || members[0];

    return (
        <SettingsPage title={title} parent={parent} stage={{
            full,
            height: `min(${height}px, calc(var(--gameflex-visible-height) - ${ROOM_ABOVE}px))`,
            content: (
                <>
                    {pad}
                    {full && (
                        <div className="play-buttons">
                            <button ref={menu} type="button" className="play-btn" data-nav data-key="ly-menu" aria-label={t("layout.openSettings")} title={t("layout.openSettings")}
                                onClick={() => setPanel(chosen?.column === "right" ? "start" : "end")}>
                                <i className="bi bi-list"></i>
                            </button>
                            <button type="button" className="play-btn" data-nav data-key="ly-back" data-sound="back" aria-label={t("back")} title={t("back")} onClick={() => back(parent)}>
                                <i className="bi bi-chevron-left"></i>
                            </button>
                        </div>
                    )}
                    {full && panel && (
                        <StagePanel label={title} facts={[t("layout.slot", { index: slotIndex })]} side={panel} firstKey={chosen ? "ly-button" : "ly-slot"} onClose={() => {
                            setPanel(null);
                            focusElement(menu.current, true);
                        }}>{settings}</StagePanel>
                    )}
                </>
            ),
        }}>
            {!full && settings}
        </SettingsPage>
    );
}

// /account/gamepads/layout/<manette> : B ramène aux Manettes, sur cette manette virtuelle.
export function LayoutPage() {
    const { t } = useTranslation();
    const { controller } = useParams();
    const preset = CONTROLLER_PRESETS[controller];
    const parent = `/account/gamepads?controller=${encodeURIComponent(controller || "")}`;

    return preset
        ? <LayoutEditor key={controller} controllerName={controller} title={preset.labelKey ? t(preset.labelKey) : preset.label || controller} parent={parent} />
        : <SettingsPage title={t("gamepads.editLayout")} parent={parent}><NotFound /></SettingsPage>;
}
