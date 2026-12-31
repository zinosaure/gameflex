import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { originPicture } from "../../engine/api/gateway.js";
import { reportLaunchFailure } from "../../libs/api.js";
import { can, useAuth, useData } from "../../libs/data.jsx";
import { formatMemory } from "../../libs/format.js";
import { useOverlayRoot } from "../../libs/fullscreen.js";
import { focusElement, useScreenInput } from "../../libs/input.js";
import { currentPath } from "../../libs/server-route.js";
import { ButtonPlace, ICON_BUTTON, useButton } from "../../libs/ui.js";
import { splitTitle } from "../../libs/visuals.js";
import { consolePath } from "../../admin/Consoles.jsx";
import { CodeField } from "../../bricks/CodeField.jsx";
import { sheetWidth, useGameVisual } from "../library/HeroArt.jsx";
import { useVisual } from "../library/ConsoleVisual.jsx";

// L'ÉCRAN DU LANCEMENT (chantier 114, `#1074` ; #191, #287) — le même partout où l'on attend une partie : dès le clic sur « Jouer » (la
// réponse du kernel peut prendre des minutes), puis sur la page de jeu jusqu'à la première image du JEU.
//
// L'IMAGE DU JEU, COUPÉE EN SIX BANDES (LaunchFrame) : chaque étape en allume une ; celle où l'on en est respire, ou se remplit quand
// on sait combien il en reste (un déballage, un émulateur qui descend). Toutes allumées, elles se rejoignent, et l'écran s'efface sur
// le jeu. Son titre, ce qui se passe, et six traits qui disent la même chose, en bas à gauche.
//
// L'ORIGINE, EN HAUT À GAUCHE (le porteur, 2026-12-29 : « mettre l'image du jeu et en haut à gauche le logo GameFlex avec le lien
// GitHub sur l'image (rendu renvoyer par GatewayWebRTC) », puis « une image suffit du moment qu'on ne peut pas le changer ») : cette
// image vient de la passerelle (engine/api/gateway.js, originPicture), jamais de la page. PLUS D'INTRO (« On l'enlève l'intro de 3
// secondes »).
//
// UNE PHRASE, UN BOUTON, AU MÊME ENDROIT, quand le lancement s'arrête : un émulateur absent, un code à taper, une partie déjà ouverte
// ailleurs, un échec. La croix en haut à droite annule, toujours (le porteur, 2026-10-10 et 2026-10-29) ; B aussi.

// À QUELLE BANDE APPARTIENT UNE ÉTAPE : la demande, l'émulateur, la machine, le jeu, le flux, son image. On ne recule jamais : le flux se
// connecte pendant que l'émulateur charge encore.
const BLADES = 6;
const BLADE_OF = {
    "session.requested": 0,
    "core.required": 1, "emulator.installing": 1,
    "container.creating": 2, "container.created": 2, "container.waiting": 2,
    "game.unpacking": 3, "container.ready": 3, "session.ready": 3, "core.resolved": 3, "core.loaded": 3, "bios.required": 3, "bios.resolved": 3, "rom.ready": 3, "game.loaded": 3,
    "stream.attaching": 4, "gateway.attached": 4,
    "emulator.ready": 5, "game.loading": 5, "game.loadingSlow": 5, "game.waitingPicture": 5,
};
const reachedBy = (steps) => steps.reduce((furthest, { step }) => Math.max(furthest, BLADE_OF[step] ?? 0), 0);

// CE QU'UNE ÉTAPE APPREND AU JOUEUR (`#1042`) : l'émulateur, où en est un déballage (le kernel donne le pourcentage et les octets
// écrits), ce que le jeu prépare. Le reste est pour nous, et part avec un signalement : le nom du conteneur, le fichier,
// « 256x224 @ 60.1 ».
const TOLD = new Set(["core.required", "core.resolved", "core.loaded", "game.loading", "game.loadingSlow", "game.waitingPicture", "emulator.installing"]);
const unpacked = ({ step, detail } = {}) => (step === "game.unpacking" ? String(detail || "").split(" ").map(Number) : null);
const toldOf = (entry = {}) => {
    const [percent, written] = unpacked(entry) || [];

    return written ? `${percent} % • ${formatMemory(written)}` : TOLD.has(entry.step) ? entry.detail : null;
};
// Où en est cette étape, de 0 à 1 ; `null` quand on n'en sait rien.
const shareOf = (entry = {}) => entry.share ?? (unpacked(entry)?.[1] ? unpacked(entry)[0] / 100 : null);

