// LA TABLE DES ROUTES DES RÉGLAGES (chantier 81, §2.2 ; le porteur, 2026-11-24 : « une route doit avoir un fichier jsx
// attribué ») : chaque route, son fichier, au chemin de la route — `/admin/logs/settings` → `admin/logs/Settings.jsx`.
// UN SEGMENT VARIABLE NE FAIT PAS DE DOSSIER (le porteur, 2026-11-26) : les segments fixes sont les dossiers, le dernier
// le nom du fichier — `/account/mysaves/:source/console/:consoleId/game/:gameId/note` →
// `account/mysaves/console/game/Note.jsx` ; une route qui finit par une variable prend le nom de ce qu'elle montre
// (`/admin/consoles/:consoleId` → `admin/consoles/Console.jsx`). Deux routes qui montrent la même page ont chacune
// leur fichier ; le second réexporte le premier.
// LES CINQ RACINES (chantier 107 ; le porteur, 2026-12-21) : `/settings` est parti, les adresses sont `/account/…`,
// `/admin/…`, `/about/…` et `/auth/…` — elles suivent les pages, jamais les sections. LES FICHIERS LES SUIVENT (le
// porteur, 2026-12-23 : « car ce serait plus facile pour les personnes qui voudront refaire leur propre interface ») :
// `account/`, `admin/`, `about/`, et les pages de `/auth` avec la connexion (`screens/access/`). CHAQUE LISTE DANS SON
// DOSSIER (le porteur, 2026-12-24) : account/Account.jsx, admin/Admin.jsx, about/About.jsx ; ce qu'elles partagent
// reste dans `settings/` (Settings.jsx, SettingsPage.jsx, Search.jsx).
// `entry` : l'entrée de la liste des Réglages dont elle dépend (son accès : administrateur, capacité de l'hôte — c'est la
// liste qui le sait : Account.jsx, Admin.jsx ou About.jsx) ; `capability` : une capacité de plus qu'exige la route
// seule.
//
// UNE ZONE PAS ENCORE REFAITE garde une seule route, son dossier entier (« consoles/* »), vers le fichier qui déclare
// encore ses propres pages : elle passe à un fichier par route quand le chantier y arrive. Une seule table dans les deux
// cas — jamais deux mécanismes.
import { CLIENT } from "../libs/client.js";
import RetroConsoles from "../admin/Retrogaming.jsx";
import StreamexConsoles from "../admin/Streamex.jsx";
import AddGame from "../admin/AddGame.jsx";
import ConsolePage from "../admin/consoles/Console.jsx";
import ConsoleStatus from "../admin/consoles/Status.jsx";
import ConsoleParams from "../admin/consoles/params/Emulator.jsx";
import ConsoleCores from "../admin/consoles/Cores.jsx";
import ConsoleMobileCores from "../admin/consoles/MobileCores.jsx";
import ConsoleBios from "../admin/consoles/Bios.jsx";
import ConsoleAppearance from "../admin/consoles/Appearance.jsx";
import ConsoleSlot from "../admin/consoles/appearance/Slot.jsx";
import ConsoleSlotSearch from "../admin/consoles/appearance/Search.jsx";
import ConsoleOrphans from "../admin/consoles/MetadataOrphans.jsx";
import ConsoleGames from "../admin/consoles/Games.jsx";
import GamesSource from "../admin/consoles/games/Source.jsx";
import GamesGame from "../admin/consoles/games/Game.jsx";
import GamesPatch from "../admin/consoles/games/Patch.jsx";
import GamesAppearance from "../admin/consoles/games/Appearance.jsx";
import GamesImage from "../admin/consoles/games/Image.jsx";
import GamesImageSearch from "../admin/consoles/games/ImageSearch.jsx";
import GamesInfos from "../admin/consoles/games/Infos.jsx";
import GamesStatus from "../admin/consoles/games/Status.jsx";
import GamesMatch from "../admin/consoles/games/Match.jsx";
import GamesCandidates from "../admin/consoles/games/Candidates.jsx";
import GamesForget from "../admin/consoles/games/Forget.jsx";
import GamesCheats, { CheatAddPage as GamesCheatAdd } from "../admin/consoles/games/Cheats.jsx";
import Credits from "../about/Credits.jsx";
import { DownloadPage } from "../about/Downloads.jsx";
import { LicencePage } from "../about/Licence.jsx";
import { ProjectPage } from "../about/Gameflex.jsx";
import Appearance from "../account/Appearance.jsx";
import { ApplicationPage } from "../account/Application.jsx";
import Gamepads from "../account/Gamepads.jsx";
import Pin from "../account/Pin.jsx";
import FederationPin from "../account/FederationPin.jsx";
import { ThisServer } from "../about/ThisServer.jsx";
import { LayoutPage as GamepadLayout } from "../account/gamepads/layout/Controller.jsx";
import ConnectedPads from "../account/gamepads/Connected.jsx";
import ConnectedPad from "../account/gamepads/connected/Pad.jsx";
import Federation from "../admin/Federation.jsx";
import FederationAdd from "../admin/PairingCode.jsx";
import FederationServerName from "../admin/federation/servers/Name.jsx";
import FederationTokenName from "../admin/federation/tokens/Name.jsx";
import ConnectionName from "../account/gameflex-fe/connections/Name.jsx";
import FederationNewToken from "../admin/Discovery.jsx";
import FederationServer from "../admin/federation/servers/Server.jsx";
import FederationRelayed from "../admin/federation/servers/Relayed.jsx";
import FederationToken from "../admin/federation/tokens/Token.jsx";
import Logout from "../screens/access/Logout.jsx";
import Logs from "../admin/Logs.jsx";
import ServerConfig from "../admin/Settings.jsx";
import ServerIdentity from "../admin/settings/Identity.jsx";
import Members from "../admin/Members.jsx";
import MemberConsoles from "../admin/members/Consoles.jsx";
import MemberInvitation from "../admin/members/Invitation.jsx";
import Member from "../admin/members/Member.jsx";
import NewMember from "../admin/members/New.jsx";
import MemberSaves from "../admin/members/Saves.jsx";
import MemberUsage from "../admin/members/Usage.jsx";
import MemberSessions from "../admin/members/usage/Sessions.jsx";
import ServerUsage from "../admin/Usage.jsx";
import ServerUsageGames from "../admin/usage/Games.jsx";
import ServerUsageSettings from "../admin/usage/Settings.jsx";
import Favorites from "../account/MyFavorites.jsx";
import FavoriteGame from "../account/myfavorites/Game.jsx";
import GameflexFe from "../account/GameflexFe.jsx";
import Connection from "../account/gameflex-fe/connections/Connection.jsx";
import NewConnection from "../account/Discovery.jsx";
import Server from "../account/gameflex-fe/servers/Server.jsx";
import AddFederatedServer from "../account/PairingCode.jsx";
import Saves from "../account/MySaves.jsx";
import SaveConsole from "../account/mysaves/console/Console.jsx";
import SaveConsoleGames from "../account/mysaves/console/All.jsx";
import SaveConsoleNote from "../account/mysaves/console/game/Note.jsx";
import SaveGame from "../account/mysaves/game/Game.jsx";
import SaveNote from "../account/mysaves/game/slot/Note.jsx";
import SaveSlots from "../account/mysaves/game/All.jsx";
import SaveSlot from "../account/mysaves/game/slot/Slot.jsx";
import SaveSource from "../account/mysaves/Source.jsx";
import MyUsage from "../account/MyUsage.jsx";
import UsageSource from "../account/myusage/Source.jsx";
import UsageSessions from "../account/myusage/Sessions.jsx";
import Account from "../account/Profile.jsx";
import Mfa from "../account/Mfa.jsx";
import MfaCodes from "../account/mfa/Codes.jsx";
import MfaDisable from "../account/mfa/Disable.jsx";
import Password from "../account/Password.jsx";
import Servers from "../account/Servers.jsx";
import Log from "../admin/logs/view/Log.jsx";
import LogsSettings from "../admin/logs/Settings.jsx";
import Resources from "../admin/Extension.jsx";
import ResourceAdd from "../admin/extension/Add.jsx";
import ResourceAddKind from "../admin/extension/add/Kind.jsx";
import ResourceDisk from "../admin/extension/disks/Disk.jsx";
import ResourceDisks from "../admin/extension/Disks.jsx";
import ResourceExternals from "../admin/extension/External.jsx";
import ResourceExternalEdit from "../admin/extension/external/Edit.jsx";
import ResourceExternalGames from "../admin/extension/external/Games.jsx";
import Cache from "../admin/Cache.jsx";
import Cast from "../admin/plugins/Cast.jsx";
import Plugins from "../admin/Plugins.jsx";
import SupportUs from "../about/SupportUs.jsx";
import Deactivate from "../account/Deactivate.jsx";
import CastApplication from "../admin/plugins/cast/Application.jsx";
import Vpn from "../admin/Vpn.jsx";
import VpnClient from "../account/VpnClient.jsx";
import VpnEndpoint from "../admin/vpn/Endpoint.jsx";
import VpnNewDevice from "../admin/vpn/New.jsx";
import Metadata from "../admin/plugins/Metadata.jsx";
import MetadataService from "../admin/plugins/metadata/Service.jsx";
import RemotePlay from "../admin/RemotePlay.jsx";
import PcGames from "../admin/Pc.jsx";
import PcPending from "../admin/pc/Pending.jsx";
import PcPendingGame from "../admin/pc/pending/Game.jsx";
import PcInstalled from "../admin/pc/Installed.jsx";
import Steam from "../admin/pc/Steam.jsx";
import SteamSetup from "../admin/pc/steam/Setup.jsx";
import RemotePlayBackground from "../admin/remote-play/Background.jsx";
import RemotePlayNew from "../admin/remote-play/New.jsx";
import { RescanPage } from "../admin/settings/Rescan.jsx";
import { TemplatesRoutes } from "../admin/templates/Templates.jsx";

