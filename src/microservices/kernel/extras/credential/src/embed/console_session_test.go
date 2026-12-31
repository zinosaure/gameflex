package embed

import (
	"errors"
	"path/filepath"
	"testing"

	"gameflex/credential/internal/auth"
)

// consoleService — les comptes d'une console : root, « gino » qui l'administre, et « lea », une joueuse.
func consoleService(t *testing.T) *Service {
	t.Helper()
	service, err := New(Options{DBPath: filepath.Join(t.TempDir(), "identity.db"), JWTSecret: "secret-de-test", RootPassword: "mot-de-passe-du-porteur"})
	if err != nil {
		t.Fatalf("ouverture : %v", err)
	}
	t.Cleanup(func() { service.DB.Close() })
	administrator(t, service)
	if _, err := service.DB.Exec(`INSERT INTO users (username, hashed_password, display_name, role_level) VALUES ('lea', 'x', 'Léa', 2)`); err != nil {
		t.Fatal(err)
	}

	return service
}

func tokenOf(t *testing.T, service *Service, username string) string {
	t.Helper()
	var id int64
	if err := service.DB.QueryRow(`SELECT id FROM users WHERE username = ?`, username).Scan(&id); err != nil {
		t.Fatal(err)
	}
	token, err := service.api.SessionToken(id)
	if err != nil {
		t.Fatal(err)
	}

	return token
}

// opensOn — qui la console ouvre, et s'il l'administre ; "" : personne.
func opensOn(t *testing.T, service *Service) (string, bool) {
	t.Helper()
	admin, err := service.ConsoleAdmin()
	if err != nil {
		t.Fatal(err)
	}
	token, err := service.ConsoleToken()
	if errors.Is(err, ErrNoConsoleSession) {
		return "", admin
	}
	principal, err := auth.LoadToken(service.DB, service.secret, token)
	if err != nil {
		t.Fatalf("le jeton de la console ne vaut pas : %v", err)
	}

	return principal.Username, admin
}

// LA CONSOLE S'OUVRE SUR SA DERNIÈRE SESSION (`#975`, issue #164) : le propriétaire d'abord ; puis qui s'y connecte, un joueur sans l'administration ;
// personne quand on s'en déconnecte. Root et une session d'un autre serveur n'y restent pas.
func TestTheConsoleOpensOnItsLastSession(t *testing.T) {
	service := consoleService(t)
	keep := func(username string) {
		t.Helper()
		if err := service.KeepConsoleSession(tokenOf(t, service, username)); err != nil {
			t.Fatal(err)
		}
	}
	expect := func(when, username string, admin bool) {
		t.Helper()
		if got, administers := opensOn(t, service); got != username || administers != admin {
			t.Errorf("%s : elle s'ouvre sur « %s » (administre : %v), attendu « %s » (%v)", when, got, administers, username, admin)
		}
	}

	expect("jamais quittée", "gino", true)
	if err := service.EndConsoleSession(); err != nil {
		t.Fatal(err)
	}
	expect("déconnectée", "", false)
	keep("lea")
	expect("une joueuse connectée", "lea", false)
	keep("root")
	expect("root de passage", "lea", false)
	keep("gino")
	expect("l'administrateur revenu", "gino", true)
	if err := service.KeepConsoleSession("faux"); err == nil {
		t.Error("un jeton faux est devenu la session de la console")
	}
	expect("un jeton faux", "gino", true)
}

// CE QUI COUPE LES SESSIONS D'UN COMPTE COUPE AUSSI CELLE DE LA CONSOLE : un nouveau mot de passe, « Tous mes appareils », un compte désactivé ou
// suspendu (`#978` : la page tournait en rond, son jeton refusé, la connexion, le jeton repris).
func TestACutAccountLeavesTheConsole(t *testing.T) {
	for name, cut := range map[string]string{
		"sessions coupées": `UPDATE users SET session_generation = session_generation + 1 WHERE username = ?`,
		"désactivé":        `UPDATE users SET deactivated_at = CURRENT_TIMESTAMP WHERE username = ?`,
		"suspendu":         `UPDATE users SET suspended_at = CURRENT_TIMESTAMP WHERE username = ?`,
		"supprimé":         `DELETE FROM users WHERE username = ?`,
	} {
		service := consoleService(t)
		if err := service.KeepConsoleSession(tokenOf(t, service, "lea")); err != nil {
			t.Fatal(err)
		}
		if _, err := service.DB.Exec(cut, "lea"); err != nil {
			t.Fatal(err)
		}
		if got, admin := opensOn(t, service); got != "" || admin {
			t.Errorf("%s : elle s'ouvre encore sur « %s »", name, got)
		}
	}
	// Le propriétaire, jamais connecté à la main : de même.
	service := consoleService(t)
	if _, err := service.DB.Exec(`UPDATE users SET suspended_at = CURRENT_TIMESTAMP WHERE username = 'gino'`); err != nil {
		t.Fatal(err)
	}
	if got, _ := opensOn(t, service); got != "" {
		t.Errorf("un propriétaire suspendu ouvre la console : « %s »", got)
	}
}

// AU PREMIER LANCEMENT, ROOT, LE TEMPS DE CRÉER L'ADMINISTRATEUR ; et tout est ouvert, à qui s'en déconnecterait aussi.
func TestTheConsoleIsOpenUntilAnAdministratorExists(t *testing.T) {
	service, err := New(Options{DBPath: filepath.Join(t.TempDir(), "identity.db"), JWTSecret: "secret-de-test"})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { service.DB.Close() })
	if got, admin := opensOn(t, service); got != "root" || !admin {
		t.Errorf("premier lancement : « %s » (administre : %v)", got, admin)
	}
	if err := service.EndConsoleSession(); err != nil {
		t.Fatal(err)
	}
	if got, admin := opensOn(t, service); got != "" || !admin {
		t.Errorf("déconnecté sans administrateur : « %s » (administre : %v)", got, admin)
	}
}
