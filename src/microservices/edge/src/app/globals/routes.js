// LA TABLE DES ROUTES DES RÉGLAGES (chantier 81, §2.2 ; le porteur, 2026-11-24 : « une route doit avoir un fichier jsx
// attribué ») : chaque route, son fichier, au chemin de la route — `/settings/logs/settings` → `settings/logs/Settings.jsx`.
// UN SEGMENT VARIABLE NE FAIT PAS DE DOSSIER (le porteur, 2026-11-26) : les segments fixes sont les dossiers, le dernier
// le nom du fichier — `/settings/profile/saves/:source/console/:consoleId/game/:gameId/note` →
// `settings/profile/saves/console/game/Note.jsx` ; une route qui finit par une variable prend son nom
// (`/settings/consoles/:consoleId` → `settings/consoles/Console.jsx`). Deux routes qui montrent la même page ont chacune
// leur fichier ; le second réexporte le premier.
// `entry` : l'entrée de la liste des Réglages dont elle dépend (son accès : administrateur, capacité de l'hôte — c'est la
// liste qui le sait, Settings.jsx) ; `capability` : une capacité de plus qu'exige la route seule.
//
// UNE ZONE PAS ENCORE REFAITE garde une seule route, son dossier entier (« consoles/* »), vers le fichier qui déclare
// encore ses propres pages : elle passe à un fichier par route quand le chantier y arrive. Une seule table dans les deux
// cas — jamais deux mécanismes.
import Consoles from "../settings/Consoles.jsx";
import ConsolePage from "../settings/consoles/Console.jsx";
import ConsoleStatus from "../settings/consoles/Status.jsx";
import ConsoleParams from "../settings/consoles/params/Emulator.jsx";
import ConsoleCores from "../settings/consoles/Cores.jsx";
import ConsoleMobileCores from "../settings/consoles/MobileCores.jsx";
import ConsoleBios from "../settings/consoles/Bios.jsx";
import ConsoleCore from "../settings/consoles/cores/Core.jsx";
import ConsoleBiosFile from "../settings/consoles/bios/File.jsx";
import ConsoleAppearance from "../settings/consoles/Appearance.jsx";
import ConsoleSlot from "../settings/consoles/appearance/Slot.jsx";
import ConsoleSlotSearch from "../settings/consoles/appearance/Search.jsx";
import ConsoleOrphans from "../settings/consoles/MetadataOrphans.jsx";
import ConsoleGames from "../settings/consoles/Games.jsx";
import GamesSource from "../settings/consoles/games/Source.jsx";
import GamesGame from "../settings/consoles/games/Game.jsx";
import GamesPatch from "../settings/consoles/games/Patch.jsx";
import GamesAppearance from "../settings/consoles/games/Appearance.jsx";
import GamesImage from "../settings/consoles/games/Image.jsx";
import GamesImageSearch from "../settings/consoles/games/ImageSearch.jsx";
import GamesInfos from "../settings/consoles/games/Infos.jsx";
import GamesStatus from "../settings/consoles/games/Status.jsx";
import GamesMatch from "../settings/consoles/games/Match.jsx";
import GamesCandidates from "../settings/consoles/games/Candidates.jsx";
import GamesForget from "../settings/consoles/games/Forget.jsx";
import GamesCheats, { CheatAddPage as GamesCheatAdd, CheatPage as GamesCheat } from "../settings/consoles/games/Cheats.jsx";
import Credits from "../settings/Credits.jsx";
import { DownloadPage } from "../settings/Download.jsx";
import { LicencePage } from "../settings/Licence.jsx";
import { ProjectPage } from "../settings/Gameflex.jsx";
import { ApplicationPage } from "../settings/Application.jsx";
import Gamepads from "../settings/Gamepads.jsx";
import Pin from "../settings/Pin.jsx";
import ClientUpdate from "../settings/Update.jsx";
import { LayoutPage as GamepadLayout } from "../settings/gamepads/layout/Controller.jsx";
import ConnectedPads from "../settings/gamepads/Connected.jsx";
import ConnectedPad from "../settings/gamepads/connected/Pad.jsx";
import { InvitePage } from "../settings/Invite.jsx";
import Catalog from "../settings/catalog/Games.jsx";
import CatalogGame from "../settings/catalog/games/Game.jsx";
import Federation from "../settings/Federation.jsx";
import FederationAccesses from "../settings/federation/Access.jsx";
import FederationAdd, { AddServerQr as FederationAddQr, AddServerToken as FederationAddToken } from "../settings/federation/Add.jsx";
import FederationInvitation from "../settings/federation/invitations/Invitation.jsx";
import FederationServerName from "../settings/federation/servers/Name.jsx";
import FederationTokenName from "../settings/federation/tokens/Name.jsx";
import ConnectionName from "../settings/profile/federation/connections/Name.jsx";
import FederationNewToken, { NewTokenQr as FederationNewTokenQr, NewTokenToken as FederationNewTokenToken } from "../settings/federation/NewToken.jsx";
import FederationPending from "../settings/federation/Pending.jsx";
import FederationServer from "../settings/federation/servers/Server.jsx";
import FederationRelayed from "../settings/federation/servers/Relayed.jsx";
import FederationServers from "../settings/federation/Servers.jsx";
import FederationToken from "../settings/federation/tokens/Token.jsx";
import FederationTokenConsoles from "../settings/federation/tokens/Consoles.jsx";
import Logout from "../settings/Logout.jsx";
import Logs from "../settings/Logs.jsx";
import ServerConfig from "../settings/ServerConfig.jsx";
import ServerIdentity from "../settings/server-config/Identity.jsx";
import ServerLimits from "../settings/server-config/Limits.jsx";
import ServerPlayers from "../settings/server-config/Players.jsx";
import Members from "../settings/Members.jsx";
import MemberConsoles from "../settings/members/Consoles.jsx";
import Member from "../settings/members/Member.jsx";
import NewMember from "../settings/members/New.jsx";
import MemberSaves from "../settings/members/Saves.jsx";
import Profile from "../settings/Profile.jsx";
import Favorites from "../settings/profile/Favorites.jsx";
import FavoriteGame from "../settings/profile/favorites/Game.jsx";
import MyFederation from "../settings/profile/Federation.jsx";
import Connections from "../settings/profile/federation/Connections.jsx";
import Connection from "../settings/profile/federation/connections/Connection.jsx";
import NewConnection, { NewConnectionQr, NewConnectionToken } from "../settings/profile/federation/NewConnection.jsx";
import PendingConnections from "../settings/profile/federation/Pending.jsx";
import PendingConnection from "../settings/profile/federation/pending/Invitation.jsx";
import Servers from "../settings/profile/federation/Servers.jsx";
import Server from "../settings/profile/federation/servers/Server.jsx";
import Saves from "../settings/profile/Saves.jsx";
import SaveConsole from "../settings/profile/saves/console/Console.jsx";
import SaveConsoleGames from "../settings/profile/saves/console/All.jsx";
import SaveConsoleGame from "../settings/profile/saves/console/game/Game.jsx";
import SaveConsoleNote from "../settings/profile/saves/console/game/Note.jsx";
import SaveGame from "../settings/profile/saves/game/Game.jsx";
import SaveNote from "../settings/profile/saves/game/slot/Note.jsx";
import SaveSlots from "../settings/profile/saves/game/All.jsx";
import SaveSlot from "../settings/profile/saves/game/slot/Slot.jsx";
import SaveSource from "../settings/profile/saves/Source.jsx";
import Account from "../settings/profile/Account.jsx";
import Mfa from "../settings/profile/Mfa.jsx";
import MfaCodes from "../settings/profile/mfa/Codes.jsx";
import MfaDisable from "../settings/profile/mfa/Disable.jsx";
import Password from "../settings/profile/Password.jsx";
import Log from "../settings/logs/view/Log.jsx";
import LogsSettings from "../settings/logs/Settings.jsx";
import Resources from "../settings/Resources.jsx";
import ResourceAdd from "../settings/resources/Add.jsx";
import ResourceAddKind from "../settings/resources/add/Kind.jsx";
import ResourceDisk from "../settings/resources/disks/Disk.jsx";
import ResourceDisks from "../settings/resources/Disks.jsx";
import ResourceExternals from "../settings/resources/External.jsx";
import ResourceExternal from "../settings/resources/external/External.jsx";
import ResourceExternalEdit from "../settings/resources/external/Edit.jsx";
import ResourceExternalGames from "../settings/resources/external/Games.jsx";
import Cache from "../settings/Cache.jsx";
import CacheEntry from "../settings/cache/Entry.jsx";
import Cast from "../settings/Cast.jsx";
import CastApplication from "../settings/cast/Application.jsx";
import Vpn from "../settings/Vpn.jsx";
import VpnClient from "../settings/VpnClient.jsx";
import VpnDevice from "../settings/vpn/Device.jsx";
import VpnEndpoint from "../settings/vpn/Endpoint.jsx";
import VpnNewDevice from "../settings/vpn/New.jsx";
import Metadata from "../settings/Metadata.jsx";
import MetadataService from "../settings/metadata/Service.jsx";
import RemotePlay from "../settings/RemotePlay.jsx";
import PcGames from "../settings/PcGames.jsx";
import PcPending from "../settings/pc-games/Pending.jsx";
import PcPendingGame from "../settings/pc-games/PendingGame.jsx";
import PcInstalled from "../settings/pc-games/Installed.jsx";
import Steam from "../settings/pc-games/Steam.jsx";
import SteamSetup from "../settings/pc-games/steam/Setup.jsx";
import RemotePlayBackground from "../settings/remote-play/Background.jsx";
import RemotePlayDevice from "../settings/remote-play/Device.jsx";
import RemotePlayNew from "../settings/remote-play/New.jsx";
import { RescanPage } from "../settings/Rescan.jsx";
import { TemplatesRoutes } from "../settings/templates/Templates.jsx";

