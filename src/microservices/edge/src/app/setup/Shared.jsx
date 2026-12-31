import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router-dom";
import { focusElement, useScreenInput } from "../libs/input.js";
import { useLayoutKind } from "../libs/layout.js";
import { toast } from "../shell/Toasts.jsx";
import { ButtonSection, saveState, useFormReply } from "../bricks/ButtonSection.jsx";
import { Footer } from "../bricks/Footer.jsx";
import { GuideSection } from "../bricks/GuideSection.jsx";
import { Rows } from "../bricks/Rows.jsx";
import { Section } from "../bricks/Section.jsx";
import { TextRow } from "../bricks/TextRow.jsx";
import { returnToAppHome } from "../libs/api.js";
import { brandName } from "../libs/capabilities.js";
import { ButtonPlace } from "../libs/ui.js";
import { Page } from "../shell/Page.jsx";
import { BrandBar } from "../shell/Shell.jsx";
import { Form, formContext, FormButton, usePadReach } from "../ui/Forms.jsx";
import { call, followState } from "./host.js";

// CE QUE LES PAGES DE L'ACCUEIL PARTAGENT (chantier 70 ; une route, un fichier : chantier 81) : l'état de la machine, le cadre d'une page, le formulaire
// d'un réglage. Pas une route. Qui leur répond : host.js.

// CE QUI EMPÊCHE UN RÉGLAGE, tel que l'hôte le dit (cmd/desktop/console.go, SetupHost.java) ; autre chose : « l'action a échoué ».
const REFUSALS = {
    invalid_port: "setup.portInvalid", invalid_vpn_port: "setup.portInvalid", start_failed: "setup.startFailed", invalid_library: "setup.errors.disk_not_absolute",
    library_missing: "setup.libraryMissing", library_unsuitable: "setup.unsuitableHelp", library_failed: "setup.notMoved",
};

// L'ÉTAT DU SERVEUR, sa phrase et sa couleur.
export const serverStatus = ({ running, starting, accountsDown }) => (running ? accountsDown ? ["setup.accountsDown", "warning"] : ["setup.serverStarted", "success"]
    : starting ? ["setup.serverStarting", "info"] : ["setup.serverOff", "danger"]);

// L'ÉTAT DE LA MACHINE, lu une fois, puis après chaque geste ou quand il change (followState), jamais par sondage : `{ state, setState, act, save }`. Il dit
// aussi CE QU'ELLE SAIT FAIRE, et les pages ne montrent que cela, sans demander quel appareil c'est :
//   edition           son nom après « GameFlex » : DK (un PC), OS, MB (un téléphone), FE ; staging, une version d'essai ;
//   running           le serveur tourne ; starting, il démarre ; accountsDown, ses comptes ne répondent pas ;
//   system            le Bluetooth, le réseau, l'extinction (cmd/desktop/system.go) ; kiosk : GameFlex OS ;
//   picks, shares     l'hôte a son choix de dossier, et sa feuille de partage (Android) ;
//   access            l'accès aux fichiers d'Android : `granted`, `denied` ;
//   machines          les GameFlex OS que cet appareil configure ;
//   interface         l'interface de GameFlex s'y met à jour seule, sans l'application.
export const SetupState = createContext(null);
export const useSetup = () => useContext(SetupState);

export function useHostState() {
    const { t } = useTranslation();
    const [state, setState] = useState(null);
    const reload = useCallback(async () => setState(await call("")), []);

    useEffect(() => {
        reload();

        return followState((next) => setState({ ok: true, status: 200, ...next }));
    }, [reload]);

    // Un geste : sa réponse est le nouvel état ; un refus se dit — sous le bouton quand le geste vient d'un FormButton
    // (`refused`, la réponse de sa section : `#917`), sinon un toast rouge.
    const act = async (path, body, method = "POST", refused = (text) => toast(text, "danger")) => {
        const answer = await call(path, method, body);

        if (answer.ok) {
            setState(answer);
        } else {
            refused(t(REFUSALS[answer.code] || "settings.actionFailed", { detail: answer.detail || "" }));
        }

        return answer.ok;
    };
    const save = (patch, refused) => act("/settings", { port: state.port, library: state.library, ...patch }, "PUT", refused);

    return { state, setState, act, save };
}

