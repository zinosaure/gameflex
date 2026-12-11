import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router-dom";
import { focusElement, useScreenInput } from "../../libs/input.js";
import { toast } from "../../shell/Shell.jsx";
import { ButtonSection, saveState, useFormReply } from "../../bricks/ButtonSection.jsx";
import { Footer } from "../../bricks/Footer.jsx";
import { GuideSection } from "../../bricks/GuideSection.jsx";
import { PageHeader } from "../../bricks/PageHeader.jsx";
import { Rows } from "../../bricks/Rows.jsx";
import { Section } from "../../bricks/Section.jsx";
import { TextRow } from "../../bricks/TextRow.jsx";
import { InSettings } from "../../globals/backoffice.js";
import { returnToAppHome } from "../../libs/api.js";
import { brandName } from "../../libs/capabilities.js";
import { ButtonPlace } from "../../libs/ui.js";
import { Form, formContext, FormButton, usePadReach } from "../../ui/Forms.jsx";

// CE QUE LES PAGES DE LA CONSOLE DU PC PARTAGENT (chantier 70 ; une route, un fichier : chantier 81) — l'appel au
// lanceur, l'état de la console, le cadre d'une page, le formulaire d'un réglage. Pas une route.

// À LA TÉLÉ, OU DEPUIS UN TÉLÉPHONE ? La fenêtre de la machine ouvre la console sur 127.0.0.1 ; l'application Android
// appairée l'ouvre à son adresse au réseau (chantier 105, cmd/desktop/pairing.go). Ce qui ne vaut que pour l'écran de la
// machine (y ouvrir GameFlex, le QR de l'appairage) ne se montre qu'à la machine.
export const AT_MACHINE = ["127.0.0.1", "localhost", "[::1]"].includes(window.location.hostname);

// UN APPEL AU LANCEUR (cmd/desktop/console.go) : `/api/v1/desktop…`, servi à la machine et aux téléphones appairés.
export const call = async (path, method = "GET", body = undefined) => {
    try {
        const response = await fetch(`/api/v1/desktop${path}`, {
            method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined,
        });

        return { ok: response.ok, status: response.status, ...(await response.json()) };
    } catch {
        return { ok: false, status: 0 };
    }
};

const PORT_REFUSALS = ["invalid_port", "invalid_vpn_port"];

// L'ÉTAT DE LA CONSOLE, lu une fois et relu après chaque geste, jamais par sondage : `{ state, setState, act, save }`.
export const DesktopState = createContext(null);
export const useDesktopState = () => useContext(DesktopState);

export function useDesktop() {
    const { t } = useTranslation();
    const [state, setState] = useState(null);
    const reload = useCallback(async () => setState(await call("")), []);

    useEffect(() => {
        reload();
    }, [reload]);

    // Un geste : sa réponse est le nouvel état ; un refus se dit — sous le bouton quand le geste vient d'un FormButton
    // (`refused`, la réponse de sa section : `#917`), sinon un toast rouge.
    const act = async (path, body, method = "POST", refused = (text) => toast(text, "danger")) => {
        const answer = await call(path, method, body);

        if (answer.ok) {
            setState(answer);
        } else {
            // Un port hors de 1024-65535 (celui de la page, celui du VPN) se dit tel quel.
            refused(answer.code === "start_failed" ? t("desktop.startFailed", { detail: answer.detail || "" })
                : PORT_REFUSALS.includes(answer.code) ? t("desktop.portInvalid") : t("settings.actionFailed"));
        }

        return answer.ok;
    };
    const save = (patch, refused) => act("/settings", { port: state.port, library: state.library, ...patch }, "PUT", refused);

    return { state, setState, act, save };
}

// LE SYSTÈME EN DIRECT (cmd/desktop/system.go) : le flux `/system/events`, lu tant que la page est ouverte — la console
// pousse une ligne à chaque changement (une manette trouvée, un réseau qui monte), jamais par sondage. `topics` :
// `bluetooth` (ouvert, il fait chercher les manettes), `network` (il fait chercher les réseaux). Rend `[état, setÉtat]` :
// la réponse d'un geste s'y pose sans attendre la ligne suivante.
export function useSystemEvents(topics) {
    const [live, setLive] = useState(null);
    const query = Object.keys(topics).filter((name) => topics[name]).map((name) => `${name}=1`).join("&");

    useEffect(() => {
        const controller = new AbortController();

        (async () => {
            try {
                const response = await fetch(`/api/v1/desktop/system/events?${query}`, { signal: controller.signal });
                const reader = response.body.getReader();
                const decoder = new TextDecoder();
                let buffered = "";

                for (;;) {
                    const { value, done } = await reader.read();

                    if (done) {
                        break;
                    }
                    buffered += decoder.decode(value, { stream: true });
                    const lines = buffered.split("\n");
                    buffered = lines.pop();
                    const last = lines.filter(Boolean).pop();

                    if (last) {
                        setLive(JSON.parse(last));
                    }
                }
            } catch {
                // La page se ferme (le flux s'arrête avec elle), ou la console ne répond plus : l'état d'avant reste.
            }
        })();

        return () => controller.abort();
    }, [query]);

    return [live, setLive];
}

