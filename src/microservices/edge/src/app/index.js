import React, { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes, useHref, useLocation, useMatch } from "react-router-dom";
import { useTranslation } from "react-i18next";
// LES STYLES, DU PLUS GÉNÉRAL AU PLUS PARTICULIER : Bootstrap (la même version que la webapp, 5.3.8), compilé depuis ses sources
// avec le thème de GameFlex, tout Bootstrap, composants compris (« il faut toujours suivre Bootstrap », le porteur, 2026-11-12) ;
// ce qui reste des composants de Skeleton ; les polices et ce qui se choisit dans l'apparence ; les pièces de l'interface ; les
// bandes ; le front ; une partie. Le dernier qui parle l'emporte.
import "./styles/bootstrap.scss";
import "bootstrap-icons/font/bootstrap-icons.css";
import "./skeleton/skeleton.css";
import "./styles/fonts.css";
import "./styles/appearance.css";
import "./styles/pieces.css";
import "./styles/bands.css";
import "./styles/launcher.css";
import "./styles/play.css";
import "./i18n.js";
import { startLook } from "./libs/appearance.js";
import { AuthProvider, can, DataProvider, federatedId, useAuth, useData, usePlatforms } from "./libs/data.jsx";
import { CLIENT } from "./libs/client.js";
import { currentPath, GLOBAL_ROOTS, goToAddress, goToGlobal, goToPath, leaveServerPrefix, normalizeServerPath, prefixOf, routerBase, strayPath, useServerPrefix } from "./libs/server-route.js";
import { startClientVPN } from "./libs/client-vpn.js";
import { installInput } from "./libs/input.js";
import { registerServiceWorker } from "./libs/push.js";
import { applyLayout } from "./libs/layout.js";
import Login from "./screens/access/Login.jsx";
import RootSetup from "./screens/access/RootSetup.jsx";
import Join from "./screens/access/Join.jsx";
import Unreachable from "./screens/access/Unreachable.jsx";
import Cast from "./screens/access/Cast.jsx";
import Platforms from "./screens/library/Platforms.jsx";
import Library from "./screens/library/Library.jsx";
import Live from "./screens/live/Live.jsx";
import Search from "./screens/search/Search.jsx";
import Settings from "./settings/Settings.jsx";
import { RemoteAccount } from "./account/Account.jsx";
import { RemoteAdmin } from "./admin/Admin.jsx";
import ServerInfo from "./about/ThisServer.jsx";
import { IndexedRoute } from "./globals/settings-index.js";
import { FEDERATION } from "./account/GameflexFe.jsx";
import Play from "./screens/play/Play.jsx";
import SetupRoutes from "./setup/Routes.jsx";
import { atSetup, SETUP_BASE } from "./setup/host.js";
import { Keyboard } from "./shell/Keyboard.jsx";
import { SelectList } from "./shell/SelectList.jsx";
import { SheetHost } from "./shell/Sheet.jsx";
import { Toasts } from "./shell/Toasts.jsx";
import { SaveCountdown } from "./bricks/save-countdown.jsx";
import { PageGuard } from "./shell/PageGuard.jsx";
import { lastTabPath } from "./libs/tabs.js";

const CONSOLE_TABS = ["retrogaming", "streamex", "remoteplay"];

