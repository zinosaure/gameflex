package api

import (
	"net/http"
	"strconv"
	"strings"
	"testing"
)

// LE NOM PRIS DE L'AUTRE SE CHANGE ENSUITE (chantier 106 ; le porteur, 2026-12-10 : « On récupère le nom directement mais
// on garde toujours la possibilité de le changer si on veut ») : un serveur rejoint, un accès délivré, une connexion. Un
// nom vide est refusé — sauf pour un serveur rejoint, qui reprend son adresse ; renommer une connexion ne touche pas à
// son échéance.
func TestTheNameTakenFromTheOtherServerCanBeChanged(t *testing.T) {
	server, db := tokenServer(t)

	// Un serveur rejoint.
	if _, err := db.Exec(`INSERT INTO federation_servers (link, token, hostname, identity, created_at) VALUES ('http://192.168.1.50:10200', 'x', 'gameflex', '', '2026-12-10')`); err != nil {
		t.Fatal(err)
	}
	var serverID int64
	_ = db.QueryRow(`SELECT id FROM federation_servers`).Scan(&serverID)
	id := strconv.FormatInt(serverID, 10)
	if got := adminCall(server, server.handleRenameFederationServer, http.MethodPatch, id, `{"hostname":"  Salon  "}`); got.Code != http.StatusOK ||
		!strings.Contains(got.Body.String(), `"hostname":"Salon"`) {
		t.Fatalf("renommer le serveur : %d %s", got.Code, got.Body.String())
	}
	if got := adminCall(server, server.handleRenameFederationServer, http.MethodPatch, id, `{"hostname":""}`); !strings.Contains(got.Body.String(), `"hostname":"http://192.168.1.50:10200"`) {
		t.Fatalf("un nom vide reprend l'adresse : %s", got.Body.String())
	}
	if got := adminCall(server, server.handleRenameFederationServer, http.MethodPatch, "999", `{"hostname":"x"}`); got.Code != http.StatusNotFound {
		t.Fatalf("un serveur inconnu : %d, attendu 404", got.Code)
	}

	// Un accès délivré (celui des tests, tokenServer).
	var accessID int64
	_ = db.QueryRow(`SELECT id FROM federation_tokens`).Scan(&accessID)
	access := strconv.FormatInt(accessID, 10)
	if got := adminCall(server, server.handleUpdateFederationToken, http.MethodPatch, access, `{"label":"Gamebox"}`); got.Code != http.StatusOK {
		t.Fatalf("renommer l'accès : %d %s", got.Code, got.Body.String())
	}
	var label string
	_ = db.QueryRow(`SELECT label FROM federation_tokens WHERE id = ?`, accessID).Scan(&label)
	if label != "Gamebox" {
		t.Fatalf("l'accès s'appelle %q, attendu Gamebox", label)
	}
	if got := adminCall(server, server.handleUpdateFederationToken, http.MethodPatch, access, `{"label":"  "}`); got.Code != http.StatusBadRequest {
		t.Fatalf("un accès sans nom : %d, attendu 400", got.Code)
	}

	// Une connexion : son nom change, son échéance reste.
	created := newConnection(t, server, 2, "192.168.1.50", "24h")
	var before, after string
	_ = db.QueryRow(`SELECT expires_at FROM account_tokens WHERE id = ?`, created.ID).Scan(&before)
	if got := connectionCall(server, server.handleExtendMyAccountToken, 2, created.ID, `{"label":"La télé du salon"}`); got.Code != http.StatusOK ||
		!strings.Contains(got.Body.String(), `"label":"La télé du salon"`) {
		t.Fatalf("renommer la connexion : %d %s", got.Code, got.Body.String())
	}
	_ = db.QueryRow(`SELECT expires_at FROM account_tokens WHERE id = ?`, created.ID).Scan(&after)
	if before != after {
		t.Fatalf("renommer a changé l'échéance : %s → %s", before, after)
	}
	if got := connectionCall(server, server.handleExtendMyAccountToken, 2, created.ID, `{"label":""}`); got.Code != http.StatusBadRequest {
		t.Fatalf("une connexion sans nom : %d, attendu 400", got.Code)
	}
	if got := connectionCall(server, server.handleExtendMyAccountToken, 3, created.ID, `{"label":"x"}`); got.Code == http.StatusOK {
		t.Fatalf("la connexion d'un autre se renomme : %d", got.Code)
	}
}