// La force d'un signal Wi-Fi en barres (Bootstrap Icons) : une, deux, trois.
export const signalIcon = (strength) => (strength >= 67 ? "bi-wifi" : strength >= 34 ? "bi-wifi-2" : "bi-wifi-1");

// La ligne d'où l'on a quitté chaque page (son data-key), par page : la lumière y revient au retour.
const leftFrom = new Map();

// LE FIL D'ARIANE DES PAGES DE LA MACHINE (#960 ; le porteur, 2026-12-10 : « il faut aussi que tous les titres dans
// Gameflex OS config ait la fil d'Ariane pour revenir à la page de départ ») : celui des Réglages (PageHeader `trail`,
// Crumbs), de l'accueil de la console — « GameFlex OS » (« Ça doit être GameFlex OS / ... »), GameFlex DK sur
// l'AppImage — à la page parente. Chaque page retient son titre à son
// adresse (`titles`), comme dans les Réglages ; un niveau qu'on n'a pas traversé (un lien direct) se nomme par sa page
// (`LEVELS`), sinon par son segment.
const titles = new Map();
const LEVELS = { "/desktop/disks": "desktop.disks", "/desktop/bluetooth": "desktop.bluetooth", "/desktop/network": "desktop.network", "/desktop/join": "desktop.join",
    "/desktop/federation": "desktop.federation" };

function desktopTrail(parent, home, t) {
    const segments = parent.split("/").filter(Boolean);
    const trail = [{ label: home, to: "/desktop" }];

    for (let depth = 2; depth <= segments.length; depth += 1) {
        const path = `/${segments.slice(0, depth).join("/")}`;
        trail.push({ label: titles.get(path) || (LEVELS[path] ? t(LEVELS[path]) : decodeURIComponent(segments[depth - 1])), to: path });
    }

    return trail;
}

