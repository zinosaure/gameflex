// Package conformance — LA MÊME FÉDÉRATION CHEZ CHAQUE KERNEL (chantier 107) : ce qu'un autre GameFlex voit de la route
// de la fédération, éprouvé contre le kernel entier — son routeur, son service des comptes, sa bibliothèque —, là où la
// suite du module (federation_test.go) l'éprouve contre un faux hôte. Le kernel du serveur et celui du téléphone, de
// l'AppImage et de GameFlex OS l'appellent depuis leurs tests : ce qui diffère encore entre eux ne se voit pas d'un pair.
//
// Puis LES GESTES DU SERVEUR PRINCIPAL (kiosk_gestures.go), que chaque kernel monte sous sa propre garde : un compte d'ici,
// un administrateur, une session ouverte ici depuis un autre serveur. Leurs refus sont ceux du module, les mêmes des deux
// côtés ; la garde de chaque kernel garde ses codes à elle (`admin_only`, `forbidden`), seul son statut s'éprouve ici.
//
// Ce qui diffère pour de bon reste hors d'ici : un geste NYI d'un côté (l'administration par un jumeau, sur le
// téléphone) se dit dans les tests de ce kernel.
package conformance

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"gameflex/consoles"
	"gameflex/federation"
	"gameflex/storage/remote"
)

// Kernel — un kernel qui monte le module, tel que la suite l'éprouve.
type Kernel struct {
	// Handler — son routeur, la route de la fédération sous federation.Prefix.
	Handler http.Handler
	// Twin — le jeton d'un jumelage, ou d'un accès délivré, qui n'a que la portée du catalogue.
	Twin string
	// Account — le jeton de la connexion à un compte d'ici (GameFlex FE).
	Account string
	// Member — la session d'un compte d'ici qui n'administre rien ; Admin, celle d'un administrateur d'ici ; Federated,
	// une session ouverte ici par le jeton d'un compte, depuis un autre serveur. Aucun n'a de serveur dans sa liste FE.
	Member, Admin, Federated string
}

// catalog — les routes que garde le jeton, sur des valeurs quelconques : la garde répond avant le handler.
var catalog = []string{
	"/listing", "/listing/updated", "/listing/header", "/games/nes",
	"/roms/nes/local%2FMario.nes", "/roms/nes/local%2FMario.nes/manifest", "/roms/nes/local%2FMario.nes/files/Mario.nes",
	"/roms/nes/local%2FMario.nes/sums/Mario.nes", "POST /roms/nes/local%2FMario.nes/pack", "/bios/psx/scph1001.bin", "/cores/nes/fceumm?platform=android",
	"/bundles/ps3/rpcs3.tar.zst", "/params/ps2/pcsx2", "/params/ps2/pcsx2/presets/rapide", "/patches/ps3/BLES00001.zip",
	"/metadata/nes/u1", "/metadata/nes/u1/images/cover", "/metadata/nes/u1/archive", "/metadata/nes/search?q=zel",
	"/metadata/nes/providers/igdb/1022", "/metadata/nes/backgrounds", "/metadata/nes/backgrounds/1.jpg",
	"/cheats/nes/1234ABCD", "/remoteplay/devices", "/relay/7/listing", "POST /relay/7/roms/nes/local%2FMario.nes/pack",
}

// asked — la méthode et le chemin d'une route de ces listes : un GET, sauf quand elle dit la sienne.
func asked(route string) (method, path string) {
	if path, posted := strings.CutPrefix(route, "POST "); posted {
		return http.MethodPost, path
	}

	return http.MethodGet, route
}

// exchange — celles de l'échange (GameFlex EX) : le jeton d'un compte n'y ouvre rien.
var exchange = []string{
	"/roms/nes/local%2FMario.nes", "/roms/nes/local%2FMario.nes/manifest", "/roms/nes/local%2FMario.nes/files/Mario.nes",
	"/roms/nes/local%2FMario.nes/sums/Mario.nes", "POST /roms/nes/local%2FMario.nes/pack", "/bios/psx/scph1001.bin", "/cores/nes/fceumm?platform=android",
	"/bundles/ps3/rpcs3.tar.zst", "/params/ps2/pcsx2", "/params/ps2/pcsx2/presets/rapide", "/patches/ps3/BLES00001.zip",
	"/metadata/nes/u1/archive", "/metadata/nes/search?q=zel", "/metadata/nes/providers/igdb/1022",
	"/cheats/nes/1234ABCD", "/relay/7/listing", "POST /relay/7/roms/nes/local%2FMario.nes/pack",
}

