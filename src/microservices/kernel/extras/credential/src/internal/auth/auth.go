// Package auth handles JWT issuing/validation and the bearer-token
// middleware. Tokens carry the claims the Python service issued ({sub,
// username, role_level, exp}).
//
// SIGNÉS EN Ed25519 DEPUIS LE 2026-10-28 (chantier 34, P10) : ce service est
// le seul à tenir la clé privée, tirée du secret de l'installation par
// gameflex/auth.KeyPair ; le kernel et les parties ne vérifient qu'avec la
// publique. En HS256, chaque conteneur de partie recevait le secret qui
// signe — de quoi se fabriquer un jeton root.
package auth

import (
	"database/sql"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	sharedauth "gameflex/auth"

	"github.com/golang-jwt/jwt/v5"
	"golang.org/x/crypto/bcrypt"
)

const (
	RoleRoot  = 0
	RoleAdmin = 1
	RoleUser  = 2
)

// TokenLifetime — la durée par défaut, celle du serveur.
//
// VARIABLE et non constante depuis le 2026-09-04 : l'hôte embarqué du
// téléphone la rallonge (voir embed.Options.TokenLifetime). Un serveur a des
// gens qui se reconnectent ; un téléphone sur un réseau local a des invités
// qui rouvrent une page trois jours plus tard et n'ont aucune envie de
// retaper quoi que ce soit — et le refuser ne protège personne de plus,
// puisque le jeton ne quitte pas le réseau où il a été émis.
//
// SEPT JOURS SUR UN SERVEUR (le porteur, 2026-10-21) : « le 24h peut pas être
// 7 jours, il n'y a rien de donnée sensible sur le serveur pour pouvoir mettre
// autant de sécurité ». Un jour obligeait à se reconnecter chaque jour à un
// serveur fédéré depuis le téléphone (#411).
var TokenLifetime = 7 * 24 * time.Hour

type Claims struct {
	Username  string `json:"username"`
	RoleLevel int    `json:"role_level"`
	// Fed — la session a été ouverte par le jeton du compte, depuis un autre
	// serveur (chantier 20) : la génération de ce jeton (ses 8 premiers
	// caractères). Le kernel coupe la session quand le jeton est désactivé,
	// expiré ou régénéré. Vide : une connexion ordinaire.
	Fed string `json:"fed,omitempty"`
	// Gen — LA GÉNÉRATION DES SESSIONS du compte quand le jeton a été signé
	// (chantier 55, `users.session_generation`). Réinitialiser le mot de passe,
	// le changer, « déconnecter les autres appareils » ou « tous les appareils »
	// la font avancer : un jeton d'une génération plus ancienne ne vaut plus,
	// ici (LoadToken) comme au kernel (auth.Admit). Absente, elle vaut 0 : les
	// jetons signés avant elle valent tant que le compte n'a rien coupé.
	Gen int `json:"gen,omitempty"`
	// Acc — L'ACCÈS DÉLIVRÉ par lequel le serveur ami a ouvert la session
	// (chantier 66, l'identifiant de son jeton de catalogue) : le kernel ne
	// lance que les consoles que cet accès laisse lancer. 0 : une connexion
	// ordinaire.
	Acc int64 `json:"acc,omitempty"`
	jwt.RegisteredClaims
}

// CreateToken — le jeton d'une session ordinaire, signé à la génération des
// sessions du compte (`generation`, la colonne de sa ligne).
func CreateToken(secret string, userID int64, username string, roleLevel, generation int) (string, error) {
	claims := Claims{
		Username:  username,
		RoleLevel: roleLevel,
		Gen:       generation,
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   fmt.Sprintf("%d", userID),
			ExpiresAt: jwt.NewNumericDate(time.Now().Add(TokenLifetime)),
		},
	}
	return sign(secret, claims)
}

// sign — la clé privée de l'installation, tirée de son secret.
func sign(secret string, claims Claims) (string, error) {
	private, _, err := sharedauth.KeyPair(secret)
	if err != nil {
		return "", err
	}

	return jwt.NewWithClaims(jwt.SigningMethodEdDSA, claims).SignedString(private)
}

