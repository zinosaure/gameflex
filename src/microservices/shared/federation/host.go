package federation

import (
	"context"
	"net/http"
	"time"

	"gameflex/storage/gamecopy"
	"gameflex/storage/listing"
	"gameflex/storage/remote"
)

// Host — CE QU'UN KERNEL DONNE AU MODULE : ses accès, sa bibliothèque, ses fiches, ses parties et ses pairs. Le serveur
// parle à son service des comptes par HTTP ; le téléphone, l'AppImage et l'OS l'ont embarqué. C'est la seule chose
// qui diffère : la route, la garde et la forme de la réponse sont au module.
//
// LES MÉTHODES `Serve…` sont des handlers : le fichier, la fiche ou le flux est au kernel. La requête porte l'accès
// (AccessOf) et les valeurs de son chemin (`r.PathValue`) sous les noms que chacune nomme, ceux de la table
// (routes.go) ; chi les pose aussi, et un même handler sert la route authentifiée du kernel.
type Host interface {
	Accesses
	Library
	Metadata
	Live
}

// Accesses — le service des comptes de ce kernel : vérifier un jeton, ouvrir une session, échanger un code.
type Accesses interface {
	// Verify — ce qu'un jeton ouvre ici : celui d'un jumelage, ou de la connexion d'un compte. ErrRefused pour un jeton
	// inconnu ou révoqué ; toute autre erreur est une panne.
	Verify(ctx context.Context, token string) (Access, error)
	// OpenSession — une session au compte dont `token` est la connexion (GameFlex FE), pour jouer ici sous lui.
	// ErrRefused pour un jeton refusé ; un Refusal pour un compte suspendu ou désactivé.
	OpenSession(ctx context.Context, token string, caller Caller) (Session, error)
	// RevokeSession — la connexion `token` révoquée : l'appareil se déconnecte. ErrRefused si elle n'existe pas.
	RevokeSession(ctx context.Context, token string) error
	// Redeem — un code d'appairage échangé contre le jeton d'une connexion ou d'un jumelage. Les refus du service des
	// comptes en Refusal : inconnu, servi ou échu, d'une autre sorte, hors du mode découverte, trop d'échecs.
	Redeem(ctx context.Context, redemption Redemption) (remote.Redeemed, error)
	// Untwin — l'autre a retiré notre jumelage, et le dit avec le jeton que nous lui avions délivré : les deux moitiés
	// partent ici aussi. ErrRefused si aucun jumelage n'a ce jeton.
	Untwin(ctx context.Context, token string) error
}

// Library — CE QUE CE SERVEUR PRÊTE : son listing, et les fichiers qu'il annonce.
type Library interface {
	// Hostname — le nom sous lequel ce serveur s'annonce : un nom choisi, à défaut son adresse ; jamais celui de la
	// machine (dans un conteneur, l'identifiant de l'image).
	Hostname() string
	// Listing — le listing de ce serveur : la bibliothèque, les disques internes et ce que les seules ressources
	// externes portent, ne font qu'un ; sa date de mémoire. Le module y pose ce que le jeton ouvre.
	Listing(ctx context.Context) (listing.Listing, error)
	// UpdatedAt — la date du listing, de mémoire (un disque endormi ne retient pas la réponse) ; faux avant qu'il soit
	// construit.
	UpdatedAt(ctx context.Context) (time.Time, bool)
	// DisabledConsoles — les consoles coupées pour tout le serveur (chantier 66) : l'autre grise leur bouton Jouer.
	DisabledConsoles() []string
	// StreamSizes — les tailles du flux que chaque console propose ici (chantier 108, consoles.StreamSizesTable) :
	// l'engrenage d'un de ses jeux, chez l'autre, ne montre qu'elles.
	StreamSizes() map[string][]string
	// Relayed — parmi les serveurs `ids` que l'accès relaie, ceux qui le permettent encore (chantier 83).
	Relayed(ctx context.Context, ids []int64) []listing.RelayedServer
	// RomShelf — un jeu, tel qu'il se prête (rom_files.go) : consoleId, ref, et la source que l'autre a choisie (`?source=`).
	// os.ErrNotExist pour un jeu inconnu ; un Refusal pour un jeu qui ne se prête pas.
	RomShelf(r *http.Request) (gamecopy.Shelf, error)
	// ServeBios — un BIOS : consoleId, name.
	ServeBios(w http.ResponseWriter, r *http.Request)
	// ServeCore — le fichier d'un cœur : consoleId, name ; `?platform=android` pour la variante des téléphones.
	ServeCore(w http.ResponseWriter, r *http.Request)
	// ServeBundle — un fichier d'émulateur de bureau : consoleId, file.
	ServeBundle(w http.ResponseWriter, r *http.Request)
	// ServeParams — ce que les paramètres d'un émulateur prêtent : consoleId, emulator, preset (vide sans préréglage).
	ServeParams(w http.ResponseWriter, r *http.Request)
	// ServePatch — un correctif : consoleId, name.
	ServePatch(w http.ResponseWriter, r *http.Request)
}