// Run — la suite, contre ce kernel.
func Run(t *testing.T, kernel Kernel) {
	t.Helper()
	call := func(method, path, token, body string, announce bool) *httptest.ResponseRecorder {
		request := httptest.NewRequest(method, federation.Prefix+path, strings.NewReader(body))
		request.RemoteAddr = "198.51.100.7:40000"
		if token != "" {
			request.Header.Set("Authorization", "Bearer "+token)
		}
		if announce {
			remote.Announce(request.Header)
		}
		recorder := httptest.NewRecorder()
		kernel.Handler.ServeHTTP(recorder, request)

		return recorder
	}

	t.Run("chaque réponse dit la version, et s'ouvre à toute origine", func(t *testing.T) {
		for _, recorder := range []*httptest.ResponseRecorder{
			call(http.MethodGet, "/identity", "", "", false),
			call(http.MethodGet, "/listing/updated", kernel.Twin, "", false),
			call(http.MethodPost, "/redeem", "", `{"code":"482913"}`, false),
		} {
			if got := recorder.Header().Get(remote.ProtocolHeader); got != "1" {
				t.Errorf("%d : version annoncée %q", recorder.Code, got)
			}
			if recorder.Header().Get("Access-Control-Allow-Origin") != "*" ||
				!strings.Contains(recorder.Header().Get("Access-Control-Expose-Headers"), remote.ProtocolHeader) {
				t.Errorf("%d : CORS %v", recorder.Code, recorder.Header())
			}
		}
		// La question préalable d'une page (le client FE) laisse passer sa version : nommée, ou par `*`.
		preflight := call(http.MethodOptions, "/redeem", "", "", false)
		allowed := preflight.Header().Get("Access-Control-Allow-Headers")
		if preflight.Code != http.StatusNoContent ||
			!(strings.Contains(allowed, remote.ProtocolHeader) || slices.Contains(strings.Split(strings.ReplaceAll(allowed, " ", ""), ","), "*")) {
			t.Errorf("pré-vol = %d %v", preflight.Code, preflight.Header())
		}
	})

	t.Run("la garde refuse sans jeton, et un jeton inconnu", func(t *testing.T) {
		for _, route := range catalog {
			method, path := asked(route)
			for _, token := range []string{"", "pas-un-jeton"} {
				if recorder := call(method, path, token, "", false); recorder.Code != http.StatusUnauthorized ||
					refusal(recorder) != "token_refused" {
					t.Errorf("%s, jeton %q : %d %s", path, token, recorder.Code, recorder.Body.String())
				}
			}
		}
		if recorder := call(http.MethodGet, "/metadata/nes/providers/igdb/1022", kernel.Twin, "", false); recorder.Code != http.StatusForbidden ||
			refusal(recorder) != "token_refused" {
			t.Errorf("un fournisseur sans metadata-providers : %d %s", recorder.Code, recorder.Body.String())
		}
	})

	t.Run("le jeton d'un compte n'ouvre rien de l'échange", func(t *testing.T) {
		for _, route := range exchange {
			method, path := asked(route)
			if recorder := call(method, path, kernel.Account, "", false); recorder.Code != http.StatusForbidden ||
				refusal(recorder) != "exchange_only" {
				t.Errorf("%s : %d %s", path, recorder.Code, recorder.Body.String())
			}
		}
		// NOUS ADMINISTRER NE PASSE PLUS PAR LA FÉDÉRATION (le porteur, 2026-12-25) : ni un jumeau ni un compte n'y
		// ouvrent une session d'administration ; la page d'en face la demande au service des comptes.
		for _, token := range []string{kernel.Twin, kernel.Account} {
			if recorder := call(http.MethodPost, "/admin-session", token, "", false); recorder.Code != http.StatusNotFound &&
				recorder.Code != http.StatusMethodNotAllowed {
				t.Errorf("/admin-session : %d %s", recorder.Code, recorder.Body.String())
			}
		}
	})

	t.Run("l'identité dit qui, ce que le jeton ouvre, et la version", func(t *testing.T) {
		for _, token := range []string{kernel.Twin, kernel.Account} {
			var answer struct {
				Hostname string   `json:"hostname"`
				Identity string   `json:"identity"`
				Scopes   []string `json:"scopes"`
				Protocol int      `json:"protocol"`
			}
			recorder := call(http.MethodGet, "/identity", token, "", false)
			if !data(recorder, &answer) || answer.Hostname == "" || answer.Identity == "" ||
				!slices.Equal(answer.Scopes, []string{federation.ScopeCatalog}) || answer.Protocol != remote.Protocol {
				t.Errorf("identité : %d %s", recorder.Code, recorder.Body.String())
			}
		}
	})

	t.Run("la date du listing dit ce que le jeton ouvre", func(t *testing.T) {
		for _, token := range []string{kernel.Twin, kernel.Account} {
			var answer struct {
				Scopes           []string            `json:"scopes"`
				DisabledConsoles []string            `json:"disabledConsoles"`
				StreamSizes      map[string][]string `json:"streamSizes"`
				Relayed          []any               `json:"relayed"`
			}
			// Les tailles du flux de chaque console (chantier 108) : la NES, sans réglage, propose l'échelle de la 0.24.1,
			// la taille de la console en tête.
			recorder := call(http.MethodGet, "/listing/updated", token, "", false)
			if !data(recorder, &answer) || !slices.Equal(answer.Scopes, []string{federation.ScopeCatalog}) ||
				answer.DisabledConsoles == nil || answer.Relayed == nil ||
				!slices.Equal(answer.StreamSizes["nes"], consoles.DefaultStreamSizes("nes")) {
				t.Errorf("la date : %d %s", recorder.Code, recorder.Body.String())
			}
		}
	})

	t.Run("les gestes refusent ce qu'ils doivent", func(t *testing.T) {
		for _, check := range []struct {
			method, path, token, body string
			announce                  bool
			status                    int
			code                      string
		}{
			{http.MethodPost, "/session", "", "", false, http.StatusUnauthorized, "token_refused"},
			{http.MethodPost, "/session", "pas-un-jeton", "", false, http.StatusUnauthorized, "token_refused"},
			{http.MethodPost, "/session/revoke", "", "", false, http.StatusUnauthorized, "token_refused"},
			{http.MethodPost, "/session/revoke", "pas-un-jeton", "", false, http.StatusUnauthorized, "token_refused"},
			// Un GameFlex d'une autre version : rien n'est consommé.
			{http.MethodPost, "/redeem", "", `{"code":"482913","kind":"federation"}`, false, http.StatusUpgradeRequired, "protocolMismatch"},
			{http.MethodPost, "/redeem", "", `{}`, true, http.StatusBadRequest, "bad_request"},
			{http.MethodDelete, "/twin", "pas-un-jeton", "", false, http.StatusNotFound, "not_found"},
		} {
			recorder := call(check.method, check.path, check.token, check.body, check.announce)
			if recorder.Code != check.status || refusal(recorder) != check.code {
				t.Errorf("%s %s, jeton %q : %d %s", check.method, check.path, check.token, recorder.Code, recorder.Body.String())
			}
		}
	})

	t.Run("les gestes du serveur principal refusent ce qu'ils doivent", func(t *testing.T) {
		gesture := func(method, path, token, body string) *httptest.ResponseRecorder {
			request := httptest.NewRequest(method, path, strings.NewReader(body))
			request.RemoteAddr = "198.51.100.7:40000"
			if token != "" {
				request.Header.Set("Authorization", "Bearer "+token)
			}
			recorder := httptest.NewRecorder()
			kernel.Handler.ServeHTTP(recorder, request)

			return recorder
		}
		const (
			get, post, put, del = http.MethodGet, http.MethodPost, http.MethodPut, http.MethodDelete
			link                = "https://198.51.100.9"
		)
		// `code` vide : la garde du kernel, son statut seul.
		for _, check := range []struct {
			method, path, token, body string
			status                    int
			code                      string
		}{
			// Sans session.
			{get, "/api/v1/servers", "", "", http.StatusUnauthorized, ""},
			{post, "/api/v1/servers", "", "{}", http.StatusUnauthorized, ""},
			{get, "/api/v1/retrogaming/search?q=zelda", "", "", http.StatusUnauthorized, ""},
			{get, "/api/v1/exchange/servers", "", "", http.StatusUnauthorized, ""},
			// UNE SESSION OUVERTE DEPUIS UN AUTRE SERVEUR ne fait que jouer : elle ne confie pas ici ses jetons chez d'autres.
			{get, "/api/v1/servers", kernel.Federated, "", http.StatusForbidden, "federated_session_play_only"},
			{post, "/api/v1/servers", kernel.Federated, "{}", http.StatusForbidden, "federated_session_play_only"},
			{get, "/api/v1/servers/1/session", kernel.Federated, "", http.StatusForbidden, "federated_session_play_only"},
			{get, "/api/v1/retrogaming/search?q=zelda", kernel.Federated, "", http.StatusForbidden, "federated_session_play_only"},
			// Un compte qui n'administre rien : pas de jumelage.
			{get, "/api/v1/exchange/servers", kernel.Member, "", http.StatusForbidden, ""},
			{post, "/api/v1/exchange/servers", kernel.Member, "{}", http.StatusForbidden, ""},
			{del, "/api/v1/exchange/servers/1", kernel.Member, "", http.StatusForbidden, ""},
			// Sa liste FE : une entrée qui n'y est pas, un identifiant illisible.
			{get, "/api/v1/servers/999", kernel.Member, "", http.StatusNotFound, "not_found"},
			{get, "/api/v1/servers/abc", kernel.Member, "", http.StatusBadRequest, "bad_request"},
			{get, "/api/v1/servers/999/session", kernel.Member, "", http.StatusNotFound, "not_found"},
			{put, "/api/v1/servers/999/account", kernel.Member, `{"username":"lea","code":"482913"}`, http.StatusNotFound, "not_found"},
			{del, "/api/v1/servers/999/account", kernel.Member, "", http.StatusNotFound, "not_found"},
			{get, "/api/v1/retrogaming/search?q=zelda&server=999", kernel.Member, "", http.StatusNotFound, "not_found"},
			{get, "/api/v1/retrogaming/search?q=zelda&server=abc", kernel.Member, "", http.StatusBadRequest, "bad_request"},
			// Rajouter un compte fédéré : l'adresse, le nom du compte là-bas et son code — rien ne part chez personne.
			{post, "/api/v1/servers", kernel.Member, "{", http.StatusBadRequest, "bad_request"},
			{post, "/api/v1/servers", kernel.Member, `{"username":"lea","code":"482913"}`, http.StatusBadRequest, "bad_request"},
			{post, "/api/v1/servers", kernel.Member, `{"link":"` + link + `"}`, http.StatusBadRequest, "bad_request"},
			{post, "/api/v1/servers", kernel.Member, `{"link":"` + link + `","username":"lea","code":"12"}`, http.StatusBadRequest, "notPairingCode"},
			// Les jumelages, à l'administrateur.
			{get, "/api/v1/exchange/servers/999", kernel.Admin, "", http.StatusNotFound, "not_found"},
			{del, "/api/v1/exchange/servers/999", kernel.Admin, "", http.StatusNotFound, "not_found"},
			{post, "/api/v1/exchange/servers", kernel.Admin, "{", http.StatusBadRequest, "bad_request"},
			{post, "/api/v1/exchange/servers", kernel.Admin, `{"link":"` + link + `","code":"12","self":"https://203.0.113.5"}`,
				http.StatusBadRequest, "notPairingCode"},
			// Le relais d'un serveur du réseau local : son ticket est la clé, un ticket forgé n'ouvre rien.
			{get, "/api/v1/servers/1/via/forge/api/v1/servers", "", "", http.StatusUnauthorized, "via_refused"},
		} {
			recorder := gesture(check.method, check.path, check.token, check.body)
			if recorder.Code != check.status || (check.code != "" && refusal(recorder) != check.code) {
				t.Errorf("%s %s : %d %s, attendu %d %s", check.method, check.path, recorder.Code, recorder.Body.String(), check.status, check.code)
			}
		}

		// SA LISTE FE, VIDE, EST UNE LISTE : la page dit « aucun serveur », jamais une erreur.
		var servers []any
		if recorder := gesture(get, "/api/v1/servers", kernel.Member, ""); !data(recorder, &servers) || servers == nil || len(servers) != 0 {
			t.Errorf("une liste FE vide : %d %s", recorder.Code, recorder.Body.String())
		}
	})

	t.Run("une route inconnue n'est servie par personne", func(t *testing.T) {
		if recorder := call(http.MethodGet, "/inconnue", kernel.Twin, "", false); recorder.Code != http.StatusNotFound {
			t.Errorf("/inconnue : %d", recorder.Code)
		}
	})
}

// refusal — le code d'un refus, dans l'enveloppe de tous les kernels ; vide si ce n'en est pas un.
func refusal(recorder *httptest.ResponseRecorder) string {
	var answer struct {
		Success   bool   `json:"success"`
		ErrorCode string `json:"errorCode"`
	}
	if json.Unmarshal(recorder.Body.Bytes(), &answer) != nil || answer.Success {
		return ""
	}

	return answer.ErrorCode
}

// data — la donnée d'une réponse, dans l'enveloppe de tous les kernels ; faux si ce n'en est pas une.
func data(recorder *httptest.ResponseRecorder, into any) bool {
	var answer struct {
		Success bool            `json:"success"`
		Data    json.RawMessage `json:"data"`
	}
	if recorder.Code != http.StatusOK || json.Unmarshal(recorder.Body.Bytes(), &answer) != nil || !answer.Success {
		return false
	}

	return json.Unmarshal(answer.Data, into) == nil
}
