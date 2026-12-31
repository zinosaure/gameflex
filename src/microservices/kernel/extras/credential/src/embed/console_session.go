package embed

// LA SESSION DE LA CONSOLE (`#975`, issue #164 ; le porteur, 2026-12-11 : « Le mieux c'est de faire une release qui permet la déconnexion, car
// c'est pas sain de laisser le compte admin », puis, sur ce qu'elle ouvre au démarrage : « La dernière session ») : GameFlex OS s'ouvre sur le compte
// qui s'y est connecté en dernier, un joueur comme un administrateur, et sur la connexion une fois qu'on s'en est déconnecté. Tant que ni l'un ni
// l'autre n'est arrivé, sur le propriétaire (ownerAccount).
//
// Gardée ici, et pas dans la page seule : l'accueil de la machine, qui est à une autre adresse, doit savoir si celui qui est devant la télé
// l'administre (ConsoleAdmin). `compte:génération` : un nouveau mot de passe, « Tous mes appareils », un compte suspendu la ferment aussi.

import (
	"database/sql"
	"errors"
	"fmt"
	"strings"

	"gameflex/credential/internal/auth"
)

const consoleSession = "console_session"

// ErrNoConsoleSession — personne n'est connecté sur cette console.
var ErrNoConsoleSession = errors.New("embed: nobody is signed in on this console")

// KeepConsoleSession — la session de ce jeton devient celle de la console. Ni celle de root, qui n'entre que pour créer un administrateur, ni une
// session ouverte depuis un autre serveur.
func (service *Service) KeepConsoleSession(token string) error {
	principal, err := auth.LoadToken(service.DB, service.secret, token)
	if err != nil {
		return fmt.Errorf("embed: %w", err)
	}
	if principal.IsRoot() || principal.Federated {
		return nil
	}

	return service.setConsoleSession(fmt.Sprintf("%d:%d", principal.ID, principal.Generation))
}

// EndConsoleSession — on s'en est déconnecté : elle ne s'ouvre plus sur personne.
func (service *Service) EndConsoleSession() error { return service.setConsoleSession("") }

func (service *Service) setConsoleSession(value string) error {
	_, err := service.DB.Exec(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, consoleSession, value)

	return err
}

// consoleAccount — le compte de la session de la console, et son rang ; ErrNoConsoleSession quand il n'y a personne, ou plus. UN COMPTE DÉSACTIVÉ OU
// SUSPENDU N'EN OUVRE PAS (`#978`) : la console le reprenait au démarrage, voyait son jeton refusé, revenait à la connexion, et tournait en rond.
func (service *Service) consoleAccount() (id int64, role int, err error) {
	var kept string
	err = service.DB.QueryRow(`SELECT value FROM settings WHERE key = ?`, consoleSession).Scan(&kept)
	if errors.Is(err, sql.ErrNoRows) {
		err = service.DB.QueryRow(`SELECT id || ':' || session_generation FROM users WHERE id = (SELECT id FROM (` + ownerAccount + `))`).Scan(&kept)
	}
	if err != nil {
		return 0, 0, err
	}
	account, generation, _ := strings.Cut(kept, ":")
	err = service.DB.QueryRow(`SELECT id, role_level FROM users WHERE id = ? AND session_generation = ? AND suspended_at IS NULL AND deactivated_at IS NULL`,
		account, generation).Scan(&id, &role)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, 0, ErrNoConsoleSession
	}

	return id, role, err
}

// ConsoleToken — un jeton neuf pour la session de la console, frappé PAR LE SERVICE et non par l'hôte : ce service lit la claim `sub` (l'identifiant
// de la ligne) et va chercher le compte en base. Un jeton signé à côté, qui ne porte que le nom, se fait rejeter par /api/v1/auth/me, et la page
// retombe sur la connexion (2026-09-01).
func (service *Service) ConsoleToken() (string, error) {
	id, _, err := service.consoleAccount()
	if err != nil {
		return "", err
	}

	return service.api.SessionToken(id)
}

// ConsoleAdmin — celui qui est devant la console l'administre-t-il ? Toujours, tant qu'aucun administrateur n'existe : c'est là qu'il se crée.
func (service *Service) ConsoleAdmin() (bool, error) {
	if _, admins, _, err := service.Accounts(); err != nil || admins == 0 {
		return err == nil, err
	}
	_, role, err := service.consoleAccount()
	if errors.Is(err, ErrNoConsoleSession) {
		return false, nil
	}

	return err == nil && role <= auth.RoleAdmin, err
}
