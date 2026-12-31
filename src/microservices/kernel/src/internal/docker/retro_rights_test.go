package docker

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"gameflex/storage"
	"github.com/docker/docker/api/types/container"
)

// Une partie rétro n'écrit que chez son joueur : ni chez les autres comptes, ni dans ses backups, ni dans ses consoles récentes.
func TestARetroGameOnlyWritesItsPlayersSaves(t *testing.T) {
	folders := retroWritable("claude", "ps2", "")
	mounts := retroMounts("/srv/gameflex/saves", folders)
	want := map[string]string{
		"/srv/gameflex/saves/claude/states":        "/gameflex/saves/claude/states",
		"/srv/gameflex/saves/claude/sram":          "/gameflex/saves/claude/sram",
		"/srv/gameflex/saves/claude/cores":         "/gameflex/saves/claude/cores",
		"/srv/gameflex/saves/claude/cheats":        "/gameflex/saves/claude/cheats",
		"/srv/gameflex/saves/.bios-companions/ps2": "/gameflex/saves/.bios-companions/ps2",
	}
	if len(mounts) != len(want) {
		t.Fatalf("%d dossiers : %+v", len(mounts), mounts)
	}
	for _, mounted := range mounts {
		if want[mounted.Source] != mounted.Target || mounted.ReadOnly {
			t.Errorf("%+v", mounted)
		}
	}
	// Une console sans BIOS n'a rien à en retenir.
	if folders := retroWritable("claude", "nes", ""); slices.ContainsFunc(folders, func(folder string) bool { return strings.HasPrefix(folder, ".") }) {
		t.Errorf("la NES : %v", folders)
	}
}

// Le portier a de quoi enfermer la partie, et rien d'autre.
func TestARetroGameIsLockedIn(t *testing.T) {
	hostConfig := &container.HostConfig{}
	retroRights(hostConfig)
	if !slices.Equal(hostConfig.CapDrop, []string{"ALL"}) || slices.Contains(hostConfig.CapAdd, "NET_RAW") || slices.Contains(hostConfig.CapAdd, "DAC_OVERRIDE") {
		t.Errorf("capacités : −%v +%v", hostConfig.CapDrop, hostConfig.CapAdd)
	}
	if !slices.Contains(hostConfig.SecurityOpt, "no-new-privileges:true") || !slices.Contains(hostConfig.SecurityOpt, "seccomp="+confinedSeccomp) {
		t.Errorf("%d options de sécurité", len(hostConfig.SecurityOpt))
	}
}

// LES SAUVEGARDES D'AVANT étaient à root : elles changent de main au lancement, et la partie tourne sous leur propriétaire. Un lien n'est
// pas suivi : ce qu'il montre garde le sien.
func TestTheSavesGoToTheirOwner(t *testing.T) {
	if os.Getuid() != 0 {
		t.Skip("il faut être root pour changer un fichier de main, comme le kernel")
	}
	for owner, want := range map[int]string{0: "1000:1000", 1234: "1234:1234"} {
		root := t.TempDir()
		saves, elsewhere := filepath.Join(root, "saves"), filepath.Join(root, "secret")
		card := filepath.Join(saves, "claude", "cores", "pcsx2", "Mcd001.ps2")
		for _, file := range []string{card, elsewhere} {
			if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(file, []byte("x"), 0o644); err != nil {
				t.Fatal(err)
			}
		}
		if err := os.Symlink(elsewhere, filepath.Join(saves, "claude", "cores", "lien")); err != nil {
			t.Fatal(err)
		}
		if err := os.Chown(saves, owner, owner); err != nil {
			t.Fatal(err)
		}

		user, err := giveRetroFolders(saves, filepath.Join(saves, "claude", "states"), filepath.Join(saves, "claude", "cores"))
		if err != nil || user != want {
			t.Errorf("saves à %d : la partie tourne sous %q (%v), attendu %q", owner, user, err, want)
		}
		uid, _, _ := storage.Owner(card)
		folder, _, _ := storage.Owner(filepath.Join(saves, "claude", "states"))
		secret, _, _ := storage.Owner(elsewhere)
		account, _, _ := storage.Owner(filepath.Join(saves, "claude"))
		if wanted := owner + (map[bool]int{true: retroUser})[owner == 0]; uid != wanted || folder != wanted || secret != 0 || account != owner {
			t.Errorf("saves à %d : carte %d, états %d, le fichier d'ailleurs %d, le compte %d", owner, uid, folder, secret, account)
		}
	}
}