// CreateFederatedToken — la session qu'un autre serveur ouvre ici avec le jeton
// d'un compte (chantier 20). Elle n'est JAMAIS administrateur, même si le compte
// l'est : le jeton se prête au serveur de son propriétaire, et tous les membres
// de ce serveur passent par lui. Ses consoles, elles, restent celles du compte.
// Elle ne dure pas plus que le jeton. `generation` est celle du jeton du compte
// (Fed) ; `sessions`, celle des sessions du compte (Gen) : réinitialisé, le
// compte coupe aussi ces sessions-là, et le serveur de l'ami en rouvre une avec
// le jeton, qui vaut encore.
func CreateFederatedToken(secret string, userID int64, username, generation string, sessions int, access int64, lifetime time.Duration) (string, error) {
	if lifetime > TokenLifetime {
		lifetime = TokenLifetime
	}
	claims := Claims{
		Username:  username,
		RoleLevel: RoleUser,
		Fed:       generation,
		Gen:       sessions,
		Acc:       access,
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   fmt.Sprintf("%d", userID),
			ExpiresAt: jwt.NewNumericDate(time.Now().Add(lifetime)),
		},
	}
	return sign(secret, claims)
}

// ParseToken validates the token and returns its claims. The user row is
// NOT fetched here — role authority is the database, so callers re-fetch
// the user on every request (same contract as the Python service).
func ParseToken(secret, token string) (*Claims, error) {
	_, public, err := sharedauth.KeyPair(secret)
	if err != nil {
		return nil, err
	}
	claims := &Claims{}
	_, err = jwt.ParseWithClaims(token, claims, func(t *jwt.Token) (any, error) {
		if t.Method != jwt.SigningMethodEdDSA {
			return nil, errors.New("unexpected signing method")
		}
		return public, nil
	}, jwt.WithExpirationRequired())
	if err != nil {
		return nil, err
	}
	return claims, nil
}

func HashPassword(password string) (string, error) {
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return "", err
	}
	return string(hash), nil
}

func VerifyPassword(password, hashed string) bool {
	return bcrypt.CompareHashAndPassword([]byte(hashed), []byte(password)) == nil
}

// BearerToken extracts the raw token from an Authorization header.
func BearerToken(r *http.Request) string {
	header := r.Header.Get("Authorization")
	if !strings.HasPrefix(header, "Bearer ") {
		return ""
	}
	return strings.TrimSpace(strings.TrimPrefix(header, "Bearer "))
}

// Principal is the authenticated user loaded from the database on every
// request — role_level comes from the row, never from the token's cached
// copy (a role change takes effect on the next request).
type Principal struct {
	ID          int64
	Username    string
	DisplayName string
	RoleLevel   int
	// Federated — la session a été ouverte par le jeton du compte, depuis un
	// autre serveur (chantier 20). Elle joue ; elle ne gère pas le compte.
	Federated bool
	// Generation — la génération des sessions du compte (chantier 55), celle que
	// porte le jeton présenté.
	Generation int
	// Access — l'accès délivré par lequel le serveur ami a ouvert la session (chantier 66) : d'où vient une
	// administration à distance, pour le journal (chantier 73).
	Access int64
}

func (p Principal) IsAdmin() bool { return p.RoleLevel <= RoleAdmin }
func (p Principal) IsRoot() bool  { return p.RoleLevel == RoleRoot }

// LoadUser resolves a bearer token to the database row. Returns
// ErrMissingToken, ErrInvalidToken or ErrUserGone so handlers can map each
// to the exact 401 detail message the frontend expects.
var (
	ErrMissingToken = errors.New("missing bearer token")
	ErrInvalidToken = errors.New("invalid token")
	ErrUserGone     = errors.New("user no longer exists")
	// ErrAccountSuspended, ErrAccountDeactivated — un administrateur a suspendu le compte (`#852`), ou son membre l'a
	// désactivé (`#853`) : aucune de ses sessions ne vaut, d'où qu'elle vienne.
	ErrAccountSuspended   = errors.New("account suspended")
	ErrAccountDeactivated = errors.New("account deactivated")
)

func LoadUser(db *sql.DB, secret string, r *http.Request) (Principal, error) {
	return LoadToken(db, secret, BearerToken(r))
}

