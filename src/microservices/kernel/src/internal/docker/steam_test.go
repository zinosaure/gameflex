package docker

import (
	"os"
	"path/filepath"
	"slices"
	"testing"

	"gameflex/emuparams"
	"gameflex/kernel/internal/config"
	"github.com/docker/docker/api/types/container"
)

// UNE PARTIE STEAM (chantier 98) : son image, la manette Xbox 360 que l'image présente, le dossier de Steam à tout le
// serveur (installs/steam), et les droits mesurés au banc — AppArmor `steam` là où le système restreint les
// espaces de noms, aucun profil ailleurs, seccomp levé, aucune capacité.
func TestASteamSession(t *testing.T) {
	cfg := config.Config{SteamImage: "streamex-steam:latest", PCImage: "streamex-pc:latest"}
	if got := sessionImage(cfg, "steam", ""); got != "streamex-steam:latest" {
		t.Errorf("sessionImage(steam) = %q", got)
	}
	if got := SessionPad("steam", "", emuparams.Choices{}); got != "xbox360" {
		t.Errorf("SessionPad(steam) = %q, attendu xbox360", got)
	}
	if got := SteamHome("/gameflex"); got != "/gameflex/installs/steam" {
		t.Errorf("steamHome = %q", got)
	}
	// Le jeu d'une partie Steam : son manifeste, là où l'adaptateur de Steam cherche ses jeux (S3) ; les autres
	// consoles sous /opt/game.
	if got := containerGamePath(SpawnSpec{Console: "steam", GameRelPath: "appmanifest_620.acf"}); got != "/opt/steam/.steam/debian-installation/steamapps/appmanifest_620.acf" {
		t.Errorf("containerGamePath(steam) = %q", got)
	}
	if got := containerGamePath(SpawnSpec{Console: "pc", GameRelPath: "Jeu/setup.exe"}); got != "/opt/game/Jeu/setup.exe" {
		t.Errorf("containerGamePath(pc) = %q", got)
	}

	for restricted, profile := range map[bool]string{true: "apparmor=steam", false: "apparmor=unconfined"} {
		hostConfig := &container.HostConfig{}
		steamRights(hostConfig, restricted)
		if !slices.Equal(hostConfig.SecurityOpt, []string{profile, "seccomp=unconfined"}) {
			t.Errorf("restreint %v : SecurityOpt = %v", restricted, hostConfig.SecurityOpt)
		}
		if len(hostConfig.CapAdd) != 0 {
			t.Errorf("restreint %v : des capacités ajoutées (%v), que bwrap refuse", restricted, hostConfig.CapAdd)
		}
	}

	dir := t.TempDir()
	for value, want := range map[string]bool{"1\n": true, "0\n": false} {
		path := filepath.Join(dir, "restrict")
		if err := os.WriteFile(path, []byte(value), 0o644); err != nil {
			t.Fatal(err)
		}
		if got := apparmorRestrictsUserns(path); got != want {
			t.Errorf("apparmorRestrictsUserns(%q) = %v", value, got)
		}
	}
	if apparmorRestrictsUserns(filepath.Join(dir, "absent")) {
		t.Error("un système sans ce réglage ne restreint rien")
	}
}