// L'INTERFACE DE GAMEFLEX (chantier 51, puis 114) : trois onglets (Retrogaming, Streamex, Remote Play), une console par écran
// qui défile en vertical, puis sa bibliothèque, ses fiches de jeux, une par écran ; En direct, derrière le nom ; les réglages en
// bandes, derrière l'engrenage. Chaque écran est une vraie route : le Retour du navigateur (et celui d'Android) remonte
// naturellement.
//
//   /mine/…, /<code>/…                      le serveur exploré, devant chacune des routes ci-dessous (chantier 107,
//                                           libs/server-route.js) : le serveur principal, ou un serveur fédéré par son code
//   /live                                   En direct (votre partie en cours, puis les autres)
//   /<onglet>/<console>                     l'écran d'une console (onglet : retrogaming, streamex, remoteplay)
//   /<onglet>/<console>/games/<ref>         sa bibliothèque, sur la fiche d'un jeu (?q=, ?source=)
//   /play/<session>                         la page d'une partie (Play.jsx, chantier 52 : ?play=1, ?launch=, ?state=) ;
//                                           PUBLIQUE pour la regarder (`#747`, le « watch » grand public : un lien
//                                           partagé, le récepteur Chromecast) — sans connexion, on la regarde seulement
//   /<code>/admin/…, /<code>/about          l'administration et les informations d'un serveur exploré
//                                           (admin/Admin.jsx, RemoteAdmin ; about/ThisServer.jsx)
//
// HORS DE TOUT SERVEUR (le porteur, 2026-12-21 : « /auth/login, /account/..., /about/..., /admin/... ») :
//   /account, /account/…                    Mon compte et ses pages (account/Account.jsx, globals/routes.js)
//   /admin, /admin/…                        les Réglages avancés du serveur principal (admin/Admin.jsx)
//   /about, /about/…                        À propos du serveur (le projet, les crédits, le Soutien) : PUBLIQUES
//                                           (about/About.jsx)
//   /search                                 la recherche, sur tous les serveurs et dans les réglages (screens/search/Search.jsx)
//   /auth/login, /auth/logout               la connexion et la déconnexion
//   /auth/join/<code>                       le lien d'un compte (Join.jsx, chantier 55) : PUBLIQUE, avant la porte de connexion
//   /<préfixe>/cast/<session>               envoyer une partie au téléviseur depuis Chrome (Cast.jsx, #124) : PUBLIQUE, avant la porte
//   /fe/…                                   le client de la fédération (chantier 100, B3 ; libs/client.js) : les mêmes
//                                           écrans, sans kernel à lui, chez les serveurs qu'il a rejoints
//   ailleurs                                le dernier onglet ouvert dans ce navigateur (Retrogaming d'abord)

// LA CONNEXION A SON ADRESSE (le porteur, 2026-12-21 : « /auth/login ») : une page qui la demande y mène, et retient
// d'où l'on venait (`from`, l'adresse entière).
function LoginGate() {
    const location = useLocation();
    const here = !prefixOf() && location.pathname === "/auth/login";

    useEffect(() => {
        if (!here) {
            goToGlobal("/auth/login", { replace: true, state: { from: currentPath() } });
        }
    }, [here]);

    return <Login />;
}

// CONNECTÉ, LA PAGE DE CONNEXION RAMÈNE OÙ L'ON ALLAIT : l'adresse retenue, sinon le dernier onglet du serveur principal.
function AfterLogin() {
    const location = useLocation();

    useEffect(() => {
        const from = location.state?.from;

        if (from && !from.includes("/auth/")) {
            goToAddress(from, { replace: true });
        } else {
            goToPath("", lastTabPath(), { replace: true });
        }
    }, []);

    return null;
}

// Hors de l'administration, des informations et de mon compte chez lui, une page des Réglages du serveur exploré est la
// nôtre (strayPath).
const SERVER_INFO_ROUTE = { entry: "serverInfo", path: "about", search: false };