// LoadToken — LoadUser, pour un jeton déjà en main : le téléphone juge ainsi
// ceux que son kernel reçoit (embed.RoleOf), avec les mêmes règles.
func LoadToken(db *sql.DB, secret string, token string) (Principal, error) {
	if token == "" {
		return Principal{}, ErrMissingToken
	}

	claims, err := ParseToken(secret, token)
	if err != nil {
		return Principal{}, ErrInvalidToken
	}

	var principal Principal
	principal.ID, err = parseInt64(claims.Subject)
	if err != nil {
		return Principal{}, ErrInvalidToken
	}

	var generation int
	var suspended, deactivated bool
	err = db.QueryRow(
		`SELECT id, username, display_name, role_level, session_generation, suspended_at IS NOT NULL, deactivated_at IS NOT NULL
		 FROM users WHERE id = ?`,
		principal.ID,
	).Scan(&principal.ID, &principal.Username, &principal.DisplayName, &principal.RoleLevel, &generation, &suspended, &deactivated)
	if errors.Is(err, sql.ErrNoRows) {
		return Principal{}, ErrUserGone
	}
	if err != nil {
		return Principal{}, fmt.Errorf("load user: %w", err)
	}
	// LES SESSIONS COUPÉES NE REVIENNENT PAS (chantier 55) : un jeton signé
	// avant que le compte ne coupe ses sessions — sa réinitialisation, un
	// nouveau mot de passe, « déconnecter les autres appareils » — ne vaut plus,
	// même s'il n'a pas expiré. La page qui le tenait reçoit un 401, et revient
	// à la connexion.
	if claims.Gen != generation {
		return Principal{}, ErrInvalidToken
	}
	// UN COMPTE SUSPENDU OU DÉSACTIVÉ N'A PLUS DE SESSION (`#852`, `#853`) : l'un et l'autre font déjà avancer sa
	// génération, mais un jeton signé ensuite (une connexion depuis un autre serveur, un appareil) ne doit pas passer.
	if suspended {
		return Principal{}, ErrAccountSuspended
	}
	if deactivated {
		return Principal{}, ErrAccountDeactivated
	}
	principal.Generation = generation
	// UNE SESSION OUVERTE PAR JETON SUIT SON JETON (chantier 20) : révoqué,
	// régénéré ou échu, il ne la porte plus — et elle n'est jamais
	// administrateur ici non plus. La page du serveur qui l'a ouverte apprend
	// ainsi (401) qu'il faut la redemander.
	// SAUF SI L'ACCÈS PAR LEQUEL ELLE EST VENUE L'A REÇU (chantier 73, coupé par défaut, accordé accès par accès) :
	// l'administration à distance rend alors à la session le rang du compte — lue à chaque requête, couper
	// l'interrupteur la ramène tout de suite au rang de joueur.
	// UNE SESSION SUIT SA CONNEXION (chantier 90) : celle dont le jeton commence par sa génération — révoquer ou
	// régénérer une connexion ne coupe que les siennes. Une connexion « jusqu'à déconnexion » (chantier 100) d'abord :
	// son échéance est vide.
	if claims.Fed != "" {
		var expiresAt sql.NullString
		err := db.QueryRow(`SELECT expires_at FROM account_tokens WHERE user_id = ? AND substr(token, 1, 8) = ?
			ORDER BY expires_at IS NULL DESC, expires_at DESC LIMIT 1`, principal.ID, claims.Fed).Scan(&expiresAt)
		if err != nil || len(claims.Fed) != 8 || !stillValid(expiresAt) {
			return Principal{}, ErrInvalidToken
		}
		if !RemoteAdministration(db, claims.Acc) {
			principal.RoleLevel = RoleUser
		}
		principal.Federated = true
		principal.Access = claims.Acc
	}
	return principal, nil
}

// RemoteAdministration — l'accès délivré `access` laisse-t-il administrer (chantier 73) ? Sans accès, révoqué ou en
// erreur : non.
func RemoteAdministration(db *sql.DB, access int64) bool {
	var allowed int

	return access != 0 && db.QueryRow(`SELECT remote_admin FROM federation_tokens WHERE id = ?`, access).Scan(&allowed) == nil && allowed == 1
}

// stillValid — l'échéance d'une connexion (UTC, RFC 3339) est-elle encore devant ? Vide : une connexion « jusqu'à
// déconnexion » (chantier 100), qui vaut tant qu'elle existe — révoquée, sa ligne n'est plus là.
func stillValid(expiresAt sql.NullString) bool {
	if !expiresAt.Valid {
		return true
	}
	until, err := time.Parse(time.RFC3339Nano, expiresAt.String)

	return err == nil && time.Now().Before(until)
}

func parseInt64(raw string) (int64, error) {
	var value int64
	_, err := fmt.Sscanf(raw, "%d", &value)
	return value, err
}
