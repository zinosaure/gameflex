package api

// « MON CODE PIN DE FÉDÉRATION » À LA PORTE DES LANCEMENTS (chantier 107 ; le porteur, 2026-12-23 : « Le code PIN FE,
// s'il est exigé, alors avant chaque lancement il faut le taper. Pas d'exception. »).
//
// Une session ouverte ici par la connexion d'un compte (une session fédérée, venue d'un kiosque) lance comme une autre,
// mais si sa connexion exige le code, chaque lancement l'apporte (`pin` dans le corps) et le fait juger par le service
// des comptes — jamais par le kiosque, devant lequel n'importe qui peut être. Un bon code n'ouvre aucune fenêtre pour le
// suivant. Jamais par console : l'exigence vaut pour toutes celles de la connexion, Remote Play compris ; qui veut des
// consoles sans code fait un autre compte (« un compte @retrogaming qui n'exige pas de code PIN FE et un autre compte
// @streamex qui exigent le code PIN FE »).
//
// La copie des comptes dit quelles connexions l'exigent (accounts.Store.PinRequired) : une connexion qui ne l'exige pas
// lance sans appel, même le service des comptes tombé ; une qui l'exige, ou que la copie ne connaît pas encore, ne lance
// qu'après son verdict.

import (
	"encoding/json"
	"io"
	"net/http"
	"strings"

	"gameflex/kernel/internal/auth"
)

// pinRefusal — le lancement de cette requête doit-il s'arrêter faute du bon code ? Répond lui-même alors : 403
// `pinRequired` (la page le demande et relance), 403 `pinRefused`, 429 `pinBlocked` (avec Retry-After), 401 pour une
// connexion révoquée entre-temps, 503 sans service des comptes.
func (server *Server) pinRefusal(w http.ResponseWriter, r *http.Request, pin string) bool {
	generation := auth.FederatedGeneration(r.Context())
	if generation == "" {
		return false
	}
	username := auth.Username(r.Context())
	if server.accounts != nil && !server.accounts.PinRequired(username, generation) {
		return false
	}
	if server.config.CredentialURL == "" || server.config.InternalSecret == "" {
		writeErrorCode(w, http.StatusServiceUnavailable, "identity_unavailable", "cannot check the federation PIN")

		return true
	}
	response, err := server.identityPost("/internal/federation/pin", map[string]string{
		"username": username, "generation": generation, "pin": strings.TrimSpace(pin),
	})
	if err != nil {
		writeErrorCode(w, http.StatusServiceUnavailable, "identity_unavailable", "cannot check the federation PIN: "+err.Error())

		return true
	}
	defer response.Body.Close()
	if response.StatusCode == http.StatusNoContent {
		return false
	}
	var refusal struct {
		Exception struct {
			Code string `json:"code"`
		} `json:"exception"`
	}
	_ = json.NewDecoder(io.LimitReader(response.Body, 4096)).Decode(&refusal)
	code := refusal.Exception.Code
	switch {
	case response.StatusCode == http.StatusTooManyRequests:
		w.Header().Set("Retry-After", response.Header.Get("Retry-After"))
		writeErrorCode(w, http.StatusTooManyRequests, "pinBlocked", "too many wrong PINs, try again later")
	case response.StatusCode == http.StatusForbidden && (code == "pinRequired" || code == "pinRefused"):
		writeErrorCode(w, http.StatusForbidden, code, "this connection asks for the federation PIN before a game")
	case response.StatusCode == http.StatusUnauthorized:
		writeErrorCode(w, http.StatusUnauthorized, "auth_required", "this connection is gone")
	default:
		writeErrorCode(w, http.StatusServiceUnavailable, "identity_unavailable", "cannot check the federation PIN: identity service answered "+response.Status)
	}

	return true
}

// withoutPin — le corps d'un lancement sans son code : il ne va pas plus loin que la porte (ni journal, ni runtime).
func withoutPin(raw []byte) []byte {
	var fields map[string]json.RawMessage
	if json.Unmarshal(raw, &fields) != nil {
		return raw
	}
	if _, present := fields["pin"]; !present {
		return raw
	}
	delete(fields, "pin")
	stripped, err := json.Marshal(fields)
	if err != nil {
		return raw
	}

	return stripped
}
