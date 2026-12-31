package federation

import (
	"context"
	"errors"
	"net/http"
	"slices"
	"strings"
)

// Access — CE QU'UN JETON OUVRE ICI, tel que le service des comptes le rend (Host.Verify), posé sur la requête par la
// garde : les handlers du kernel le lisent par AccessOf, sans revérifier.
type Access struct {
	// Label — sous quel nom ce porteur est connu ici.
	Label string
	// Scopes — ses portées, une par entrée.
	Scopes []string
	// RelayAllowed, Relayed — le relais de la fédération par cet accès (chantier 83) : nous laisse-t-il le relayer à
	// ses appareils, et les serveurs que nous lui relayons.
	RelayAllowed bool
	Relayed      []int64
	// Account, Consoles — le jeton de la connexion à un compte d'ici (chantier 107, GameFlex FE) : son nom et les
	// consoles qu'il peut lancer. Vides pour un jumelage (GameFlex EX).
	Account  string
	Consoles []string
	// Token — le jeton présenté : un socket ouvert le revérifie à chaque battement (une révocation le ferme).
	Token string
}

// Grants — le jeton ouvre-t-il cette portée ? Pour une route qui en sert plus à qui l'a (la recherche des fiches et
// `metadata-providers`), là où la garde ferme une route entière.
func (access Access) Grants(scope string) bool {
	return slices.Contains(access.Scopes, scope)
}

// Exchange — un jumelage (GameFlex EX), et non la connexion d'un compte : lui seul copie, cherche chez nos fournisseurs
// et se fait relayer.
func (access Access) Exchange() bool {
	return access.Account == ""
}

// ErrRefused — le jeton est inconnu, révoqué ou échu. SEUL UN REFUS EN EST UN (chantier 20) : toute autre erreur d'un
// Host est une panne, et se dit comme telle (503) — l'autre serveur lisait sinon un refus à la moindre panne d'ici, et
// effaçait sa copie de notre catalogue (remote.Copies.failed).
var ErrRefused = errors.New("invalid federation token")

// SplitScopes — les portées telles que le service des comptes les écrit (« catalog, metadata-providers »), une par
// entrée : des segments entiers, sinon « catalogue » contiendrait « catalog ». Jamais nul.
func SplitScopes(granted string) []string {
	scopes := []string{}
	for _, one := range strings.Split(granted, ",") {
		if one = strings.TrimSpace(one); one != "" {
			scopes = append(scopes, one)
		}
	}

	return scopes
}

// accessKey — l'accès vérifié, posé sur la requête par la garde.
type accessKey struct{}

// AccessOf — l'accès d'une requête que la garde a laissé passer. Ses portées ne sont jamais nulles.
func AccessOf(r *http.Request) Access {
	access, _ := r.Context().Value(accessKey{}).(Access)
	if access.Scopes == nil {
		access.Scopes = []string{}
	}

	return access
}

// WithAccess — un contexte qui porte cet accès : pour éprouver le handler d'un kernel sans passer par la garde.
func WithAccess(ctx context.Context, access Access) context.Context {
	return context.WithValue(ctx, accessKey{}, access)
}

// bearer — le jeton présenté : l'en-tête Authorization, sinon `?token=` (le WebSocket d'une page, qui ne pose pas
// d'en-tête). Ce n'est PAS un JWT, et il ne passe jamais par la porte des comptes.
func bearer(r *http.Request) string {
	if header := r.Header.Get("Authorization"); header != "" {
		return strings.TrimSpace(strings.TrimPrefix(header, "Bearer "))
	}

	return strings.TrimSpace(r.URL.Query().Get("token"))
}

// guard — LA PORTE DE CHAQUE ROUTE DU CATALOGUE : le jeton, vérifié sans cache (une révocation mord tout de suite ; un
// aller-retour local contre un téléchargement de plusieurs mégaoctets), puis chacune des portées demandées.
func guard(host Host, next http.HandlerFunc, scopes ...string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		token := bearer(r)
		if token == "" {
			refuse(w, http.StatusUnauthorized, "token_refused", "missing federation token")

			return
		}
		access, err := host.Verify(r.Context(), token)
		if errors.Is(err, ErrRefused) {
			refuse(w, http.StatusUnauthorized, "token_refused", "invalid federation token")

			return
		}
		if err != nil {
			refuse(w, http.StatusServiceUnavailable, "identity_unavailable", "cannot verify the federation token: "+err.Error())

			return
		}
		if access.Scopes == nil {
			access.Scopes = []string{}
		}
		access.Token = token
		for _, scope := range scopes {
			if !access.Grants(scope) {
				refuse(w, http.StatusForbidden, "token_refused", "this token does not grant "+scope)

				return
			}
		}
		next(w, r.WithContext(WithAccess(r.Context(), access)))
	}
}

// exchangeOnly — UNE ROUTE DE L'ÉCHANGE (GameFlex EX) : fermée au jeton d'une connexion à un compte, qui ne lit que ce
// que ce compte voit. Copier un jeu, un BIOS, un émulateur, un correctif, des paramètres ou des codes de triche,
// chercher chez nos fournisseurs, relayer, nous administrer : au jumelage seulement.
func exchangeOnly(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !AccessOf(r).Exchange() {
			refuse(w, http.StatusForbidden, "exchange_only", "this is for twinned servers only")

			return
		}
		next(w, r)
	}
}

// requireScope — une portée de plus, après la garde (le jeu d'un de nos fournisseurs).
func requireScope(scope string, next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !AccessOf(r).Grants(scope) {
			refuse(w, http.StatusForbidden, "token_refused", "this token does not grant "+scope)

			return
		}
		next(w, r)
	}
}
