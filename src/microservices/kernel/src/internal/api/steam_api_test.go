package api

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"gameflex/kernel/internal/catalog"
	"gameflex/kernel/internal/docker"
	"gameflex/storage"
	"gameflex/storage/listing"
)

// LE COMPTE STEAM DU SERVEUR (chantier 98) : le nom public du compte le plus récent, jamais son nom de connexion ; rien
// sans fichier.
func TestTheSteamAccountIsItsPublicName(t *testing.T) {
	root := t.TempDir()
	path := steamLoginUsers(root)
	if got := steamAccount(path); got != "" {
		t.Fatalf("sans fichier : %q", got)
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	write := func(text string) {
		t.Helper()
		if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	write(`"users"
{
	"76561190000000001"
	{
		"AccountName"		"connexion_ancienne"
		"PersonaName"		"L'ancien \"compte\""
		"MostRecent"		"0"
	}
	"76561190000000002"
	{
		"AccountName"		"connexion_secrete"
		"PersonaName"		"Gixi"
		"RememberPassword"		"1"
		"MostRecent"		"1"
	}
}
`)
	if got := steamAccount(path); got != "Gixi" {
		t.Fatalf("le plus récent : %q, attendu Gixi", got)
	}
	write(`"users" { "1" { "AccountName" "a" "PersonaName" "Premier" } "2" { "PersonaName" "Second" } }`)
	if got := steamAccount(path); got != "Premier" {
		t.Fatalf("sans MostRecent : %q, attendu Premier", got)
	}
}

// SE DÉCONNECTER DE STEAM (`#831`) : le jeton vidé, la connexion automatique vidée, les comptes connus effacés — le
// reste des fichiers tel quel ; et rien à faire sans Steam.
func TestSigningOutOfSteamForgetsTheAccount(t *testing.T) {
	root := t.TempDir()
	if err := steamSignOut(root); err != nil {
		t.Fatalf("sans Steam : %v", err)
	}
	base := filepath.Join(docker.SteamHome(root), ".steam")
	files := map[string]string{
		filepath.Join(base, "registry.vdf"): `"Registry"
{
	"HKCU"
	{
		"Software"
		{
			"Valve"
			{
				"Steam"
				{
					"language"		"french"
					"AutoLoginUser"		"connexion_secrete"
					"Rate"		"30000"
				}
			}
		}
	}
}
`,
		filepath.Join(base, "debian-installation", "local.vdf"): `"MachineUserConfigStore"
{
	"Software"
	{
		"Valve"
		{
			"Steam"
			{
				"ConnectCache"
				{
					"acbc5e7b1"		"jeton{avec}des\"accolades"
				}
				"Autre"		"garde"
			}
		}
	}
}
`,
		steamLoginUsers(root): `"users" { "1" { "AccountName" "connexion_secrete" "PersonaName" "Gixi" } }`,
	}
	for path, text := range files {
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	if err := steamSignOut(root); err != nil {
		t.Fatal(err)
	}
	read := func(path string) string {
		t.Helper()
		raw, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}

		return string(raw)
	}
	registry := read(filepath.Join(base, "registry.vdf"))
	if strings.Contains(registry, "connexion_secrete") || !strings.Contains(registry, `"AutoLoginUser"		""`) ||
		!strings.Contains(registry, `"language"		"french"`) || !strings.Contains(registry, `"Rate"		"30000"`) {
		t.Fatalf("registry.vdf :\n%s", registry)
	}
	local := read(filepath.Join(base, "debian-installation", "local.vdf"))
	if strings.Contains(local, "jeton") || !strings.Contains(local, "\"ConnectCache\"\n\t\t\t\t{\n\t\t\t\t}") || !strings.Contains(local, `"Autre"		"garde"`) {
		t.Fatalf("local.vdf :\n%s", local)
	}
	if _, err := os.Stat(steamLoginUsers(root)); !os.IsNotExist(err) {
		t.Fatalf("loginusers.vdf toujours là : %v", err)
	}
	if got := steamAccount(steamLoginUsers(root)); got != "" {
		t.Fatalf("compte après la déconnexion : %q", got)
	}
}

// LES JEUX STEAM AU LISTING (chantier 98, S3) : sous la console steam de la section des jeux, à la référence de leur
// manifeste — celle que le kernel retrouve au lancement — et ceux du dossier de ce serveur seulement.
func TestSteamGamesAreInTheListing(t *testing.T) {
	home := t.TempDir()
	library := catalog.SteamLibrary(home)
	if err := os.MkdirAll(library, 0o755); err != nil {
		t.Fatal(err)
	}
	manifest := `"AppState" { "appid" "620" "name" "Portal 2" "StateFlags" "4" "SizeOnDisk" "42" }`
	if err := os.WriteFile(filepath.Join(library, "appmanifest_620.acf"), []byte(manifest), 0o644); err != nil {
		t.Fatal(err)
	}

	items := librarySection(libraryRoots{Roms: t.TempDir(), Steam: library}, listing.Roms)["steam"]
	if len(items) != 1 || items[0].Name != "Portal 2" || items[0].Size != 42 || items[0].ID != storage.RomID("steam", "appmanifest_620.acf") {
		t.Fatalf("steam = %+v", items)
	}
	if _, found := librarySection(libraryRoots{Roms: t.TempDir()}, listing.Roms)["steam"]; found {
		t.Fatal("un disque n'a pas de jeux Steam")
	}
}

// UN JEU STEAM NE SE TÉLÉCHARGE PAS (chantier 98, S3) : le refus est dit (403 not_downloadable) ; les autres consoles
// passent.
func TestASteamGameIsNeverDownloaded(t *testing.T) {
	recorder := httptest.NewRecorder()
	if !refuseStoreDownload(recorder, "steam") || recorder.Code != http.StatusForbidden || !strings.Contains(recorder.Body.String(), "not_downloadable") {
		t.Fatalf("steam : %d %s", recorder.Code, recorder.Body.String())
	}
	if refuseStoreDownload(httptest.NewRecorder(), "ps3") {
		t.Fatal("un jeu PS3 se télécharge")
	}
}