function Screens() {
    const { t } = useTranslation();
    const { status, user, unreachable } = useAuth();
    const { capabilities, consoles, chosenServer } = useData();
    const plats = usePlatforms();
    const location = useLocation();
    const prefix = prefixOf();
    // UNE PAGE DES CINQ RACINES ATTEINTE SOUS UN PRÉFIXE (libs/server-route.js) : elle en sort, son état gardé.
    const stray = strayPath();
    const first = location.pathname.split("/")[1] || "";
    const global = !prefix && GLOBAL_ROOTS.includes(first);
    // UN ÉCRAN SANS PRÉFIXE (le Retour vers une adresse d'avant, un lien) : au serveur principal. Au client de la
    // fédération, le sélecteur mène au premier serveur qui répond (Shell.jsx).
    const unprefixed = !prefix && !global && !CLIENT;
    const joining = useMatch("/auth/join/:code");
    const watching = useMatch("/play/:sessionId");
    const casting = useMatch("/cast/:sessionId");
    // LE ROUTEUR EN RETARD SUR L'ADRESSE (chantier 107) : au Retour du navigateur, le routeur lit la nouvelle adresse un
    // rendu avant que sa base ne suive (App, useServerPrefix : chaque écouteur du vrai `popstate` a son rendu). Revenir
    // de Mon compte vers un écran d'un serveur exploré (`/<code>/live`) s'y lisait sous la base de Mon compte, ne
    // trouvait pas l'écran et partait vers le dernier onglet du serveur principal. Ce rendu-là n'affiche rien.
    const lagging = useHref("/") !== (routerBase(prefix) || "/");

    useEffect(() => {
        if (stray) {
            leaveServerPrefix(stray);
        } else if (unprefixed) {
            normalizeServerPath();
        }
    }, [stray, unprefixed, location.pathname]);

    if (stray || unprefixed || lagging) {
        return null;
    }

    // Le lien d'un compte s'ouvre connecté ou non (chantier 55) : la personne n'a pas encore de mot de passe.
    if (joining && global) {
        return <Join code={joining.params.code} />;
    }

    // Envoyer une partie au téléviseur (#124) : la fenêtre du PC ouvre cette page dans Chrome, qui n'y est pas connecté.
    // Là où l'hôte caste seulement : ni au client de la fédération, ni à GameFlex OS (#868).
    if (casting && prefix && can(capabilities, "castToTv")) {
        return (
            <Routes>
                <Route path="/cast/:sessionId" element={<Cast />} />
            </Routes>
        );
    }

    // LE SERVEUR PRINCIPAL NE RÉPOND PAS (`#1020`) : la page le dit, et l'attend.
    if (status === "loading") {
        return unreachable ? <Unreachable /> : <div className="splash">{t("games.loading")}</div>;
    }

    // REGARDER UNE PARTIE SANS COMPTE (`#747`) : son identifiant suffit, comme l'ancien /streaming public de la webapp
    // (le récepteur Chromecast l'ouvre ainsi). La page n'a pas de jeton : elle regarde, elle ne joue pas (Play.jsx).
    // Une session PERDUE en route (`#852`, data.jsx) revient à la connexion.
    if (status === "out" && watching && prefix) {
        return (
            <Routes>
                <Route path="/play/:sessionId" element={<Play />} />
            </Routes>
        );
    }

    // À PROPOS SE LIT SANS COMPTE (le porteur, 2026-12-21 : « On peut le montrer sans compte mais on affichera que les
    // informations basique ») : Ce serveur n'y dit rien de privé (about/ThisServer.jsx).
    if (status === "out" && global && first === "about") {
        return (
            <Routes>
                <Route path="/about/*" element={<Settings root="about" />} />
            </Routes>
        );
    }
    // LA RECHERCHE AUSSI : une page d'À propos s'y trouve sans compte.
    if (status === "out" && global && first === "search") {
        return <Search />;
    }

    if (status !== "in") {
        return <LoginGate />;
    }

    // ROOT NE FAIT QUE CRÉER L'ADMIN (chantier 94) : la seule page qu'il voit.
    if (user?.role_level === 0) {
        return <RootSetup />;
    }

    if (!plats) {
        return <div className="splash">{t("games.loading")}</div>;
    }

    // MON COMPTE, LES RÉGLAGES AVANCÉS, À PROPOS DU SERVEUR, LA SESSION : les pages du serveur principal, hors de tout serveur.
    if (global) {
        return (
            <Routes>
                <Route path="/account/*" element={<Settings root="account" />} />
                <Route path="/admin/*" element={<Settings root="admin" />} />
                <Route path="/about/*" element={<Settings root="about" />} />
                <Route path="/search" element={<Search />} />
                <Route path="/auth/login" element={<AfterLogin />} />
                <Route path="/auth/*" element={<Settings root="auth" />} />
            </Routes>
        );
    }

    if (!consoles.length) {
        // LE CLIENT DE LA FÉDÉRATION SANS SERVEUR QUI RÉPONDE (chantier 100, B3.2) : son accueil est la liste de ses
        // serveurs, d'où l'on en rejoint un.
        if (can(capabilities, "federationClient")) {
            return <ToGlobal path={FEDERATION} />;
        }

        return <div className="splash">{t("platforms.none")}</div>;
    }

    return (
        <Routes>
            <Route path="/live" element={<Live />} />
            {CONSOLE_TABS.map((tab) => [
                <Route key={tab} path={`/${tab}/:id?`} element={<Platforms key={tab} tab={tab} />} />,
                <Route key={`${tab}-games`} path={`/${tab}/:consoleId/games/:reference?`} element={<Library key={tab} tab={tab} />} />,
            ])}
            {/* UN SERVEUR EXPLORÉ (le porteur, 2026-12-21) : son administration, quand il me l'accorde, et ses informations ;
                mon compte chez lui (le 2026-12-24 : « la section Réglages servira celui du serveur choisit »). */}
            <Route path="/account/*" element={<RemoteAccount serverId={federatedId(chosenServer)} />} />
            <Route path="/admin/*" element={<RemoteAdmin serverId={federatedId(chosenServer)} />} />
            <Route path="/about" element={<IndexedRoute.Provider value={SERVER_INFO_ROUTE}><ServerInfo /></IndexedRoute.Provider>} />
            <Route path="/play/:sessionId" element={<Play />} />
            <Route path="*" element={<Navigate to={lastTabPath()} replace />} />
        </Routes>
    );
}

