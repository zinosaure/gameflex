// Package gpus — le nom de modèle d'une carte graphique quand son pilote ne le dit pas.
//
// LE NOM COMPLET D'UNE CARTE (le porteur, 2026-11-30 : « la carte graphique n'affiche que AMD au lieu de AMD Radeon RX
// 6700 XT »). Linux ne donne `product_name` que pour certaines cartes amdgpu ; une Radeon RX 6700 XT ne l'a pas, et la
// base des identifiants PCI ne la distingue pas de la RX 6700 ou de la RX 6750 XT (« Navi 22 [Radeon RX 6700/6700
// XT/6750 XT…] »). Ce qui les distingue, c'est la révision de la puce : la table de libdrm (`amdgpu.ids`, celle que lit
// Mesa) donne le nom commercial pour chaque identifiant et révision. Elle est embarquée ici : les images n'ont pas
// libdrm, et le serveur comme le téléphone lisent la même.
package gpus

import (
	_ "embed"
	"strings"
	"sync"
)

//go:embed amdgpu.ids
var amdgpuIDs string

var (
	amdOnce  sync.Once
	amdNames map[string]string
)

// AMDName — le nom commercial d'une carte AMD : son identifiant de puce et sa révision, tels que le sysfs les écrit
// (`device` : « 0x73df », `revision` : « 0xc1 ») → « AMD Radeon RX 6700 XT ». Vide pour une carte que la table ne
// connaît pas.
func AMDName(device, revision string) string {
	amdOnce.Do(func() {
		amdNames = map[string]string{}
		for _, line := range strings.Split(amdgpuIDs, "\n") {
			if strings.HasPrefix(line, "#") {
				continue
			}
			fields := strings.SplitN(line, ",", 3)
			if len(fields) != 3 {
				continue
			}
			amdNames[key(fields[0], fields[1])] = strings.TrimSpace(fields[2])
		}
	})

	return amdNames[key(device, revision)]
}

// key — « 73DF,C1 » : sans le « 0x » du sysfs, en majuscules, comme la table les écrit.
func key(device, revision string) string {
	clean := func(value string) string {
		return strings.ToUpper(strings.TrimPrefix(strings.ToLower(strings.TrimSpace(value)), "0x"))
	}

	return clean(device) + "," + clean(revision)
}
