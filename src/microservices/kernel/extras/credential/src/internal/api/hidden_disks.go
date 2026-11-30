package api

// LES DISQUES INTERNES DONT UN COMPTE NE VEUT PAS VOIR LES JEUX (chantier 88 ; le porteur, 2026-11-28 : « je voulais
// avoir cette option pour cacher les jeux de Gamebox et afficher que les jeux de la fédération pour tester. Un peu comme
// ce qu'on a dans settings/application/Serveurs fédérés ») — le pendant de hidden_servers.go, fait pareil : Réglages ›
// Application, un interrupteur par disque ; éteint, ses jeux quittent les bibliothèques de ce compte et leurs nombres ;
// le Catalogue et les Réglages des consoles les montrent toujours. Le choix vit avec le compte (il suit le joueur d'un
// appareil à l'autre), et le téléphone le sert par le même code, embarqué.
//
// MONTRÉ PAR DÉFAUT : la table ne garde que les disques cachés, par leur nom — le kernel (ou le téléphone) les déclare,
// cette base ne les connaît pas : un disque retiré garde sa ligne, qui revaudra s'il revient sous le même nom.
//
//	GET    /api/v1/auth/me/hidden-disks          les disques cachés du compte connecté : [{name}]
//	PUT    /api/v1/auth/me/hidden-disks/{name}   en cacher un (déjà caché : 204 aussi)
//	DELETE /api/v1/auth/me/hidden-disks/{name}   le montrer (déjà montré : 204 aussi)

import (
	"net/http"
	"regexp"

	"gameflex/credential/internal/auth"
)

type hiddenDiskResponse struct {
	Name string `json:"name"`
}

// hiddenDiskName — un nom de disque comme le kernel les accepte (docker/intdisks.go, `diskName`).
var hiddenDiskName = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,254}$`)

// handleListHiddenDisks — GET /api/v1/auth/me/hidden-disks.
func (server *Server) handleListHiddenDisks(w http.ResponseWriter, r *http.Request, principal auth.Principal) {
	rows, err := server.db.Query(`SELECT disk FROM hidden_disks WHERE user_id = ? ORDER BY disk`, principal.ID)
	if err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	defer rows.Close()

	items := []hiddenDiskResponse{}
	for rows.Next() {
		var item hiddenDiskResponse
		if err := rows.Scan(&item.Name); err != nil {
			respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
			return
		}
		items = append(items, item)
	}
	respondItems(w, http.StatusOK, items, newPagination(len(items), 1, allItems))
}

// hiddenDisk — le nom du chemin, s'il est un nom de disque ; sinon 400, et false.
func hiddenDisk(w http.ResponseWriter, r *http.Request) (string, bool) {
	name := r.PathValue("name")
	if !hiddenDiskName.MatchString(name) {
		respondErrorCode(w, http.StatusBadRequest, "bad_request", "Invalid disk name.")
		return "", false
	}

	return name, true
}

// handleHideDisk — PUT /api/v1/auth/me/hidden-disks/{name}.
func (server *Server) handleHideDisk(w http.ResponseWriter, r *http.Request, principal auth.Principal) {
	name, ok := hiddenDisk(w, r)
	if !ok {
		return
	}
	if _, err := server.db.Exec(`INSERT INTO hidden_disks (user_id, disk, created_at) VALUES (?, ?, ?) ON CONFLICT (user_id, disk) DO NOTHING`,
		principal.ID, name, now()); err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// handleShowDisk — DELETE /api/v1/auth/me/hidden-disks/{name}. Un disque déjà montré n'est pas une erreur.
func (server *Server) handleShowDisk(w http.ResponseWriter, r *http.Request, principal auth.Principal) {
	name, ok := hiddenDisk(w, r)
	if !ok {
		return
	}
	if _, err := server.db.Exec(`DELETE FROM hidden_disks WHERE user_id = ? AND disk = ?`, principal.ID, name); err != nil {
		respondErrorCode(w, http.StatusInternalServerError, "server_failed", "Internal server error.")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