// LE CADRE D'UNE PAGE : la barre du haut, puis la boîte des Réglages ; l'accueil n'a pas de retour. Le guide de la page
// (`guides`) et le pied de page sous chacune (chantier 81 : « Guide et pied de page sur toutes les pages »).
// LA BARRE DU HAUT DES AUTRES ACCUEILS (`#937`, issue #121 ; le porteur, 2026-12-10 : « faire en sorte que le Gameflex OS,
// FE, Apk et AppImage suit la même modèle d'interface. C'est à dire avoir le même header à l'accueil », puis « A ») : celle
// du launcher (`.topbar`, shell/Shell.jsx) et de l'APK (`Bricks.topbar`), la marque seule — ni compte, ni Réglages, ni
// onglets derrière elle sur la console de la machine. Elle remplace le titre « GameFlex » de la boîte.
//
// À LA MANETTE, COMME UNE PAGE DES RÉGLAGES (`#857` ; le porteur, 2026-12-07 : « la manette ne fonctionne pas sur la home
// […]. Il faut le faire (pour toutes plateformes) ») : B remonte à la page parente (rien sur l'accueil) ; la croix
// atteint aussi les contrôles que Skeleton dessine seul (usePadReach) ; la lumière se pose à l'ouverture — sur la ligne
// d'où l'on était parti quand on revient, sinon sur le retour, sinon sur la première entrée. La croix y circulait déjà,
// mais rien ne répondait à B, et rien n'avait la lumière avant le premier geste.
//
// DEPUIS LE TÉLÉPHONE, L'ACCUEIL A SON RETOUR (le porteur, 2026-12-10 : « depuis l'APK quand j'ouvre GameFlex OS. Je n'ai
// pas de bouton retour vers l'App mobile ») : `parent={null}` — le retour ramène à l'accueil de l'application Android
// (`gameflex://home`, que sa WebView intercepte), comme Réglages › Accueil de l'application.
//
// DES PAGES DE RÉGLAGES (le porteur, le même jour : « les boutons retour sont en success au lieu de primary ») : leurs
// boutons prennent le jeu des Réglages (libs/ui.js, ButtonPlace) — primary pour revenir et valider, danger pour ce qui
// détruit —, comme les pages de l'APK. La barre du haut reste un écran.
//
// LA BARRE DU HAUT N'A QUE LA MARQUE (`.screen.desktop`, launcher.css) : en portrait, elle ne garde pas la place des
// onglets du launcher (le porteur : « le header a trop d'espace »).
export function DesktopPage({ title = null, parent = "/desktop", guides = null, children }) {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const location = useLocation();
    const machine = useDesktopState()?.state;
    // LE NOM DE CETTE MACHINE dans la marque et le pied (#951) : GameFlex OS en mode console, GameFlex DK sinon — sa
    // console le sait (`kiosk`), la page n'a pas de kernel à qui le demander.
    const edition = machine?.kiosk ? "OS" : "DK";
    const box = useRef(null);
    // La dernière entrée qui a eu la lumière : au démontage, la ligne touchée a déjà quitté la page.
    const lastKey = useRef(null);
    const goBack = parent === null ? () => returnToAppHome({ appHomeLink: true }) : () => navigate(parent);

    if (title && parent !== null) {
        titles.set(location.pathname, title);
    }
    const trail = parent === null ? [] : desktopTrail(parent, brandName(edition), t);

    usePadReach(box);
    useScreenInput({ back: title ? goBack : () => {} });
    useEffect(() => {
        const root = box.current;
        const path = location.pathname;
        const back = root?.querySelector(`[data-key="${CSS.escape(leftFrom.get(path) || "")}"]`);
        focusElement(back || root?.querySelector('[data-key="sp-back"]') || root?.querySelector("[data-nav]"), true);

        // En partant pour une autre adresse : la dernière ligne en lumière, celle qui a ouvert la page suivante. Le cadre
        // du chargement, que la page remplace à la même adresse, ne laisse rien.
        return () => {
            if (lastKey.current && window.location.pathname !== path) {
                leftFrom.set(path, lastKey.current);
            }
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    return (
        <main className="screen tabbed desktop" data-nav-layer>
            <header className="topbar">
                <span className="brand">{brandName(edition)}</span>
            </header>
            <div className="gbody d-flex flex-column">
                <div className="lcol px-0 flex-grow-1" data-scroller>
                    {/* LES VALEURS EN COULEUR, COMME DANS LES RÉGLAGES (globals/backoffice.js ; le porteur, 2026-12-10 : « les
                        valeurs sont d'une autre couleur. Vois sur ce qui existe déjà ») : l'état, un port, un dossier. */}
                    <ButtonPlace.Provider value="settings">
                        <InSettings.Provider value>
                            <div ref={box} className="settings-box w-100 mx-auto" data-button-place="settings"
                                onFocus={(event) => { lastKey.current = event.target.closest("[data-key]")?.getAttribute("data-key") || lastKey.current; }}>
                                {title && <PageHeader title={title} onBack={goBack} trail={trail} />}
                                {children}
                                {guides && <GuideSection guides={guides} />}
                                <Footer edition={edition} />
                            </div>
                        </InSettings.Provider>
                    </ButtonPlace.Provider>
                </div>
            </div>
        </main>
    );
}

// UN RÉGLAGE DU SERVEUR (le port, celui du VPN, le dossier) : un champ, Enregistrer ; le serveur redémarre avec lui. Enregistré, on
// revient au bureau ; refusé, la raison sous le bouton (`apply(valeur, refused)`). Ailleurs que dans l'état de la console
// (le nom d'une manette, bluetooth/Name.jsx) : `value`, la valeur d'avant, et `parent`, la page où l'on revient.
export function SettingForm({ field, title, help, kind = "text", guides, apply, value = undefined, parent = "/desktop" }) {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const { state } = useDesktopState();
    const initial = String((value === undefined ? state[field] : value) ?? "");
    const [values, setValues] = useState({ [field]: initial });
    const [pending, setPending] = useState(false);
    const form = formContext(values, setValues);
    const reply = useFormReply(values);
    const changed = values[field].trim() !== initial;

    return (
        <DesktopPage title={title} parent={parent} guides={guides}>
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
        </DesktopPage>
    );
}

// REJOINDRE UN SERVEUR (join.go) : son adresse vérifiée, puis il s'ouvre dans la fenêtre, sous son compte de là-bas.
// `refused` : le refus, sous le bouton du formulaire du lien (`#917`) ; un toast depuis une ligne.
const JOIN_ERRORS = { join_not_link: "desktop.joinNotLink", join_not_gameflex: "desktop.joinNotGameflex" };

export function useJoin() {
    const { t } = useTranslation();
    const { setState } = useDesktopState();

    return async (link, refused = (text) => toast(text, "danger")) => {
        const answer = await call("/join", "POST", { link });

        if (!answer.ok) {
            refused(t(JOIN_ERRORS[answer.code] || "settings.actionFailed", { origin: answer.detail || link }));

            return false;
        }
        setState(answer);
        window.location.href = `${answer.joined[0].origin}/`;

        return true;
    };
}