// L'INDEX DE LA RECHERCHE DES RÉGLAGES (`#895` ; le porteur, 2026-12-08 : « rajoutes la section "Rechercher" qui aura un
// bar de recherche et qui affichera les liens vers la page correspondante ») : `title`, la clé du titre que la page
// affiche — la recherche le cherche et le montre, son fil d'Ariane dessous (settings/Search.jsx). Chaque route sans
// paramètre en a un ; `search: false` pour une page dont le titre vient de ce qu'elle montre (un jeu). Hors d'une version publiée, une page absente de l'index, ou dont le titre
// n'est plus celui de l'index, le dit dans la console (`[recherche]`, SettingsPage.jsx).
const ROUTES = [
    { entry: "profile", path: "account/profile", page: Account, title: "settings.items.profile.label" },
    { entry: "password", path: "account/password", page: Password, title: "settings.items.password.label" },
    { entry: "mfa", path: "account/mfa", page: Mfa, title: "settings.items.mfa.label" },
    { entry: "mfa", path: "account/mfa/codes", page: MfaCodes, title: "mfa.renewTitle" },
    { entry: "mfa", path: "account/mfa/disable", page: MfaDisable, title: "mfa.disableTitle" },
    { entry: "mySaves", path: "account/mysaves", page: Saves, title: "settings.items.mySaves.label" },
    { entry: "mySaves", path: "account/mysaves/:source", page: SaveSource },
    { entry: "mySaves", path: "account/mysaves/:source/game/:consoleId/:reference", page: SaveGame },
    { entry: "mySaves", path: "account/mysaves/:source/game/:consoleId/:reference/all", page: SaveSlots },
    { entry: "mySaves", path: "account/mysaves/:source/game/:consoleId/:reference/slot/:slot", page: SaveSlot },
    { entry: "mySaves", path: "account/mysaves/:source/game/:consoleId/:reference/slot/:slot/note", page: SaveNote },
    { entry: "mySaves", path: "account/mysaves/:source/console/:consoleId", page: SaveConsole },
    { entry: "mySaves", path: "account/mysaves/:source/console/:consoleId/all", page: SaveConsoleGames },
    { entry: "mySaves", path: "account/mysaves/:source/console/:consoleId/game/:gameId/note", page: SaveConsoleNote },
    { entry: "myFavorites", path: "account/myfavorites", page: Favorites, title: "settings.items.myFavorites.label" },
    { entry: "myUsage", path: "account/myusage", page: MyUsage, title: "settings.items.myUsage.label" },
    { entry: "myUsage", path: "account/myusage/:source", page: UsageSource },
    { entry: "myUsage", path: "account/myusage/:source/sessions", page: UsageSessions },
    { entry: "myFavorites", path: "account/myfavorites/game", page: FavoriteGame, search: false },
    { entry: "deactivate", path: "account/deactivate", page: Deactivate, capability: "deactivateSelf", title: "profile.deactivateTitle" },
    // LA FÉDÉRATION DE MON COMPTE, GAMEFLEX FE (chantier 107) : Changer de serveur (chantier 114), puis Rajouter un compte
    // fédéré, Fédérer mon compte, Mes fédérations (le porteur, 2026-12-22), leur page juste dessous. Le client de la fédération
    // a les mêmes pages pour ses comptes fédérés (une entrée par compte, libs/client.js) ; il n'a pas de compte à fédérer,
    // ni de connexion sortante.
    { entry: "servers", path: "account/servers", page: Servers, title: "settings.items.servers.label" },
    { entry: "gameflexFe", path: "account/gameflex-fe", page: GameflexFe, title: "settings.items.gameflexFe.label" },
    { entry: "discovery", path: "account/discovery", page: NewConnection, title: "settings.items.discovery.label", host: "server" },
    { entry: "gameflexFe", path: "account/gameflex-fe/connections/:id", page: Connection, host: "server" },
    { entry: "gameflexFe", path: "account/gameflex-fe/connections/:id/name", page: ConnectionName, host: "server" },
    { entry: "pairingCode", path: "account/pairing-code", page: AddFederatedServer, title: "settings.items.pairingCode.label" },
    { entry: "gameflexFe", path: "account/gameflex-fe/servers/:serverId", page: Server },
    { entry: "appearance", path: "account/appearance", page: Appearance, title: "settings.items.appearance.label" },
    { entry: "application", path: "account/application", page: ApplicationPage, title: "settings.items.application.label" },
    { entry: "gamepads", path: "account/gamepads", page: Gamepads, title: "settings.items.gamepads.label" },
    { entry: "gamepads", path: "account/gamepads/layout/:controller", page: GamepadLayout },
    { entry: "gamepads", path: "account/gamepads/connected", page: ConnectedPads, title: "gamepads.connected.title" },
    { entry: "gamepads", path: "account/gamepads/connected/:key", page: ConnectedPad },
    { entry: "pin", path: "account/pin", page: Pin, title: "settings.items.pin.label" },
    { entry: "federationPin", path: "account/federation-pin", page: FederationPin, title: "settings.items.federationPin.label", host: "server" },
    { entry: "thisServer", path: "about/this-server", page: ThisServer, title: "settings.items.thisServer.label" },
    { entry: "pcGames", path: "admin/pc", page: PcGames, title: "settings.items.pcGames.label" },
    { entry: "pcGames", path: "admin/pc/pending", page: PcPending, title: "pcGames.pending" },
    { entry: "pcGames", path: "admin/pc/pending/:reference", page: PcPendingGame },
    { entry: "pcGames", path: "admin/pc/installed", page: PcInstalled, title: "pcGames.installed" },
    { entry: "pcGames", path: "admin/pc/steam", page: Steam, title: "settings.items.steam.label" },
    { entry: "pcGames", path: "admin/pc/steam/setup", page: SteamSetup, title: "steam.setup" },
    { entry: "remotePlay", path: "admin/remote-play", page: RemotePlay, title: "settings.items.remotePlay.label" },
    { entry: "remotePlay", path: "admin/remote-play/new", page: RemotePlayNew, title: "remoteplay.addDevice" },
    { entry: "remotePlay", path: "admin/remote-play/:deviceId/background", page: RemotePlayBackground },
    { entry: "retrogaming", path: "admin/retrogaming", page: RetroConsoles, title: "settings.items.retrogaming.label" },
    { entry: "streamex", path: "admin/streamex", page: StreamexConsoles, title: "settings.items.streamex.label" },
    { entry: "consoles", path: "admin/add-game", page: AddGame, title: "addGame.title" },
    { entry: "consoles", path: "admin/consoles/:consoleId", page: ConsolePage },
    { entry: "consoles", path: "admin/consoles/:consoleId/status", page: ConsoleStatus },
    { entry: "consoles", path: "admin/consoles/:consoleId/params/:emulator", page: ConsoleParams },
    { entry: "consoles", path: "admin/consoles/:consoleId/cores", page: ConsoleCores },
    { entry: "consoles", path: "admin/consoles/:consoleId/mobile-cores", page: ConsoleMobileCores },
    { entry: "consoles", path: "admin/consoles/:consoleId/bios", page: ConsoleBios },
    { entry: "consoles", path: "admin/consoles/:consoleId/appearance", page: ConsoleAppearance },
    { entry: "consoles", path: "admin/consoles/:consoleId/appearance/search", page: ConsoleSlotSearch },
    { entry: "consoles", path: "admin/consoles/:consoleId/appearance/:slot", page: ConsoleSlot },
    { entry: "consoles", path: "admin/consoles/:consoleId/metadata-orphans", page: ConsoleOrphans },
    { entry: "consoles", path: "admin/consoles/:consoleId/games", page: ConsoleGames },
    { entry: "consoles", path: "admin/consoles/:consoleId/games/:source", page: GamesSource },
    { entry: "consoles", path: "admin/consoles/:consoleId/games/:source/game", page: GamesGame },
    { entry: "consoles", path: "admin/consoles/:consoleId/games/:source/patch", page: GamesPatch },
    { entry: "consoles", path: "admin/consoles/:consoleId/games/:source/appearance", page: GamesAppearance },
    { entry: "consoles", path: "admin/consoles/:consoleId/games/:source/image", page: GamesImage },
    { entry: "consoles", path: "admin/consoles/:consoleId/games/:source/image-search", page: GamesImageSearch },
    { entry: "consoles", path: "admin/consoles/:consoleId/games/:source/infos", page: GamesInfos },
    { entry: "consoles", path: "admin/consoles/:consoleId/games/:source/status", page: GamesStatus },
    { entry: "consoles", path: "admin/consoles/:consoleId/games/:source/match", page: GamesMatch },
    { entry: "consoles", path: "admin/consoles/:consoleId/games/:source/candidates", page: GamesCandidates },
    { entry: "consoles", path: "admin/consoles/:consoleId/games/:source/forget", page: GamesForget },
    { entry: "consoles", path: "admin/consoles/:consoleId/games/:source/cheats", page: GamesCheats },
    { entry: "consoles", path: "admin/consoles/:consoleId/games/:source/cheat-add", page: GamesCheatAdd },
    { entry: "cache", path: "admin/cache", page: Cache, title: "settings.items.cache.label" },
    { entry: "serverConfig", path: "admin/settings", page: ServerConfig, capability: "serverConfig", title: "settings.items.serverConfig.label" },
    { entry: "serverConfig", path: "admin/settings/identity", page: ServerIdentity, capability: "serverConfig", title: "settings.serverConfig.identity" },
    { entry: "logs", path: "admin/logs", page: Logs, title: "settings.items.logs.label" },
    { entry: "logs", path: "admin/logs/settings", page: LogsSettings, capability: "logSettings", title: "logs.settingsTitle" },
    { entry: "logs", path: "admin/logs/view/*", page: Log },
    { entry: "members", path: "admin/members", page: Members, title: "settings.items.members.label" },
    { entry: "members", path: "admin/members/new", page: NewMember, title: "members.create" },
    { entry: "members", path: "admin/members/:memberId", page: Member },
    { entry: "members", path: "admin/members/:memberId/invitation", page: MemberInvitation },
    { entry: "members", path: "admin/members/:memberId/consoles", page: MemberConsoles },
    { entry: "members", path: "admin/members/:memberId/saves", page: MemberSaves },
    { entry: "members", path: "admin/members/:memberId/usage", page: MemberUsage },
    { entry: "members", path: "admin/members/:memberId/usage/sessions", page: MemberSessions },
    { entry: "usage", path: "admin/usage", page: ServerUsage, title: "settings.items.usage.label" },
    { entry: "usage", path: "admin/usage/games", page: ServerUsageGames, title: "usage.gamesTitle" },
    { entry: "usage", path: "admin/usage/settings", page: ServerUsageSettings, title: "usage.settingsTitle" },
    { entry: "resources", path: "admin/extension", page: Resources, title: "settings.items.resources.label" },
    { entry: "resources", path: "admin/extension/disks", page: ResourceDisks, title: "resources.internalTitle" },
    { entry: "resources", path: "admin/extension/disks/:name", page: ResourceDisk },
    { entry: "resources", path: "admin/extension/external", page: ResourceExternals, title: "resources.external.title" },
    { entry: "resources", path: "admin/extension/external/:id/games", page: ResourceExternalGames },
    { entry: "resources", path: "admin/extension/external/:id/edit", page: ResourceExternalEdit },
    { entry: "resources", path: "admin/extension/add", page: ResourceAdd, title: "resources.external.add" },
    { entry: "resources", path: "admin/extension/add/:kind", page: ResourceAddKind },
    { entry: "federation", path: "admin/federation", page: Federation, title: "settings.items.federation.label", host: "server" },
    // LA FÉDÉRATION DU SERVEUR, GAMEFLEX EX (le porteur, 2026-12-22) : quatre lignes des Réglages avancés — Rajouter une
    // fédération, Fédérer mes contenus, VPN, Les fédérations —, leur page juste dessous.
    { entry: "fedDiscovery", path: "admin/discovery", page: FederationNewToken, capability: "issuesCatalogTokens", title: "settings.items.fedDiscovery.label" },
    { entry: "fedPairingCode", path: "admin/pairing-code", page: FederationAdd, title: "settings.items.fedPairingCode.label", host: "server" },
    { entry: "federation", path: "admin/federation/servers/:serverId", page: FederationServer, host: "server" },
    { entry: "federation", path: "admin/federation/servers/:serverId/relayed", page: FederationRelayed, host: "server" },
    { entry: "federation", path: "admin/federation/servers/:serverId/name", page: FederationServerName, host: "server" },
    { entry: "federation", path: "admin/federation/tokens/:tokenId", page: FederationToken, capability: "issuesCatalogTokens" },
    { entry: "federation", path: "admin/federation/tokens/:tokenId/name", page: FederationTokenName, capability: "issuesCatalogTokens" },
    { entry: "metadata", path: "admin/plugins/metadata", page: Metadata, title: "settings.items.metadata.label" },
    { entry: "metadata", path: "admin/plugins/metadata/:service", page: MetadataService },
    { entry: "cast", path: "admin/plugins/cast", page: Cast, title: "settings.items.cast.label" },
    { entry: "cast", path: "admin/plugins/cast/application", page: CastApplication, title: "settings.cast.applicationId" },
    { entry: "plugins", path: "admin/plugins", page: Plugins, title: "settings.items.plugins.label" },
    { entry: "vpn", path: "admin/vpn", page: Vpn, title: "settings.items.vpn.label" },
    { entry: "vpn", path: "admin/vpn/endpoint", page: VpnEndpoint, title: "vpn.endpoint" },
    { entry: "vpn", path: "admin/vpn/new", page: VpnNewDevice, title: "vpn.newDevice" },
    { entry: "vpnClient", path: "account/vpn-client", page: VpnClient, capability: "vpnClient", title: "settings.items.vpnClient.label" },
    { entry: "rescan", path: "admin/settings/rescan", page: RescanPage, title: "settings.items.rescan.label" },
    { entry: "gameflex", path: "about/gameflex", page: ProjectPage, title: "settings.items.gameflex.label" },
    { entry: "licence", path: "about/licence", page: LicencePage, title: "settings.items.licence.label" },
    { entry: "credits", path: "about/credits", page: Credits, title: "settings.items.credits.label" },
    { entry: "download", path: "about/downloads", page: DownloadPage, title: "settings.items.download.label" },
    { entry: "supportUs", path: "about/support-us", page: SupportUs, title: "settings.items.supportUs.label" },
    { entry: "logout", path: "auth/logout", page: Logout, title: "settings.items.logout.label" },
    { entry: "templates", path: "admin/templates/*", page: TemplatesRoutes },
];

// UNE LIGNE, UNE ADRESSE, SUR CHAQUE HÔTE : `host` dit d'une route qu'elle n'est que d'un serveur ou que du client de la
// fédération. Les pages de GameFlex FE sont les mêmes sur les deux (GameflexFe.jsx) : une entrée par compte fédéré.
export const SETTINGS_ROUTES = ROUTES.filter((route) => !route.host || route.host === (CLIENT ? "client" : "server"));

// L'adresse d'une entrée : sa première route.
export const settingsPath = (entry) => `/${SETTINGS_ROUTES.find((route) => route.entry === entry).path.replace("/*", "")}`;
