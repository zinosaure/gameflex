// Surface fédérée — chantier 6, revue aux chantiers 15, 20 et 107.
//
// LA ROUTE, LA GARDE ET LA FORME DES RÉPONSES SONT AU MODULE `gameflex/federation` (chantier 107) : le kernel du
// téléphone, de l'AppImage et de GameFlex OS monte le même. Ce fichier et federation_host.go sont ce que CE kernel lui
// donne (federation.Host) : son service des comptes, joint par HTTP (`/internal/federation/…`), et les fichiers de sa
// bibliothèque — servis par les MÊMES fonctions que le chemin authentifié (retro_files) : une seule façon de résoudre un
// jeu, donc pas de second résolveur qui divergerait, y compris sur le jeu-dossier zippé à la volée.
package api

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"gameflex/resources"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"gameflex/federation"
	"gameflex/kernel/internal/config"
	"gameflex/kernel/internal/retro_files"
	"gameflex/storage/listing"
)

// verifyFederationToken demande au service d'identité si ce jeton existe.
//
// Aucun cache, volontairement : une révocation doit mordre tout de suite.
// Le coût est un aller-retour local par requête, contre un téléchargement
// de plusieurs mégaoctets — il ne se mesure pas.
//
// SEUL UN 401 EST UN REFUS (chantier 20). Toute autre réponse du service
// d'identité est une panne, et se dit comme telle : l'autre serveur lisait
// sinon un refus de son jeton à la moindre panne d'ici, et effaçait sa copie
// de notre catalogue (remote.Copies.failed).
func (server *Server) verifyFederationToken(token string) (federation.Access, error) {
	if server.config.CredentialURL == "" || server.config.InternalSecret == "" {
		return federation.Access{}, errors.New("federation is not configured")
	}

	response, err := server.identityRelay("/internal/federation/verify", token)
	if err != nil {
		return federation.Access{}, err
	}
	defer response.Body.Close()

	switch response.StatusCode {
	case http.StatusOK:
	case http.StatusUnauthorized:
		return federation.Access{}, federation.ErrRefused
	default:
		return federation.Access{}, errors.New("identity service answered " + response.Status)
	}

	var decoded struct {
		Item struct {
			Label          string   `json:"label"`
			Scopes         string   `json:"scopes"`
			RelayAllowed   bool     `json:"relay_allowed"`
			RelayedServers []int64  `json:"relayed_servers"`
			Account        string   `json:"account"`
			Consoles       []string `json:"consoles"`
		} `json:"item"`
	}
	if err := json.NewDecoder(response.Body).Decode(&decoded); err != nil {
		return federation.Access{}, err
	}

	return federation.Access{Label: decoded.Item.Label, Scopes: federation.SplitScopes(decoded.Item.Scopes),
		RelayAllowed: decoded.Item.RelayAllowed, Relayed: decoded.Item.RelayedServers,
		Account: decoded.Item.Account, Consoles: decoded.Item.Consoles}, nil
}

// identityRelay — porter un jeton à une route interne du service d'identité.
func (server *Server) identityRelay(path, token string) (*http.Response, error) {
	return server.identityPost(path, map[string]string{"token": token})
}

