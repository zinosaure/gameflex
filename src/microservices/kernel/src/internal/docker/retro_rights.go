package docker

import (
	"fmt"
	"os"
	"path/filepath"

	"gameflex/kernel/internal/config"
	"gameflex/libretro/biosdir"
	"gameflex/storage"
	"github.com/docker/docker/api/types/container"
	"github.com/docker/docker/api/types/mount"
)

// UNE PARTIE RÉTRO TOURNE ENFERMÉE (chantier 113, étape 2 ; gameflex/retrogaming/internal/confine) : sans droits ni réseau, elle n'écrit
// que chez son joueur. Ce fichier dit ce que le kernel lui donne pour cela.

// retroUser — l'utilisateur d'une partie dont la bibliothèque est à root (créée par `sudo mkdir`, comme le dit le guide) : celui d'un jeu
// PC (GAMEFLEX_PC_UID).
const retroUser = 1000

// retroRights — les droits du PORTIER de la partie, le temps de l'enfermer : faire un réseau vide (SYS_ADMIN, et confinedSeccomp ne lui
// ouvre que cela), changer d'utilisateur, tomber ses capacités, lui donner la carte graphique, et lui laisser le seul droit de lire la
// bibliothèque, quel que soit le propriétaire de ses fichiers. La partie n'en garde aucun autre, le portier aucun.
func retroRights(hostConfig *container.HostConfig) {
	hostConfig.CapDrop = []string{"ALL"}
	hostConfig.CapAdd = []string{"SYS_ADMIN", "SETUID", "SETGID", "SETPCAP", "CHOWN", "DAC_READ_SEARCH"}
	hostConfig.SecurityOpt = []string{"no-new-privileges:true", "seccomp=" + confinedSeccomp}
}

// retroWritable — LES DOSSIERS OÙ UNE PARTIE RÉTRO ÉCRIT, sous `saves/` : ses états, sa cartouche, ce que son cœur range lui-même et les
// codes allumés par son joueur ; ce que son BIOS retient, pour tous les comptes (biosdir.PersistCompanions). Rien d'autre de `saves/` :
// ni les autres comptes, ni les consoles récentes, ni les backups.
func retroWritable(account, consoleID, bios string) []string {
	folders := []string{
		filepath.Join(account, "states"), filepath.Join(account, "sram"), filepath.Join(account, "cores"), filepath.Join(account, "cheats"),
	}
	if biosdir.Staged(consoleID, bios) {
		folders = append(folders, filepath.Join(".bios-companions", consoleID))
	}

	return folders
}

// retroMounts — ces dossiers, dans le conteneur, à leur place.
func retroMounts(savesHostDir string, folders []string) []mount.Mount {
	mounts := make([]mount.Mount, 0, len(folders))
	for _, folder := range folders {
		mounts = append(mounts, mount.Mount{
			Type: mount.TypeBind, Source: filepath.Join(savesHostDir, folder), Target: filepath.Join(config.SavesDir, folder),
		})
	}

	return mounts
}

// giveRetroFolders crée ces dossiers et les donne à l'utilisateur sous lequel la partie tourne, qu'il rend (« uid:gid ») : le
// propriétaire des sauvegardes, qui garde ainsi la main sur ce que ses jeux écrivent (#146).
//
// Les parties d'avant tournaient en root : leurs fichiers changent de main au lancement suivant. Un disque qui ne change pas de
// propriétaire (exFAT, un partage réseau) garde le sien, et la partie tourne sous lui.
func giveRetroFolders(savesDir string, folders ...string) (user string, err error) {
	uid, gid, ok := storage.Owner(savesDir)
	if !ok || uid == 0 {
		uid, gid = retroUser, retroUser
	}
	for _, folder := range folders {
		if err := os.MkdirAll(folder, 0o755); err != nil {
			return "", err
		}
		storage.AdoptParentOwner(filepath.Dir(folder))
		storage.GiveTree(folder, uid, gid)
	}
	if owner, group, ok := storage.Owner(folders[0]); ok {
		uid, gid = owner, group
	}

	return fmt.Sprintf("%d:%d", uid, gid), nil
}
