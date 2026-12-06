package config

import "sync"

// L'EMPLACEMENT DE STEAM (chantiers 98, 99). Le porteur, 2026-12-06 : « Pour Steam, ce serait le même concept de
// préinstall quand on lance la première configuration. Ça nous demande où on veut stocker les jeux, sur quel disque.
// Mais par contre, on a la possibilité de changer le pointage du disque par la suite sans devoir tout réinstaller. »
// Steam et ses jeux vivent sous installs/steam du dossier de ce serveur, ou d'un disque interne (/mnt/<nom>) ; changer
// d'emplacement ne déplace rien (api/steam_place.go). Lu à chaque usage.
var (
	steamMu         sync.RWMutex
	steamDisk       string
	steamConfigured bool
)

// SteamOn — le disque interne qui porte Steam ; vide : le dossier de ce serveur.
func SteamOn() string {
	steamMu.RLock()
	defer steamMu.RUnlock()

	return steamDisk
}

// SteamConfigured — l'emplacement de Steam a été choisi (sa première configuration est faite).
func SteamConfigured() bool {
	steamMu.RLock()
	defer steamMu.RUnlock()

	return steamConfigured
}

// SetSteamOn — Steam est désormais celui de ce disque interne (vide : du dossier de ce serveur).
func SetSteamOn(disk string) {
	steamMu.Lock()
	defer steamMu.Unlock()
	steamDisk, steamConfigured = disk, true
}

// ForgetSteamPlace — rien n'est choisi (les tests).
func ForgetSteamPlace() {
	steamMu.Lock()
	defer steamMu.Unlock()
	steamDisk, steamConfigured = "", false
}