// LE SYSTÈME EN DIRECT (cmd/desktop/system.go) : le flux `/system/events`, lu tant que la page est ouverte — la console
// pousse une ligne à chaque changement (une manette trouvée, un réseau qui monte), jamais par sondage. `topics` :
// `bluetooth` (ouvert, il fait chercher les manettes), `network` (il fait chercher les réseaux) ; aucun, pas de flux. Rend `[état, setÉtat]` :
// la réponse d'un geste s'y pose sans attendre la ligne suivante.
export function useSystemEvents(topics) {
    const [live, setLive] = useState(null);
    const query = Object.keys(topics).filter((name) => topics[name]).map((name) => `${name}=1`).join("&");

    useEffect(() => {
        if (!query) {
            return undefined;
        }
        const controller = new AbortController();
        // La page se ferme : le flux s'arrête avec elle. La console ne répond plus : l'état d'avant reste.
        call(`/system/events?${query}`, "GET", undefined, { onLine: setLive, signal: controller.signal });

        return () => controller.abort();
    }, [query]);

    return [live, setLive];
}

// L'image de sa bande : un PC, une télé, un téléphone ; et son guide (public/docs/).
const ICONS = { DK: "bi-pc-display", OS: "bi-tv", MB: "bi-phone", FE: "bi-phone" };
const DEVICE_GUIDES = { DK: "appimage", OS: "os", MB: "android", FE: "fe" };
export const deviceGuide = ({ edition }) => DEVICE_GUIDES[edition] || "appimage";

// La ligne d'où l'on a quitté chaque page (son data-key), par page : la lumière y revient au retour.
const leftFrom = new Map();

// LE FIL D'ARIANE DES PAGES DE LA MACHINE (#960 ; le porteur, 2026-12-10 : « il faut aussi que tous les titres dans
// Gameflex OS config ait la fil d'Ariane pour revenir à la page de départ ») : de l'accueil — « GameFlex OS »
// (« Ça doit être GameFlex OS / ... »), GameFlex DK sur l'AppImage, MB au téléphone — à la page parente. Chaque page retient son titre à son
// adresse (`titles`), comme dans les réglages ; un niveau qu'on n'a pas traversé (un lien direct) se nomme par sa page
// (`LEVELS`), sinon par son segment.
const titles = new Map();
const LEVELS = { "/disks": "setup.disks", "/bluetooth": "setup.bluetooth", "/network": "setup.network", "/machines": "setup.machines" };

function setupTrail(parent, home, t) {
    const segments = parent.split("?")[0].split("/").filter(Boolean);
    const trail = [{ label: home, to: "/" }];

    for (let depth = 1; depth <= segments.length; depth += 1) {
        const path = `/${segments.slice(0, depth).join("/")}`;
        trail.push({ label: titles.get(path) || (LEVELS[path] ? t(LEVELS[path]) : decodeURIComponent(segments[depth - 1])), to: path });
    }

    return trail;
}