// L'IMAGE DU FOND : celle du jeu (la même que sa fiche, déjà là quand on en vient) ; celle de la console pour une partie sans jeu
// d'ici (Steam, une console Remote Play).
function GameImage({ game }) {
    return useGameVisual(game.consoleId, game.reference, game.source, splitTitle(game.title).main, sheetWidth()).visual;
}

function ConsoleImage({ game }) {
    return useVisual({ kind: game.device ? "device" : "console", console: { id: game.consoleId } });
}

// LE CADRE, sans rien dire du lancement : l'image et ses bandes (`reached` : combien sont allumées ; `active` : celle où l'on en est ;
// `share` : ce qui en est rempli ; `bad` : celle qui a échoué), l'origine, le titre du jeu, puis ce que la page y met. `done` : tout
// s'allume et s'efface. La fin d'une partie s'y dit aussi (Play.jsx, PlayEnd).
export function LaunchFrame({ game = null, reached = 0, active = false, share = null, bad = false, done = false, onCancel = null, children }) {
    const { t } = useTranslation();
    const button = useButton();
    const name = game ? splitTitle(game.title).main : "";
    const stateOf = (index) => (done || index < reached ? "lit" : index > reached ? "off" : bad ? "bad" : !active ? "off" : share === null ? "active" : "filling");
    const blades = Array.from({ length: BLADES }, (_, index) => [index, stateOf(index)]);

    return (
        <div className={`play-launch ${done ? "gf-done" : ""}`} data-nav-layer={done ? undefined : ""} aria-hidden={done || undefined} style={{ "--share": share ?? 0 }}>
            {game?.consoleId && <div className="launch-image" aria-hidden="true">{game.reference && !game.device ? <GameImage game={game} /> : <ConsoleImage game={game} />}</div>}
            <div className="launch-blades" aria-hidden="true">{blades.map(([index, state]) => <i key={index} className={state} style={{ "--i": index }}></i>)}</div>
            <div className="launch-shade" aria-hidden="true"></div>
            <Origin host={game?.host} />
            {onCancel && (
                <button type="button" className={`${ICON_BUTTON} ${button("other")} launch-cancel`} data-nav data-key="pl-cancel" title={t("play.cancel")} aria-label={t("play.cancel")}
                    onClick={onCancel}>
                    <i className="bi bi-x-lg"></i>
                </button>
            )}
            <div className="launch-text">
                {name && <h1 className="play-title">{name}</h1>}
                {game?.consoleName && <p className="launch-facts">{game.consoleName}</p>}
                {children}
                <div className="launch-strokes" aria-hidden="true">{blades.map(([index, state]) => <i key={index} className={state}></i>)}</div>
            </div>
        </div>
    );
}

const emulatorsPath = ({ consoleId, streamex }, capabilities) => `${consolePath(consoleId)}/${streamex && capabilities?.emulatorPackage === "phone" ? "mobile-cores" : "cores"}`;

// Une passerelle d'avant (celle d'un serveur ami, au client de la fédération) n'a pas cette image : rien ne se pose à sa place.
function Origin({ host }) {
    const [missing, setMissing] = useState(false);

    return !missing && <div className="launch-origin"><img src={originPicture(host)} alt="GameFlex, github.com/zinosaure/gameflex" onError={() => setMissing(true)} /></div>;
}

// LE CODE QU'IL FAUT AVANT DE LANCER : ses cases, et à qui il est ; refusé, la raison à la place, et des cases vides.
function LockStep({ lock, onUnlock }) {
    const { t } = useTranslation();
    const [code, setCode] = useState("");
    const label = lock.label || t("federationPin.askLabel");

    return (
        <div className="launch-step" data-state="locked">
            <b>{label}</b>
            <small className={lock.refused ? "gf-state-danger" : ""} role={lock.refused ? "alert" : undefined}>
                {lock.refused ? lock.refusal || t("federationPin.refused") : lock.help || t("federationPin.lockHelp", { account: lock.account, server: lock.server })}
            </small>
            <div className="launch-gestures"><CodeField id="fp-pin" length={4} secret eager label={label} value={code} refused={lock.refused && !code} onChange={setCode} onDone={onUnlock} /></div>
        </div>
    );
}

