package docker

import (
	"slices"
	"testing"

	"gameflex/emuparams"
	"gameflex/storage/installs"
	"github.com/docker/docker/api/types/container"
)

// Chaque jeu PC a son préfixe Wine et ses caches, nommés par son dossier sous roms/pc ; un exécutable ou une ISO posés
// seuls, par leur nom sans l'extension ; jamais un chemin qui remonterait. Seule une ISO de PC se monte.
func TestEachPCGameHasItsOwnFolders(t *testing.T) {
	for relPath, want := range map[string]string{
		"Godot TPS Demo":                "Godot TPS Demo",
		"Godot TPS Demo/Godot.exe":      "Godot TPS Demo",
		"Kingdom Hearts - HD 1.5 ReMIX": "Kingdom Hearts - HD 1.5 ReMIX",
		"Portable.exe":                  "Portable",
		"Un jeu libre.ISO":              "Un jeu libre",
		"Un jeu libre/Disque 1.iso":     "Un jeu libre",
		"/Un jeu/bin/Win64/Un jeu.exe":  "Un jeu",
		"":                              "jeu",
		"..":                            "jeu",
	} {
		if got := installs.PCGame(relPath); got != want {
			t.Errorf("installs.PCGame(%q) = %q, attendu %q", relPath, got, want)
		}
	}
	for relPath, want := range map[string]bool{"Un jeu libre.ISO": true, "Un jeu libre/Disque 1.iso": true, "Godot TPS Demo": false, "Portable.exe": false} {
		if got := pcGameIsISO(SpawnSpec{Console: "pc", GameRelPath: relPath}); got != want {
			t.Errorf("pcGameIsISO(%q) = %v, attendu %v", relPath, got, want)
		}
	}
	if pcGameIsISO(SpawnSpec{Console: "xbox", GameRelPath: "Halo/Halo.iso"}) {
		t.Error("une ISO de Xbox n'est pas un jeu PC à monter")
	}
	// Le préfixe (le jeu installé) est à tous les comptes ; le profil et les shaders, à chacun.
	prefix, profile, shaders := pcGameDirs("/saves", "/gameflex", SpawnSpec{Username: "claude", GameRelPath: "Godot TPS Demo"})
	if prefix != "/gameflex/installs/pc/Godot TPS Demo" || profile != "/saves/claude/streamex/pc/profiles/Godot TPS Demo" ||
		shaders != "/saves/claude/streamex/pc/shaders/Godot TPS Demo" {
		t.Errorf("pcGameDirs = %q, %q, %q", prefix, profile, shaders)
	}
}

// Toute partie PC a SYS_ADMIN, pour le bac à sable de Wine ; seule une ISO a de quoi monter (loop, AppArmor levé), et
// seule une partie à qui l'administrateur a ouvert internet a de quoi le faire (tun, AppArmor levé, #933).
func TestAPCSessionHasItsSandboxRights(t *testing.T) {
	folder := &container.HostConfig{}
	pcRights(SpawnSpec{Console: "pc", GameRelPath: "Godot TPS Demo"}, folder, false)
	if !slices.Equal(folder.CapAdd, []string{"SYS_ADMIN"}) || len(folder.Devices) != 0 || len(folder.SecurityOpt) != 0 {
		t.Errorf("un jeu en dossier : %+v %+v %+v", folder.CapAdd, folder.Devices, folder.SecurityOpt)
	}
	iso := &container.HostConfig{}
	pcRights(SpawnSpec{Console: "pc", GameRelPath: "Un jeu libre.iso"}, iso, false)
	if !slices.Equal(iso.CapAdd, []string{"SYS_ADMIN"}) || len(iso.Devices) != 1 || iso.Devices[0].PathOnHost != "/dev/loop-control" ||
		!slices.Equal(iso.DeviceCgroupRules, []string{"b 7:* rmw"}) || !slices.Equal(iso.SecurityOpt, []string{"apparmor=unconfined"}) {
		t.Errorf("une ISO : %+v", iso)
	}
	online := &container.HostConfig{}
	pcRights(SpawnSpec{Console: "pc", GameRelPath: "Godot TPS Demo"}, online, true)
	if len(online.Devices) != 1 || online.Devices[0].PathOnHost != "/dev/net/tun" || len(online.DeviceCgroupRules) != 0 ||
		!slices.Equal(online.SecurityOpt, []string{"apparmor=unconfined"}) {
		t.Errorf("internet : %+v %+v", online.Devices, online.SecurityOpt)
	}
	both := &container.HostConfig{}
	pcRights(SpawnSpec{Console: "pc", GameRelPath: "Un jeu libre.iso"}, both, true)
	if len(both.Devices) != 2 || !slices.Equal(both.SecurityOpt, []string{"apparmor=unconfined"}) {
		t.Errorf("une ISO avec internet : %+v %+v", both.Devices, both.SecurityOpt)
	}
	if pcInternet(emuparams.Settings{Entries: []emuparams.Entry{{Config: "Environment > GAMEFLEX_PC_INTERNET", Value: "false"}}}) ||
		!pcInternet(emuparams.Settings{Entries: []emuparams.Entry{{Config: "Environment > GAMEFLEX_PC_INTERNET", Value: "true"}}}) ||
		pcInternet(emuparams.Settings{}) {
		t.Error("pcInternet suit l'interrupteur, éteint sans lui")
	}
}

// La manette d'un jeu PC suit le choix du préréglage, qui ne change que la manette dessinée, la Xbox par défaut ; une
// autre console garde la sienne.
func TestAPCGameTakesTheChosenController(t *testing.T) {
	if pad := SessionPad("xbox360", "", emuparams.Choices{}); pad != "xbox360" {
		t.Errorf("Xbox 360 : %q", pad)
	}
	if pad := SessionPad("pc", "", emuparams.Choices{}); pad != "xbox360" {
		t.Errorf("PC sans choix : %q, attendu la Xbox (xbox360)", pad)
	}
	for chosen, want := range map[string]string{"playstation": "ps5", "switch": "switch2", "xbox": "xbox360", "gameflex": "xbox360"} {
		choices := emuparams.Choices{Values: map[string]any{"controller": chosen}}
		if pad := SessionPad("pc", "", choices); pad != want {
			t.Errorf("PC, %s choisie : %q, attendu %q", chosen, pad, want)
		}
	}
}
