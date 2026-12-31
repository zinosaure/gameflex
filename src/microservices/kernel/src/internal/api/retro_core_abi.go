package api

import (
	"debug/elf"

	"gameflex/libretro/coreabi"
)

// « LE DERNIER » N'EST PAS « CELUI QUI MARCHE » (#143).
//
// Le buildbot libretro ne publie que `nightly/…/latest/` — pas de répertoire
// daté, et son index est un navigateur JavaScript sans listage (mesuré le
// 2026-09-17 : `2026-07-30/`, `2026-07-01/`, `2026-09-01/` répondent 404).
// Épingler l'adresse, ce qu'on a pu faire pour xemu (#137), n'est donc pas
// possible ici. Ce qui reste possible, c'est de LIRE le fichier avant de
// l'installer (gameflex/libretro/coreabi), et de le dire : la réponse porte
// coreabi.ErrIncompatible, une condition non remplie et non une passerelle en
// panne (le porteur, 2026-09-17 : « si la dernière version n'est pas
// compatible on l'affichera comme message »).

// maxCoreGlibcxx — CE QUE L'IMAGE DE SESSION FOURNIT : c'est elle qui charge le cœur, pas le noyau. Sur trixie (`#196`), son
// `libstdc++.so.6` pointe vers `libstdc++.so.6.0.33`, soit GLIBCXX_3.4.33. C'était 3.4.30 sur bookworm, et depuis que libretro
// construit Dolphin avec un compilateur plus récent (GLIBCXX_3.4.32), un serveur neuf ne pouvait plus installer l'émulateur de la
// GameCube et de la Wii.
//
// À relever avec l'image, jamais avant elle : `tools/recette/cores.sh` compare les deux.
const maxCoreGlibcxx = "3.4.33"

// verifyCoreABI refuse un cœur que l'image de session ne saura pas charger : d'une autre architecture (celui qu'un Raspberry Pi prête),
// ou trop récent pour elle.
func verifyCoreABI(path string) error {
	return coreabi.Fits(path, elf.EM_X86_64, maxCoreGlibcxx)
}

// verifyAndroidCoreABI — la variante Android d'un cœur doit être une
// bibliothèque arm64 : c'est l'architecture des téléphones qui viendront la
// prendre (chantier 13, phase 5 ; décision 4 : un seul fichier Android par
// cœur, celui des téléphones).
func verifyAndroidCoreABI(path string) error {
	return coreabi.Fits(path, elf.EM_AARCH64, "")
}