// `game` : ce qu'on lance (libs/play.js, launchedGame). `label` : ce qu'on dit tant qu'aucune étape n'est arrivée. `steps` : celles
// qu'on a reçues, la dernière est celle qui se lit ; `failure` : { step, error, emulator, bios, console, title }.
//
// `conflict` : la partie qu'on joue déjà ailleurs (« tu joues déjà ») : y retourner (`onConflict`).
//
// `lock` : L'ÉCRAN FERMÉ PAR UN CODE (« Mon code PIN de fédération », chantier 107, ou celui d'une console Remote Play, `#1071` ;
// libs/federation-pin.js) : le code se tape au même endroit, sur l'image du jeu ; `onUnlock(code)`. Rien n'est encore lancé : la croix
// et B l'abandonnent.
//
// `onInstall` : « INSTALLER L'ÉMULATEUR ET JOUER » (chantier 111, `#1038`), quand il manque et que le lancement sait lequel
// (`failure.emulator.name`, libs/play.js) : le même écran le montre qui descend, puis la partie.
export default function PlayLaunch(props) {
    // Le même écran, d'où qu'il s'ouvre : une page des réglages lui donnerait les boutons des siennes.
    return <ButtonPlace.Provider value="screens"><LaunchScreen {...props} /></ButtonPlace.Provider>;
}

// D'UNE PAGE DES RÉGLAGES (l'installation d'un jeu PC, Steam), AU-DESSUS DE TOUT, au bout de la page : dans la sienne, le contenu d'un écran large est
// découpé à sa colonne (bands.css, `.gf-content`), et l'écran du lancement avec lui, sous la bande de gauche (`#1095`).
export function LaunchOver(props) {
    return createPortal(<div className="play"><PlayLaunch {...props} /></div>, useOverlayRoot());
}