// Metadata — LES FICHES DE SES JEUX, en lecture (chantier 57) : partager ses jeux, c'est partager leurs fiches.
type Metadata interface {
	// ServeGameMetadata — la fiche d'un jeu : consoleId, ref.
	ServeGameMetadata(w http.ResponseWriter, r *http.Request)
	// ServeGameImage — une image de sa fiche : consoleId, ref, kind.
	ServeGameImage(w http.ResponseWriter, r *http.Request)
	// ServeMetadataArchive — l'archive de sa fiche : consoleId, ref.
	ServeMetadataArchive(w http.ResponseWriter, r *http.Request)
	// ServeMetadataSearch — la recherche dans ses fiches : consoleId ; chez ses fournisseurs aussi si l'accès a
	// ScopeMetadataProviders.
	ServeMetadataSearch(w http.ResponseWriter, r *http.Request)
	// ServeProviderGame — le jeu d'un de ses fournisseurs : consoleId, service, externalId.
	ServeProviderGame(w http.ResponseWriter, r *http.Request)
	// ServeConsoleBackgrounds — les fonds d'une console : consoleId.
	ServeConsoleBackgrounds(w http.ResponseWriter, r *http.Request)
	// ServeConsoleBackground — un fond : consoleId, name.
	ServeConsoleBackground(w http.ResponseWriter, r *http.Request)
	// ServeCheats — les codes de triche d'un jeu : consoleId, gameId.
	ServeCheats(w http.ResponseWriter, r *http.Request)
}

// Live — CE QUI BOUGE : les consoles Remote Play, le relais.
type Live interface {
	// ServeDevices — ses consoles Remote Play appairées, la liste et rien d'autre : en JSON, ou en WebSocket poussé à
	// chaque changement (le jeton se revérifie à chaque battement, AccessOf(r).Token).
	ServeDevices(w http.ResponseWriter, r *http.Request)
	// ServeRelay — une route du catalogue d'un serveur qu'on relaie au porteur : id, rest (le chemin sous
	// `/api/v1/federation`).
	ServeRelay(w http.ResponseWriter, r *http.Request)
}

// Caller — QUI PRÉSENTE LE JETON d'une session (#781) : le nom qu'il se donne, le compte de chez lui, son nom affiché,
// ce qu'il est (un serveur, un client) et l'adresse vue. La liste des connexions faites avec ce jeton le montre.
type Caller struct {
	From       string
	Member     string
	MemberName string
	Kind       string
	Address    string
}

// Session — une session ouverte ici par le jeton d'un compte, ou d'administration par un jumeau. `ExpiresAt` est celle
// de la SESSION (sept jours au plus) ; la connexion n'a pas d'échéance (chantier 107). `PinRequired` : elle exige
// « Mon code PIN de fédération » avant chaque lancement.
type Session struct {
	Token       string    `json:"token"`
	Username    string    `json:"username"`
	DisplayName string    `json:"displayName"`
	Consoles    []string  `json:"consoles"`
	ExpiresAt   time.Time `json:"expiresAt"`
	PinRequired bool      `json:"pinRequired"`
}

// Redemption — UN CODE À ÉCHANGER, tel qu'il arrive : six chiffres et leur sorte (`kind`) ; le compte dont on tape le
// code (`Username`, chantier 107) ; le nom du serveur qui échange (`From`, que la fenêtre du code montre) ; sa clé
// WireGuard (`VPNKey`, chantier 101) ; et, pour un jumelage, la moitié qu'il apporte — son adresse et le jeton qu'il
// nous délivre (`Link`, `Token`).
type Redemption struct {
	Code     string
	Kind     string
	Username string
	From     string
	VPNKey   string
	Link     string
	Token    string
	// Caller — ce qu'est celui qui échange (`X-GameFlex-Kind`), Address — l'adresse vue : gardés avec l'accès.
	Caller  string
	Address string
}
