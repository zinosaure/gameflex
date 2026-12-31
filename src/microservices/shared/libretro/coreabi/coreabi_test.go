package coreabi

import (
	"debug/elf"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"testing"
)

// Les versions se comparent NOMBRE PAR NOMBRE : « 3.4.9 » est antérieur à
// « 3.4.30 », alors que l'ordre alphabétique dit l'inverse — et c'est
// exactement l'écart qui décide si un cœur est refusé.
func TestVersionsCompareByNumber(t *testing.T) {
	for _, test := range []struct {
		left, right string
		older       bool
	}{
		{"3.4.9", "3.4.30", true}, {"3.4.30", "3.4.9", false}, {"3.4.30", "3.4.30", false}, {"3.4.30", "3.4.32", true}, {"3.4", "3.4.1", true}, {"", "3.4.1", true},
	} {
		if got := Older(test.left, test.right); got != test.older {
			t.Errorf("Older(%q, %q) = %v, attendu %v", test.left, test.right, got, test.older)
		}
	}
}

// UNE VRAIE BIBLIOTHÈQUE, construite ici : elle se charge sur la machine qui l'a construite, pas sur une plus ancienne.
func TestALibraryBuiltHereFitsHereAndNotAnOlderMachine(t *testing.T) {
	compiler, err := exec.LookPath("g++")
	if err != nil {
		t.Skip("pas de compilateur C++ ici")
	}
	source, library := filepath.Join(t.TempDir(), "coeur.cpp"), filepath.Join(t.TempDir(), "coeur_libretro.so")
	if err := os.WriteFile(source, []byte("#include <iostream>\n#include <sstream>\nextern \"C\" void retro_init() { std::ostringstream out; out << 1.5 << std::string(\"x\"); std::cout << out.str(); }\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if output, err := exec.Command(compiler, "-shared", "-fPIC", "-o", library, source).CombinedOutput(); err != nil {
		t.Fatalf("%v : %s", err, output)
	}
	required, err := Required(library)
	if err != nil || Older(required, "3.4") {
		t.Fatalf("exigé : %q, %v", required, err)
	}
	machine, other := elf.EM_X86_64, elf.EM_AARCH64
	if runtime.GOARCH == "arm64" {
		machine, other = other, machine
	}
	if here := Here(); here == "" || Fits(library, machine, here) != nil {
		t.Errorf("il exige %s, cette machine a %q : %v", required, here, Fits(library, machine, here))
	}
	for name, err := range map[string]error{"une machine plus ancienne": Fits(library, machine, "3.4.1"), "une autre architecture": Fits(library, other, "")} {
		if !errors.Is(err, ErrIncompatible) {
			t.Errorf("%s devait le refuser : %v", name, err)
		}
	}
}

// « Je n'ai pas pu juger » ne devient pas « c'est mauvais » : un fichier illisible, une machine qui ne dit pas sa version.
func TestOnlyAMeasureRefuses(t *testing.T) {
	path := filepath.Join(t.TempDir(), "faux_libretro.so")
	if err := os.WriteFile(path, []byte("\x7fELF pas vraiment"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := Fits(path, elf.EM_X86_64, "3.4.1"); err != nil {
		t.Errorf("un fichier illisible : %v", err)
	}
	places = nil
	if here := Here(); here != "" {
		t.Errorf("sans bibliothèque C++ : %q", here)
	}
}