function LaunchScreen({ game = null, label, steps = [], failure = null, done = false, onCancel, conflict = null, onConflict = null, lock = null, onUnlock = null, onInstall = null }) {
    const { t } = useTranslation();
    const button = useButton();
    const { capabilities } = useData();
    const { isAdmin } = useAuth();
    const navigate = useNavigate();
    const [report, setReport] = useState(null);
    const current = steps.length ? steps[steps.length - 1] : null;
    const locked = Boolean(lock) && !failure;
    // Il manque l'émulateur, et on l'installe d'ici : rien n'a échoué.
    const installs = isAdmin && Boolean(onInstall && failure?.emulator?.name);
    // CE QUI MANQUE SE DIT À SA BANDE, sans rouge : l'émulateur, le BIOS, l'image de la console.
    const lacks = failure?.emulator || failure?.bios ? 1 : failure?.console ? 2 : null;
    // LE ROUGE EST POUR CE QUI A CASSÉ : une étape en erreur, un émulateur qui n'a pas pu s'installer. Un refus (`#1002`) dit sa raison.
    const broke = Boolean(failure?.step) || failure?.title === "emulatorFailed";
    const reached = locked || conflict ? 0 : lacks ?? (failure?.step ? Math.max(reachedBy(steps), BLADE_OF[failure.step] ?? 0) : reachedBy(steps));
    const stepLabel = (step) => (step ? t(`streaming.connection.step.${step}`) : null);
    // LE GESTE QU'UN REFUS PROPOSE PREND LA LUMIÈRE (installer l'émulateur, revenir à sa partie) : A le fait, sans le chercher.
    const offer = useRef(null);

    useEffect(() => {
        if (offer.current) {
            focusElement(offer.current, true);
        }
    }, [failure, conflict, installs]);

    // Une fois le jeu là, l'écran s'efface : ses touches sont déjà celles du jeu.
    useScreenInput({ back: () => !done && onCancel(), switchTab: () => {}, select: () => {}, start: () => {} });

    const sendReport = async () => {
        setReport("sending");
        const result = await reportLaunchFailure({ context: `lancement (${label})`, steps, detail: failure });
        setReport(result.ok ? "sent" : "failed");
    };
    const goTo = (path) => navigate(path, { state: { menu: true, back: true, fromScreen: currentPath() } });
    // Le geste d'un refus : à un administrateur, la page où le réparer, d'où B ramène au jeu ; aux autres, à qui le demander.
    const repair = (key, text, path, ask) => (isAdmin
        ? <button type="button" ref={offer} className={button("main")} data-nav data-key={key} onClick={() => goTo(path)}>{t(text)}</button>
        : <small>{t(ask)}</small>);

    return (
        <LaunchFrame game={game} reached={reached} active={!failure && !conflict && !locked} share={failure ? null : shareOf(current || {})} bad={broke} done={done}
            onCancel={onCancel}>
            {locked ? <LockStep lock={lock} onUnlock={onUnlock} /> : conflict ? (
                <div className="launch-step" data-state="error">
                    <b>{conflict.title ? t("play.conflict", { title: splitTitle(conflict.title).main }) : t("play.conflictAny")}</b>
                    <small>{t("play.conflictHelp")}</small>
                    <div className="launch-gestures"><button type="button" ref={offer} className={button("main")} data-nav data-key="pl-conflict"
                        onClick={onConflict}>{t("play.conflictGo")}</button></div>
                </div>
            ) : failure ? (
                <div className="launch-step" data-step={failure.step || current?.step} data-state="error">
                    {lacks !== null && failure.error && failure.title !== "emulatorFailed" ? (
                        <>
                            <b>{failure.error}</b>
                            {installs && <small>{t("play.installHelp")}</small>}
                        </>
                    ) : (
                        <>
                            <b className={broke ? "gf-state-danger" : ""}>{t(failure.title === "emulatorFailed" ? "play.emulatorFailed" : "play.failed")}</b>
                            {/* L'étape où il s'est arrêté, puis sa raison, chacune sa ligne : une raison qui a déjà son deux-points
                                (« Cinq codes PIN faux de suite : … ») n'en prend pas un second. */}
                            {stepLabel(failure.step) && <small>{stepLabel(failure.step)}</small>}
                            {failure.error && <small>{failure.error}</small>}
                        </>
                    )}
                    <div className="launch-gestures">
                        {/* L'ÉMULATEUR QUI MANQUE (`#869`) : à un administrateur, l'installer et jouer ; ou, quand on ne sait pas lequel ou que
                            sa source officielle a échoué, la page de ses émulateurs — ceux du téléphone pour une console récente sur le
                            téléphone. LE BIOS QUI MANQUE (`#1038`) : la page qui dit les fichiers, et le dossier où les poser. LA CONSOLE
                            QUI N'EST PAS SUR CE SERVEUR (`#1053`) : sa page donne la commande. */}
                        {failure.emulator && (installs
                            ? <button type="button" ref={offer} className={button("main")} data-nav data-key="pl-install" onClick={onInstall}>{t("play.installAndPlay")}</button>
                            : repair("pl-emulators", "play.emulators", emulatorsPath(failure.emulator, capabilities), "play.emulatorsAskAdmin"))}
                        {failure.bios && repair("pl-bios", "play.bios", `${consolePath(failure.bios.consoleId)}/bios`, "play.biosAskAdmin")}
                        {failure.console && repair("pl-console", "play.console", consolePath(failure.console.consoleId), "play.consoleAskAdmin")}
                        {/* « Signaler » pour une étape en erreur seulement (#191) : un refus (la console qui vient de fermer une session, une
                            partie déjà en cours, un code PIN bloqué) n'est pas une panne à signaler, et le kernel ne lui donne pas d'étape
                            (launch_progress.go, `#1002`). Ni quand les signalements sont éteints (Réglages › Journaux : la capacité
                            `reports`). */}
                        {failure.step && can(capabilities, "reports") && (
                            <button type="button" className={button("warning")} data-nav data-key="pl-report" disabled={report === "sending" || report === "sent"} onClick={sendReport}>
                                {t(report === "sent" ? "play.reported" : report === "failed" ? "play.reportFailed" : "play.report")}
                            </button>
                        )}
                    </div>
                </div>
            ) : (
                <div className="launch-step" data-step={current?.step} data-state={current?.state} role="status">
                    <b>{stepLabel(current?.step) || label}</b>
                    <small>{toldOf(current || {})}</small>
                </div>
            )}
        </LaunchFrame>
    );
}

// COMBIEN DE TEMPS L'ÉCRAN MET À S'EFFACER une fois le jeu là (play.css, `gf-done`) : les bandes s'allument et se rejoignent, puis il
// laisse voir le jeu, qui a déjà ses touches.
const LEAVE_MS = 520;

// LE GARDER LE TEMPS QU'IL S'EFFACE : `shown` à faux, il est `done`, puis plus là. Rend `[présent, effacement]`.
export function useLeavingLaunch(shown) {
    const [present, setPresent] = useState(shown);

    useLayoutEffect(() => {
        if (shown) {
            setPresent(true);

            return undefined;
        }
        const timer = setTimeout(() => setPresent(false), LEAVE_MS);

        return () => clearTimeout(timer);
    }, [shown]);

    return [shown || present, !shown];
}
