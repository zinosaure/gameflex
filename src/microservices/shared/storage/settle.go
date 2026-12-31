package storage

import (
	"os"
	"runtime"
	"syscall"
)

// syncfs — le numéro de l'appel système, que le paquet syscall ne nomme pas partout.
var syncfs = map[string]uintptr{"amd64": 306, "arm64": 267}[runtime.GOARCH]

// Settle — TOUT CE QUI VIENT D'ÊTRE ÉCRIT EST POSÉ SUR LE DISQUE de `folder`, quand on ne peut pas le forcer fichier par
// fichier (WriteFile) : un jeu copié avant d'entrer dans la bibliothèque (gamecopy), dont une coupure de courant ferait un
// jeu troué que rien ne dirait ; ce qu'un émulateur a écrit lui-même (cartes mémoire, dossiers de sauvegarde), à la fin
// d'une partie. Pas sur Android : avant sa version 9, il tue une application qui fait cet appel, et son stockage partagé ne
// le transmet pas.
func Settle(folder string) {
	if syncfs == 0 || runtime.GOOS == "android" {
		return
	}
	if place, err := os.Open(folder); err == nil {
		_, _, _ = syscall.Syscall(syncfs, place.Fd(), 0, 0)
		place.Close()
	}
}
