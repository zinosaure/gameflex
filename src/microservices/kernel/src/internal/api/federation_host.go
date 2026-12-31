package api

// CE QUE CE KERNEL DONNE AU MODULE DE LA FÉDÉRATION (`gameflex/federation`, chantier 107) : le module tient la route, la
// garde et la forme des réponses ; ce kernel, son service des comptes (par HTTP, `/internal/federation/…`), sa
// bibliothèque, ses fiches et ses parties. Les handlers `Serve…` sont ceux du kernel : la requête porte l'accès
// (federation.AccessOf) et les valeurs de son chemin (`r.PathValue`, que chi pose aussi).

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"time"

	"gameflex/consoles"
	"gameflex/federation"
	"gameflex/kernel/internal/auth"
	"gameflex/kernel/internal/config"
	"gameflex/resources"
	"gameflex/storage/gamecopy"
	"gameflex/storage/listing"
	"gameflex/storage/remote"
)

// federationHost — ce serveur, vu du module.
type federationHost struct {
	server *Server
}

func (host federationHost) Verify(_ context.Context, token string) (federation.Access, error) {
	return host.server.verifyFederationToken(token)
}

// OpenSession — UN MEMBRE D'UN AUTRE SERVEUR JOUE ICI, SOUS SON COMPTE D'ICI (chantier 20) : le service des comptes
// ouvre une session au compte dont le jeton est la connexion, et garde qui la demande (#781). La session se relit avec
// NOTRE secret avant de partir : une session que ce kernel refuserait ensuite ne doit pas sortir d'ici. Elle n'est jamais
// administrateur, et meurt avec la connexion : le service des comptes la signe avec sa génération, que la porte des
// comptes vérifie.
func (host federationHost) OpenSession(_ context.Context, token string, caller federation.Caller) (federation.Session, error) {
	server := host.server
	if server.config.CredentialURL == "" || server.config.InternalSecret == "" {
		return federation.Session{}, federation.ErrRefused
	}
	response, err := server.identityPost("/internal/federation/session", map[string]string{
		"token": token, "from": caller.From, "member": caller.Member, "member_name": caller.MemberName, "kind": caller.Kind,
		"address": caller.Address,
	})
	if err != nil {
		return federation.Session{}, err
	}
	defer response.Body.Close()
	switch response.StatusCode {
	case http.StatusOK:
	case http.StatusUnauthorized:
		return federation.Session{}, federation.ErrRefused
	case http.StatusForbidden:
		// Le compte est suspendu ou désactivé (`#852`, `#853`) : le code du service des comptes passe tel quel.
		code := exceptionCode(response.Body)
		if code != "account_suspended" && code != "account_deactivated" {
			code = "token_refused"
		}

		return federation.Session{}, &federation.Refusal{Status: http.StatusForbidden, Code: code,
			Message: "this account cannot open a session here"}
	default:
		return federation.Session{}, errors.New("identity service answered " + response.Status)
	}

	var decoded struct {
		Item struct {
			AccessToken string `json:"access_token"`
			PinRequired bool   `json:"pin_required"`
			User        struct {
				Username    string   `json:"username"`
				DisplayName string   `json:"display_name"`
				Consoles    []string `json:"consoles"`
			} `json:"user"`
		} `json:"item"`
	}
	if err := json.NewDecoder(response.Body).Decode(&decoded); err != nil {
		return federation.Session{}, err
	}
	claims, err := auth.ParseToken(server.config.JWTSecret, decoded.Item.AccessToken)
	if err != nil || claims.ExpiresAt == nil || claims.Fed == "" {
		return federation.Session{}, errors.New("the identity service returned an unusable session")
	}

	return federation.Session{Token: decoded.Item.AccessToken, Username: decoded.Item.User.Username,
		DisplayName: decoded.Item.User.DisplayName, Consoles: decoded.Item.User.Consoles,
		ExpiresAt: claims.ExpiresAt.Time.UTC(), PinRequired: decoded.Item.PinRequired}, nil
}

// RevokeSession — l'appareil qui se déconnecte révoque sa connexion (chantier 100, S4).
func (host federationHost) RevokeSession(_ context.Context, token string) error {
	server := host.server
	if server.config.CredentialURL == "" || server.config.InternalSecret == "" {
		return federation.ErrRefused
	}
	response, err := server.identityPost("/internal/federation/session/revoke", map[string]string{"token": token})
	if err != nil {
		return err
	}
	defer response.Body.Close()
	switch response.StatusCode {
	case http.StatusNoContent:
		return nil
	case http.StatusUnauthorized:
		return federation.ErrRefused
	default:
		return errors.New("identity service answered " + response.Status)
	}
}

func (host federationHost) Hostname() string {
	return host.server.federationHostname()
}

// Listing — LE LISTING DE CE SERVEUR : la bibliothèque, les disques internes (chantier 23) et ce que les seules
// ressources externes portent (`#808`) ne font qu'un, à sa date de mémoire.
func (host federationHost) Listing(ctx context.Context) (listing.Listing, error) {
	server := host.server
	server.ensureSelf()
	served, err := listing.Load(listingCacheDir, listing.SelfKey)
	if err != nil {
		return listing.Listing{}, err
	}
	server.withInternalDisks(ctx, &served)
	server.withResources(&served)
	server.withFreshness(&served)

	return served, nil
}

