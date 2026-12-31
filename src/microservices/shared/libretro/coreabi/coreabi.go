// Package coreabi — UN CŒUR SE CHARGERA-T-IL ICI ? Fait pour une autre architecture, ou construit avec un compilateur plus récent que
// la machine, il échoue au `dlopen`, sans message utile : la console ne démarre pas. L'une et l'autre sont écrites dans le cœur
// lui-même, et se lisent avant de l'installer (`#143`). Le serveur compare sa bibliothèque C++ à celle de l'image de ses parties, un PC
// et GameFlex OS à la leur (Fits).
package coreabi

import (
	"debug/elf"
	"errors"
	"fmt"
	"path/filepath"
	"strconv"
	"strings"
)

// ErrIncompatible — le cœur est arrivé entier, mais il ne se chargerait pas ici.
var ErrIncompatible = errors.New("ce cœur ne se chargerait pas sur cette machine")

// Required — la version de GLIBCXX qu'il exige (« 3.4.32 »), la plus haute de celles de ses symboles : une seule suffit à empêcher le
// chargement. Vide quand il n'en demande aucune ; une erreur quand le fichier ne se lit pas.
func Required(path string) (string, error) {
	file, err := elf.Open(path)
	if err != nil {
		return "", err
	}
	defer file.Close()
	symbols, err := file.ImportedSymbols()
	if err != nil {
		return "", err
	}
	required := ""
	for _, symbol := range symbols {
		if version, found := strings.CutPrefix(symbol.Version, "GLIBCXX_"); found && Older(required, version) {
			required = version
		}
	}

	return required, nil
}

// places — où un Linux range sa bibliothèque C++ : par architecture chez Debian et Ubuntu, `lib64` chez Fedora, `lib` chez Arch.
var places = []string{"/usr/lib/*-linux-gnu", "/lib/*-linux-gnu", "/usr/lib64", "/lib64", "/usr/lib"}

// Here — celle de cette machine, lue dans le nom de sa bibliothèque : `libstdc++.so.6.0.33` donne « 3.4.33 ». Vide quand elle ne se
// trouve pas, comme sur Android, où chaque cœur porte la sienne.
func Here() string {
	for _, place := range places {
		found, _ := filepath.Glob(filepath.Join(place, "libstdc++.so.6"))
		for _, path := range found {
			target, err := filepath.EvalSymlinks(path)
			if err != nil {
				continue
			}
			if _, minor, ok := strings.Cut(filepath.Base(target), ".so.6.0."); ok {
				return "3.4." + minor
			}
		}
	}

	return ""
}

// Fits — ce cœur se charge-t-il sur `machine`, avec la bibliothèque C++ `available` (vide : pas regardée) ? ErrIncompatible sinon, et
// pourquoi. Rien pour un fichier qui ne se lit pas : « je n'ai pas pu juger » ne devient pas « c'est mauvais ».
func Fits(path string, machine elf.Machine, available string) error {
	file, err := elf.Open(path)
	if err != nil {
		return nil
	}
	built := file.Machine
	file.Close()
	if built != machine {
		return fmt.Errorf("%w : il est fait pour %s, elle est %s", ErrIncompatible, built, machine)
	}
	required, err := Required(path)
	if err != nil || required == "" || available == "" || !Older(available, required) {
		return nil
	}

	return fmt.Errorf("%w : il exige GLIBCXX_%s, elle a GLIBCXX_%s", ErrIncompatible, required, available)
}

// Older — `left` est-il strictement antérieur à `right` ? NOMBRE PAR NOMBRE, pas alphabétique : « 3.4.9 » est antérieur à « 3.4.30 »,
// alors que les chaînes disent l'inverse. Vide, il l'est à tout.
func Older(left, right string) bool {
	leftParts, rightParts := strings.Split(left, "."), strings.Split(right, ".")
	for index := 0; index < len(leftParts) || index < len(rightParts); index++ {
		if one, other := part(leftParts, index), part(rightParts, index); one != other {
			return one < other
		}
	}

	return false
}

func part(parts []string, index int) int {
	if index >= len(parts) {
		return 0
	}
	value, _ := strconv.Atoi(strings.TrimSpace(parts[index]))

	return value
}