// LA PAGE QUI N'A PAS PU SE LIRE PENDANT UNE PANNE DU SERVEUR PRINCIPAL renaît quand il répond de nouveau (`#1020` ; data.jsx,
// `reloads`).
// CELLE QUI CASSE le dit, au lieu d'un écran noir (`#1025`, shell/PageGuard.jsx).
function CurrentScreen() {
    const { reloads } = useData();
    const { pathname } = useLocation();

    return <PageGuard at={pathname}><Screens key={reloads} /></PageGuard>;
}

// Les pages de l'accueil d'un appareil (`/setup`, plus bas) ont la même garde.
function SetupScreen() {
    const { pathname } = useLocation();

    return <PageGuard at={pathname} home={SETUP_BASE}><SetupRoutes /></PageGuard>;
}

// Une page des cinq racines depuis le routeur d'un serveur : on y va, sans préfixe.
function ToGlobal({ path }) {
    useEffect(() => {
        goToGlobal(path, { replace: true });
    }, [path]);

    return null;
}

// CE QUI SE POSE PAR-DESSUS TOUT ÉCRAN : une question au bas de l'écran, le clavier à l'écran, la liste d'un sélecteur, les avis.
const Overlays = () => (
    <>
        <SheetHost />
        <Keyboard />
        <SelectList />
        <SaveCountdown />
        <Toasts />
    </>
);

function App() {
    const prefix = useServerPrefix();

    useEffect(() => {
        installInput();
        // Les notifications push : le service worker, là où le navigateur le permet (libs/push.js). Pas au client de la
        // fédération (chantier 100, B4.1), ni sur l'accueil d'un appareil (chantier 110) : les notifications sont celles d'un
        // compte du serveur, que ces pages n'ont pas, et dans une coquille Android un service worker servirait la page d'avant
        // une mise à jour.
        if (!CLIENT && !atSetup()) {
            registerServiceWorker();
        }
        // LE CLIENT VPN DE L'APPLICATION GAMEFLEX FE (chantier 101, V5b) : il travaille tant que la page est ouverte, même
        // hors de sa page de réglages ; ailleurs que dans la coquille, rien.
        startClientVPN();
        const onResize = () => applyLayout();
        window.addEventListener("resize", onResize);

        return () => window.removeEventListener("resize", onResize);
    }, []);

    // L'ACCUEIL D'UN APPAREIL (chantiers 70 et 110, setup/Routes.jsx) : l'AppImage, GameFlex OS, l'application Android, GameFlex FE ; sans compte ni session.
    if (atSetup()) {
        return (
            <BrowserRouter basename={SETUP_BASE}>
                <div id="app">
                    <SetupScreen />
                    <Overlays />
                </div>
            </BrowserRouter>
        );
    }

    // LE SERVEUR EXPLORÉ (chantier 107, libs/server-route.js) : `/mine/…` ou `/<code>/…`. LE CLIENT DE LA FÉDÉRATION
    // (chantier 100, B3 ; libs/client.js) : les mêmes écrans sous `/fe/<code>/…`, ou `/fe/…` tant qu'aucun serveur n'est choisi.
    return (
        <BrowserRouter basename={routerBase(prefix)}>
            <AuthProvider>
                <AuthenticatedData>
                    <div id="app">
                        <CurrentScreen />
                        <Overlays />
                    </div>
                </AuthenticatedData>
            </AuthProvider>
        </BrowserRouter>
    );
}

// Les données ne se chargent qu'une fois connecté : la plupart des routes demandent le jeton.
function AuthenticatedData({ children }) {
    const { status, user } = useAuth();

    // Root (chantier 94) ne charge rien : le kernel ne lui ouvre rien, il ne fait que créer l'admin (RootSetup.jsx).
    if (status !== "in" || user?.role_level === 0) {
        return <DataProvider key="anonymous" idle>{children}</DataProvider>;
    }

    return <DataProvider key={user?.id || "in"}>{children}</DataProvider>;
}

applyLayout();
startLook();
if (!CLIENT && !atSetup()) {
    normalizeServerPath();
}
createRoot(document.getElementById("root")).render(<App />);