// UpdatedAt — la date du listing, de mémoire (listing_freshness.go) ; avant la fin du démarrage
// (startListingFreshness), l'en-tête se lit une fois et reste en mémoire.
func (host federationHost) UpdatedAt(context.Context) (time.Time, bool) {
	server := host.server
	if updatedAt, known := server.listingUpdatedAt(); known {
		return updatedAt, true
	}
	server.ensureSelf()
	server.rememberSelfListing()

	return server.listingUpdatedAt()
}

func (host federationHost) DisabledConsoles() []string {
	return host.server.disabledConsoles()
}

func (host federationHost) StreamSizes() map[string][]string {
	return consoles.StreamSizesTable(config.CurrentLive().StreamSizes)
}

func (host federationHost) Relayed(_ context.Context, ids []int64) []listing.RelayedServer {
	return host.server.relayedFor(ids)
}

func (host federationHost) Redeem(_ context.Context, redemption federation.Redemption) (remote.Redeemed, error) {
	return host.server.redeemHere(redemption)
}

func (host federationHost) Untwin(_ context.Context, token string) error {
	return host.server.untwinHere(token)
}

// RomShelf — le jeu : la bibliothèque et les disques internes d'abord, puis une ressource externe qui le porte (`#808`).
func (host federationHost) RomShelf(r *http.Request) (gamecopy.Shelf, error) {
	consoleID, ref := r.PathValue("consoleId"), r.PathValue("ref")
	if consoles.IsStore(consoleID) {
		return nil, &federation.Refusal{Status: http.StatusForbidden, Code: "not_downloadable", Message: consoles.NameOf(consoleID) + " games play on their server and are never downloaded"}
	}
	path, _, _, err := host.server.findRom(r.Context(), consoleID, ref)
	if err == nil {
		return gamecopy.Local(path)
	}
	if !errors.Is(err, os.ErrNotExist) {
		return nil, &federation.Refusal{Status: http.StatusBadRequest, Code: "bad_request", Message: "invalid rom reference: " + err.Error()}
	}
	_, catalog, err := host.server.externalResources()
	if err != nil {
		return nil, os.ErrNotExist
	}

	return catalog.Shelf(consoleID, ref, resources.PreferredSource(r), false)
}

func (host federationHost) ServeBios(w http.ResponseWriter, r *http.Request) {
	host.server.handleFederationBios(w, r)
}

func (host federationHost) ServeCore(w http.ResponseWriter, r *http.Request) {
	host.server.handleFederationCore(w, r)
}

func (host federationHost) ServeBundle(w http.ResponseWriter, r *http.Request) {
	host.server.handleFederationBundle(w, r)
}

func (host federationHost) ServeParams(w http.ResponseWriter, r *http.Request) {
	host.server.handleFederationParams(w, r)
}

func (host federationHost) ServePatch(w http.ResponseWriter, r *http.Request) {
	host.server.handleFederationPatch(w, r)
}

func (host federationHost) ServeGameMetadata(w http.ResponseWriter, r *http.Request) {
	host.server.handleFederationGameMetadata(w, r)
}

func (host federationHost) ServeGameImage(w http.ResponseWriter, r *http.Request) {
	host.server.handleFederationGameImage(w, r)
}

func (host federationHost) ServeMetadataArchive(w http.ResponseWriter, r *http.Request) {
	host.server.handleFederationGameMetadataArchive(w, r)
}

func (host federationHost) ServeMetadataSearch(w http.ResponseWriter, r *http.Request) {
	host.server.handleFederationMetadataSearch(w, r)
}

func (host federationHost) ServeProviderGame(w http.ResponseWriter, r *http.Request) {
	host.server.handleFederationProviderGame(w, r)
}

func (host federationHost) ServeConsoleBackgrounds(w http.ResponseWriter, r *http.Request) {
	host.server.handleFederationConsoleBackgrounds(w, r)
}

func (host federationHost) ServeConsoleBackground(w http.ResponseWriter, r *http.Request) {
	host.server.serveConsoleBackground(w, r)
}

func (host federationHost) ServeCheats(w http.ResponseWriter, r *http.Request) {
	host.server.handleFederationCheats(w, r)
}

func (host federationHost) ServeDevices(w http.ResponseWriter, r *http.Request) {
	host.server.handleFederationDevices(w, r)
}

func (host federationHost) ServeRelay(w http.ResponseWriter, r *http.Request) {
	host.server.handleFederationRelay(w, r)
}

// exceptionCode — le code d'un refus du service des comptes (`{"exception": {"code": …}}`) ; vide s'il ne se lit pas.
func exceptionCode(body io.Reader) string {
	var refusal struct {
		Exception struct {
			Code string `json:"code"`
		} `json:"exception"`
	}
	_ = json.NewDecoder(io.LimitReader(body, 4096)).Decode(&refusal)

	return refusal.Exception.Code
}