// LE CADRE D'UNE PAGE : celui de toutes les pages ouvertes (shell/Page.jsx), sa bande au nom de la machine, sa barre du haut
// sans menus (BrandBar ; #937, issue #121 : « avoir le même header à l'accueil »). Le guide de la page (`guides`) et le pied de
// page sous chacune (chantier 81 : « Guide et pied de page sur toutes les pages »). L'accueil n'a pas de titre à lui : le nom de
// la machine. `parent` : une page, ou une ligne ouverte d'une liste (openPath, settings/SettingsPage.jsx).
//
// À LA MANETTE, COMME UNE PAGE DES RÉGLAGES (`#857` ; le porteur, 2026-12-07 : « la manette ne fonctionne pas sur la home
// […]. Il faut le faire (pour toutes plateformes) ») : B remonte à la page parente (rien sur l'accueil) ; la croix
// atteint aussi les contrôles que Skeleton dessine seul (usePadReach) ; la lumière se pose à l'ouverture — sur la ligne
// d'où l'on était parti quand on revient, sinon sur le retour, sinon sur la première entrée.
//
// DEPUIS LE TÉLÉPHONE, L'ACCUEIL A SON RETOUR (le porteur, 2026-12-10 : « depuis l'APK quand j'ouvre GameFlex OS. Je n'ai
// pas de bouton retour vers l'App mobile ») : `parent={null}` — le retour ramène à l'accueil de l'application Android
// (`gameflex://home`, que sa WebView intercepte), comme Réglages › Accueil de l'application.
//
// DES PAGES DE RÉGLAGES : leurs boutons prennent le jeu des réglages (libs/ui.js, ButtonPlace).
export function SetupPage({ title = null, parent = "/", guides = null, children }) {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const location = useLocation();
    const machine = useSetup()?.state;
    // UNE VERSION D'ESSAI le dit, comme partout : dans la barre du haut, et sur un téléphone debout, qui n'en a pas, après le nom de l'accueil.
    const staging = Boolean(machine?.staging);
    const upright = useLayoutKind() === "portrait";
    // LE NOM DE CETTE MACHINE dans la marque et le pied (#951) : son hôte le dit, la page n'a pas de kernel à qui le demander.
    const edition = machine?.edition || "";
    const box = useRef(null);
    // La dernière entrée qui a eu la lumière : au démontage, la ligne touchée a déjà quitté la page.
    const lastKey = useRef(null);
    const goBack = parent === null ? () => returnToAppHome({ appHomeLink: true }) : () => navigate(parent);

    if (title && parent !== null) {
        titles.set(location.pathname, title);
    }
    const trail = !title || parent === null ? [] : setupTrail(parent, brandName(edition), t);

    usePadReach(box);
    useScreenInput({ back: title ? goBack : null });
    useEffect(() => {
        const root = box.current;
        const path = window.location.pathname;
        const back = root?.querySelector(`[data-key="${CSS.escape(leftFrom.get(path) || "")}"]`);
        focusElement(back || document.querySelector('[data-key="sp-back"]') || root?.querySelector("[data-nav]"), true);

        // En partant pour une autre adresse : la dernière ligne en lumière, celle qui a ouvert la page suivante. Le cadre
        // du chargement, que la page remplace à la même adresse, ne laisse rien.
        return () => {
            if (lastKey.current && window.location.pathname !== path) {
                leftFrom.set(path, lastKey.current);
            }
        };
    }, []);

    return (
        <ButtonPlace.Provider value="settings">
            <Page band={{ tone: "amber", icon: ICONS[edition] || "bi-pc-display", name: brandName(edition), facts: [machine?.hostname, machine?.version] }} title={title || brandName(edition)}
                badge={staging && upright && !title ? <span className="badge text-bg-warning text-uppercase">{t("brand.staging")}</span> : null}
                trail={trail} onBack={title ? goBack : null} bar={<BrandBar edition={edition} staging={staging} />} buttonPlace="settings" boxRef={box}>
                <div onFocus={(event) => { lastKey.current = event.target.closest("[data-key]")?.getAttribute("data-key") || lastKey.current; }}>
                    {children}
                    {guides && <GuideSection guides={guides} />}
                    <Footer edition={edition} />
                </div>
            </Page>
        </ButtonPlace.Provider>
    );
}

// UN RÉGLAGE DU SERVEUR (le port, celui du VPN, le dossier) : un champ, Enregistrer ; le serveur redémarre avec lui. Enregistré, on
// revient au bureau ; refusé, la raison sous le bouton (`apply(valeur, refused)`). Ailleurs que dans l'état de la console
// (le nom d'une manette, bluetooth/Name.jsx) : `value`, la valeur d'avant, et `parent`, la page où l'on revient. `lead` : ce qui passe avant le champ.
export function SettingForm({ field, title, help, kind = "text", guides, apply, value = undefined, parent = "/", lead = null }) {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { state } = useSetup();
    const initial = String((value === undefined ? state[field] : value) ?? "");
    const [values, setValues] = useState({ [field]: initial });
    const [pending, setPending] = useState(false);
    const form = formContext(values, setValues);
    const reply = useFormReply(values);
    const changed = values[field].trim() !== initial;

    return (
        <SetupPage title={title} parent={parent} guides={guides}>
            {lead}
            <Form props={{ onSubmit: async (event) => {
                event.preventDefault();

                if (!changed || pending) {
                    return;
                }
                reply.clear();
                setPending(true);
                const ok = await apply(values[field].trim(), reply.failed);
                setPending(false);

                if (ok) {
                    navigate(parent);
                }
            } }}>
                <Section title={title} help={help} sense="modify">
                    <Rows>
                        <TextRow id={field} label={title} context={form} props={{ inputMode: kind === "number" ? "numeric" : undefined, "data-key": `dc-${field}` }} />
                    </Rows>
                </Section>
                <ButtonSection state={saveState(t, { changed, pending })} reply={reply.view}>
                    <FormButton id={`dc-save-${field}`} label={t("settings.save")} isReplaced={changed} pending={pending} />
                </ButtonSection>
            </Form>
        </SetupPage>
    );
}