// identityPost — un corps JSON à une route interne du service d'identité.
func (server *Server) identityPost(path string, body any) (*http.Response, error) {
	payload, _ := json.Marshal(body)
	request, err := http.NewRequest(http.MethodPost, server.config.CredentialURL+path, bytes.NewReader(payload))
	if err != nil {
		return nil, err
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("X-Internal-Secret", server.config.InternalSecret)

	return (&http.Client{Timeout: 5 * time.Second}).Do(request)
}

// handleFederationCore — GET /api/v1/federation/cores/{consoleId}/{name}.
//
// LE PENDANT MANQUANT DE /storage/cores, qui ne faisait que LISTER. Sans cette
// route, un pair pouvait dire « j'ai fceumm » sans qu'on puisse jamais le
// rapatrier — la liste sans le fichier (#154).
//
// Le nom est vérifié CONTRE LE REGISTRE, comme partout ailleurs : c'est lui qui
// devient un chemin sur le disque, et un nom arbitraire ne doit jamais pouvoir
// en sortir.
func (server *Server) handleFederationCore(w http.ResponseWriter, r *http.Request) {
	consoleID := r.PathValue("consoleId")
	name := r.PathValue("name")
	if !coreBelongsTo(consoleID, name) {
		writeErrorCode(w, http.StatusBadRequest, "emulator_unknown", fmt.Sprintf("le core « %s » n'est pas déclaré pour %s", name, consoleID))

		return
	}

	// LA VARIANTE DEMANDÉE (chantier 13, phase 5) : `?platform=android` rend
	// le fichier que les téléphones chargent, rangé à côté de la version Linux.
	file := retro_files.CoreFileName(name)
	if r.URL.Query().Get("platform") == "android" {
		file = retro_files.AndroidCoreFileName(name)
	}
	// La bibliothèque, puis les disques internes (chantier 24) : pour un ami,
	// ils ne font qu'un.
	for _, roots := range server.libraryRootsInOrder(r.Context()) {
		path := filepath.Join(roots.Cores, consoleID, file)
		if _, err := os.Stat(path); err == nil {
			http.ServeFile(w, r, path)

			return
		}
	}
	// Les ressources externes (`#808`) : la variante demandée, comme le faisait gameflex-federation.
	android := r.URL.Query().Get("platform") == "android"
	if server.serveFromResources(w, r, listing.Cores, consoleID, name, func(copy resources.Copy) string {
		if android {
			return copy.Where.Android
		}
		if copy.Item.Variants["linux"] == 0 && copy.Where.Path == "" {
			return ""
		}

		return copy.Where.Path
	}) {
		return
	}
	writeErrorCode(w, http.StatusNotFound, "not_found", "core not found")
}

// handleFederationBundle — GET /api/v1/federation/bundles/{consoleId}/{file}.
//
// UN FICHIER D'ÉMULATEUR DE BUREAU, que le listing annonce : un paquet du
// téléphone pour un téléphone ami (chantier 28, #447), l'archive de l'éditeur ou
// notre construction pour un serveur ami (chantier 29) —
// `cores/<console>/<fichier>`. Le nom passe par sa règle
// (`retro_files.IsEmulatorFile`, qui exige une console à émulateur de bureau) :
// rien d'autre ne se lit par cette route.
func (server *Server) handleFederationBundle(w http.ResponseWriter, r *http.Request) {
	consoleID := r.PathValue("consoleId")
	file := r.PathValue("file")
	if !retro_files.IsEmulatorFile(consoleID, file) {
		writeErrorCode(w, http.StatusBadRequest, "not_found", "paquet inconnu")

		return
	}
	for _, roots := range server.libraryRootsInOrder(r.Context()) {
		path := filepath.Join(roots.Cores, consoleID, file)
		if info, err := os.Stat(path); err == nil && !info.IsDir() {
			http.ServeFile(w, r, path)

			return
		}
	}
	if server.serveFromResources(w, r, listing.Cores, consoleID, file, resources.LocatorPath) {
		return
	}
	writeErrorCode(w, http.StatusNotFound, "not_found", "bundle not found")
}

// handleFederationBios — GET /api/v1/federation/bios/{consoleId}/{name}.
//
// La bibliothèque, puis les disques internes (chantier 24).
func (server *Server) handleFederationBios(w http.ResponseWriter, r *http.Request) {
	var path string
	var isDir bool
	err := os.ErrNotExist
	for _, roots := range server.libraryRootsInOrder(r.Context()) {
		path, isDir, err = retro_files.ResolveBiosFile(roots.Bios, r.PathValue("consoleId"), r.PathValue("name"))
		if !errors.Is(err, os.ErrNotExist) {
			break
		}
	}
	if errors.Is(err, os.ErrNotExist) {
		// Les ressources externes, derrière la bibliothèque et les disques (`#808`).
		if server.serveFromResources(w, r, listing.Bios, r.PathValue("consoleId"), r.PathValue("name"), resources.LocatorPath) {
			return
		}
		writeErrorCode(w, http.StatusNotFound, "not_found", "bios not found")
		return
	}
	if err != nil {
		writeErrorCode(w, http.StatusBadRequest, "bad_request", "invalid bios reference: "+err.Error())
		return
	}

	// Un BIOS peut être un DOSSIER (un dump plus ses fichiers compagnons —
	// .bin + .NVM + .MEC). Le client a besoin des trois, donc il part zippé,
	// exactement comme un jeu multi-fichiers.
	if isDir {
		sendStored(w, r, path)
		return
	}
	http.ServeFile(w, r, path)
}

// federationHostname — le nom SOUS LEQUEL ce serveur s'annonce aux autres.
//
// Surtout pas os.Hostname() : dans un conteneur il rend l'identifiant de
// l'image ("bd056dc1fa11"), qui ne veut rien dire pour la personne qui lira
// « Super Mario Bros — bd056dc1fa11 » sous un jeu. On préfère un nom choisi
// (Réglages › Configuration du serveur, config.CurrentLive), et à défaut l'adresse par laquelle on est déjà
// joignable, qui est au moins reconnaissable.
func (server *Server) federationHostname() string {
	if name := config.CurrentLive().ServerName; name != "" {
		return name
	}
	if server.config.PublicHost != "" {
		return server.config.PublicHost
	}
	return "gameflex"
}

// disabledConsoles — les consoles coupées pour tout le serveur (chantier 66) : l'ami grise son bouton Jouer d'après
// elles (« console désactivée »). Jamais nul. Ce qu'un accès délivré laissait lancer est parti (chantier 107) : lancer
// suit les consoles du compte qui joue.
func (server *Server) disabledConsoles() []string {
	disabled := []string{}
	if server.accounts != nil {
		disabled = server.accounts.DisabledConsoles()
	}

	return disabled
}

// federationRouter — la surface fédérée de ce kernel : le module, sur ce que ce kernel lui donne. Montée sous
// `/api/v1/federation` (api.go).
func (server *Server) federationRouter() http.Handler {
	return server.atItsConsole(federation.Handler(federationHost{server: server}))
}