// L'INDEX DE LA RECHERCHE DES RÉGLAGES (`#895` ; le porteur, 2026-12-08 : « rajoutes la section "Rechercher" qui aura un
// bar de recherche et qui affichera les liens vers la page correspondante ») : `title`, la clé du titre que la page
// affiche — la recherche le cherche et le montre, son fil d'Ariane dessous (settings/Search.jsx). Chaque route sans
// paramètre en a un ; `search: false` pour une page dont le titre vient de ce qu'elle montre (un jeu). Hors d'une version publiée, une page absente de l'index, ou dont le titre
// n'est plus celui de l'index, le dit dans la console (`[recherche]`, SettingsPage.jsx).
export const SETTINGS_ROUTES = [
    { entry: "profile", path: "profile", page: Profile, title: "settings.items.profile.label" },
    { entry: "profile", path: "profile/account", page: Account, title: "settings.items.account.label" },
    { entry: "profile", path: "profile/password", page: Password, title: "settings.items.password.label" },
    { entry: "profile", path: "profile/mfa", page: Mfa, title: "settings.items.mfa.label" },
    { entry: "profile", path: "profile/mfa/codes", page: MfaCodes, title: "mfa.renewTitle" },
    { entry: "profile", path: "profile/mfa/disable", page: MfaDisable, title: "mfa.disableTitle" },
    { entry: "profile", path: "profile/federation", page: MyFederation, title: "settings.items.myFederation.label" },
    { entry: "profile", path: "profile/federation/connections", page: Connections, title: "myFed.connections" },
    { entry: "profile", path: "profile/federation/connections/new", page: NewConnection, title: "myFed.newConnection" },
    { entry: "profile", path: "profile/federation/connections/new/qr", page: NewConnectionQr, title: "myFed.newConnectionQr" },
    { entry: "profile", path: "profile/federation/connections/new/token", page: NewConnectionToken, title: "myFed.newConnectionToken" },
    { entry: "profile", path: "profile/federation/connections/pending", page: PendingConnections, title: "myFed.pendingTitle" },
    { entry: "profile", path: "profile/federation/connections/pending/:invitationId", page: PendingConnection },
    { entry: "profile", path: "profile/federation/connections/:id", page: Connection },
    { entry: "profile", path: "profile/federation/connections/:id/name", page: ConnectionName },
    { entry: "profile", path: "profile/federation/servers", page: Servers, title: "myFed.servers" },
    { entry: "profile", path: "profile/federation/servers/:serverId", page: Server },
    { entry: "profile", path: "profile/saves", page: Saves, title: "settings.items.mySaves.label" },
    { entry: "profile", path: "profile/saves/:source", page: SaveSource },
    { entry: "profile", path: "profile/saves/:source/game/:consoleId/:reference", page: SaveGame },
    { entry: "profile", path: "profile/saves/:source/game/:consoleId/:reference/all", page: SaveSlots },
    { entry: "profile", path: "profile/saves/:source/game/:consoleId/:reference/slot/:slot", page: SaveSlot },
    { entry: "profile", path: "profile/saves/:source/game/:consoleId/:reference/slot/:slot/note", page: SaveNote },
    { entry: "profile", path: "profile/saves/:source/console/:consoleId", page: SaveConsole },
    { entry: "profile", path: "profile/saves/:source/console/:consoleId/all", page: SaveConsoleGames },
    { entry: "profile", path: "profile/saves/:source/console/:consoleId/game/:gameId", page: SaveConsoleGame },
    { entry: "profile", path: "profile/saves/:source/console/:consoleId/game/:gameId/note", page: SaveConsoleNote },
    { entry: "profile", path: "profile/favorites", page: Favorites, title: "settings.items.myFavorites.label" },
    { entry: "profile", path: "profile/favorites/game", page: FavoriteGame, search: false },
    { entry: "catalogGames", path: "catalog/games", page: Catalog, title: "settings.items.catalogGames.label" },
    { entry: "catalogGames", path: "catalog/games/game", page: CatalogGame, search: false },
    { entry: "application", path: "application", page: ApplicationPage, title: "settings.items.application.label" },
    { entry: "gamepads", path: "gamepads", page: Gamepads, title: "settings.items.gamepads.label" },
    { entry: "gamepads", path: "gamepads/layout/:controller", page: GamepadLayout },
    { entry: "gamepads", path: "gamepads/connected", page: ConnectedPads, title: "gamepads.connected.title" },
    { entry: "gamepads", path: "gamepads/connected/:key", page: ConnectedPad },
    { entry: "pin", path: "pin", page: Pin, title: "settings.items.pin.label" },
    { entry: "update", path: "update", page: ClientUpdate, title: "settings.items.update.label" },
    { entry: "invite", path: "invite", page: InvitePage, title: "settings.items.invite.label" },
    { entry: "pcGames", path: "pc-games", page: PcGames, title: "settings.items.pcGames.label" },
    { entry: "pcGames", path: "pc-games/pending", page: PcPending, title: "pcGames.pending" },
    { entry: "pcGames", path: "pc-games/pending/:reference", page: PcPendingGame },
    { entry: "pcGames", path: "pc-games/installed", page: PcInstalled, title: "pcGames.installed" },
    { entry: "pcGames", path: "pc-games/steam", page: Steam, title: "settings.items.steam.label" },
    { entry: "pcGames", path: "pc-games/steam/setup", page: SteamSetup, title: "steam.setup" },
    { entry: "remotePlay", path: "remote-play", page: RemotePlay, title: "settings.items.remotePlay.label" },
    { entry: "remotePlay", path: "remote-play/new", page: RemotePlayNew, title: "remoteplay.addDevice" },
    { entry: "remotePlay", path: "remote-play/:deviceId", page: RemotePlayDevice },
    { entry: "remotePlay", path: "remote-play/:deviceId/background", page: RemotePlayBackground },
    { entry: "consoles", path: "consoles", page: Consoles, title: "settings.items.consoles.label" },
    { entry: "consoles", path: "consoles/:consoleId", page: ConsolePage },
    { entry: "consoles", path: "consoles/:consoleId/status", page: ConsoleStatus },
    { entry: "consoles", path: "consoles/:consoleId/params/:emulator", page: ConsoleParams },
    { entry: "consoles", path: "consoles/:consoleId/cores", page: ConsoleCores },
    { entry: "consoles", path: "consoles/:consoleId/mobile-cores", page: ConsoleMobileCores },
    { entry: "consoles", path: "consoles/:consoleId/bios", page: ConsoleBios },
    { entry: "consoles", path: "consoles/:consoleId/cores/:name", page: ConsoleCore },
    { entry: "consoles", path: "consoles/:consoleId/bios/:name", page: ConsoleBiosFile },
    { entry: "consoles", path: "consoles/:consoleId/appearance", page: ConsoleAppearance },
    { entry: "consoles", path: "consoles/:consoleId/appearance/search", page: ConsoleSlotSearch },
    { entry: "consoles", path: "consoles/:consoleId/appearance/:slot", page: ConsoleSlot },
    { entry: "consoles", path: "consoles/:consoleId/metadata-orphans", page: ConsoleOrphans },
    { entry: "consoles", path: "consoles/:consoleId/games", page: ConsoleGames },
    { entry: "consoles", path: "consoles/:consoleId/games/:source", page: GamesSource },
    { entry: "consoles", path: "consoles/:consoleId/games/:source/game", page: GamesGame },
    { entry: "consoles", path: "consoles/:consoleId/games/:source/patch", page: GamesPatch },
    { entry: "consoles", path: "consoles/:consoleId/games/:source/appearance", page: GamesAppearance },
    { entry: "consoles", path: "consoles/:consoleId/games/:source/image", page: GamesImage },
    { entry: "consoles", path: "consoles/:consoleId/games/:source/image-search", page: GamesImageSearch },
    { entry: "consoles", path: "consoles/:consoleId/games/:source/infos", page: GamesInfos },
    { entry: "consoles", path: "consoles/:consoleId/games/:source/status", page: GamesStatus },
    { entry: "consoles", path: "consoles/:consoleId/games/:source/match", page: GamesMatch },
    { entry: "consoles", path: "consoles/:consoleId/games/:source/candidates", page: GamesCandidates },
    { entry: "consoles", path: "consoles/:consoleId/games/:source/forget", page: GamesForget },
    { entry: "consoles", path: "consoles/:consoleId/games/:source/cheats", page: GamesCheats },
    { entry: "consoles", path: "consoles/:consoleId/games/:source/cheat-add", page: GamesCheatAdd },
    { entry: "consoles", path: "consoles/:consoleId/games/:source/cheat", page: GamesCheat },
    { entry: "cache", path: "cache", page: Cache, title: "settings.items.cache.label" },
    { entry: "cache", path: "cache/:consoleId/:name", page: CacheEntry },
    { entry: "serverConfig", path: "server-config", page: ServerConfig, capability: "serverConfig", title: "settings.items.serverConfig.label" },
    { entry: "serverConfig", path: "server-config/identity", page: ServerIdentity, capability: "serverConfig", title: "settings.serverConfig.identity" },
    { entry: "serverConfig", path: "server-config/players", page: ServerPlayers, capability: "serverConfig", title: "settings.serverConfig.players" },
    { entry: "serverConfig", path: "server-config/limits", page: ServerLimits, capability: "serverConfig", title: "settings.serverConfig.consoleLimits" },
    { entry: "logs", path: "logs", page: Logs, title: "settings.items.logs.label" },
    { entry: "logs", path: "logs/settings", page: LogsSettings, capability: "logSettings", title: "logs.settingsTitle" },
    { entry: "logs", path: "logs/view/*", page: Log },
    { entry: "members", path: "members", page: Members, title: "settings.items.members.label" },
    { entry: "members", path: "members/new", page: NewMember, title: "members.create" },
    { entry: "members", path: "members/:memberId", page: Member },
    { entry: "members", path: "members/:memberId/consoles", page: MemberConsoles },
    { entry: "members", path: "members/:memberId/saves", page: MemberSaves },
    { entry: "resources", path: "resources", page: Resources, title: "settings.items.resources.label" },
    { entry: "resources", path: "resources/disks", page: ResourceDisks, title: "resources.internalTitle" },
    { entry: "resources", path: "resources/disks/:name", page: ResourceDisk },
    { entry: "resources", path: "resources/external", page: ResourceExternals, title: "resources.external.title" },
    { entry: "resources", path: "resources/external/:id", page: ResourceExternal },
    { entry: "resources", path: "resources/external/:id/games", page: ResourceExternalGames },
    { entry: "resources", path: "resources/external/:id/edit", page: ResourceExternalEdit },
    { entry: "resources", path: "resources/add", page: ResourceAdd, title: "resources.external.add" },
    { entry: "resources", path: "resources/add/:kind", page: ResourceAddKind },
    { entry: "federation", path: "federation", page: Federation, title: "settings.items.federation.label" },
    { entry: "federation", path: "federation/access", page: FederationAccesses, capability: "issuesCatalogTokens", title: "fed.accessesTitle" },
    { entry: "federation", path: "federation/pending", page: FederationPending, capability: "issuesCatalogTokens", title: "fed.pendingTitle" },
    { entry: "federation", path: "federation/new-token", page: FederationNewToken, capability: "issuesCatalogTokens", title: "fed.newAccess" },
    { entry: "federation", path: "federation/new-token/qr", page: FederationNewTokenQr, capability: "issuesCatalogTokens", title: "fed.newAccessQr" },
    { entry: "federation", path: "federation/new-token/token", page: FederationNewTokenToken, capability: "issuesCatalogTokens", title: "fed.newAccessToken" },
    { entry: "federation", path: "federation/add", page: FederationAdd, title: "fed.join" },
    { entry: "federation", path: "federation/add/qr", page: FederationAddQr, title: "fed.joinQr" },
    { entry: "federation", path: "federation/add/token", page: FederationAddToken, title: "fed.joinToken" },
    { entry: "federation", path: "federation/servers", page: FederationServers, title: "fed.joinedTitle" },
    { entry: "federation", path: "federation/servers/:serverId", page: FederationServer },
    { entry: "federation", path: "federation/servers/:serverId/relayed", page: FederationRelayed },
    { entry: "federation", path: "federation/servers/:serverId/name", page: FederationServerName },
    { entry: "federation", path: "federation/invitations/:invitationId", page: FederationInvitation, capability: "issuesCatalogTokens" },
    { entry: "federation", path: "federation/tokens/:tokenId", page: FederationToken, capability: "issuesCatalogTokens" },
    { entry: "federation", path: "federation/tokens/:tokenId/consoles", page: FederationTokenConsoles, capability: "issuesCatalogTokens" },
    { entry: "federation", path: "federation/tokens/:tokenId/name", page: FederationTokenName, capability: "issuesCatalogTokens" },
    { entry: "metadata", path: "metadata", page: Metadata, title: "settings.items.metadata.label" },
    { entry: "metadata", path: "metadata/:service", page: MetadataService },
    { entry: "cast", path: "cast", page: Cast, title: "settings.items.cast.label" },
    { entry: "cast", path: "cast/application", page: CastApplication, title: "settings.cast.applicationId" },
    { entry: "vpn", path: "vpn", page: Vpn, title: "settings.items.vpn.label" },
    { entry: "vpn", path: "vpn/endpoint", page: VpnEndpoint, title: "vpn.endpoint" },
    { entry: "vpn", path: "vpn/new", page: VpnNewDevice, title: "vpn.newDevice" },
    { entry: "vpn", path: "vpn/devices/:deviceId", page: VpnDevice },
    { entry: "vpnClient", path: "vpn-client", page: VpnClient, capability: "vpnClient", title: "settings.items.vpnClient.label" },
    { entry: "rescan", path: "rescan", page: RescanPage, title: "settings.items.rescan.label" },
    { entry: "gameflex", path: "gameflex", page: ProjectPage, title: "settings.items.gameflex.label" },
    { entry: "licence", path: "licence", page: LicencePage, title: "settings.items.licence.label" },
    { entry: "credits", path: "credits", page: Credits, title: "settings.items.credits.label" },
    { entry: "download", path: "download", page: DownloadPage, title: "settings.items.download.label" },
    { entry: "logout", path: "logout", page: Logout, title: "settings.items.logout.label" },
    { entry: "templates", path: "templates/*", page: TemplatesRoutes },
];

// L'adresse d'une entrée : sa première route.
export const settingsPath = (entry) => `/settings/${SETTINGS_ROUTES.find((route) => route.entry === entry).path.replace("/*", "")}`;
