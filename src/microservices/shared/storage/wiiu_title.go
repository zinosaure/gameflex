package storage

// L'IDENTIFIANT D'UN JEU WII U EST SON CODE PRODUIT (`WUP-P-ALZP`), le seul qui se lise en clair : le titre (`0005000010101E00`)
// est dans le TMD chiffré du disque. Une image `.wud` le porte à son premier octet ; un `.wux` — la même image, par
// secteurs dédoublonnés — au premier de ses secteurs ; un jeu déballé (`code/`, `content/`, `meta/`), dans son
// `meta/meta.xml`. Une sauvegarde de Cemu dit le même code dans son `meta/meta.xml` (saves, la Wii U) : c'est ce qui la
// relie à son jeu (le porteur, 2026-12-09 : « on ne retrouve pas toujours les sauvegardes dans le gameinfo »). Un `.wua`
// est compressé : il n'en dit rien, comme un `.zar`.

import (
	"encoding/binary"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

var (
	// wiiuProductPattern — un code produit Wii U : `WUP-`, la sorte (`P` un jeu, `N` un jeu dématérialisé), ses
	// quatre caractères.
	wiiuProductPattern = regexp.MustCompile(`^WUP-[A-Z]-[A-Z0-9]{4}$`)
	wiiuProductTag     = regexp.MustCompile(`<product_code[^>]*>([^<]+)<`)
)

const (
	// wuxMagic — `WUX0`, puis la seconde signature du format.
	wuxMagic0 = 0x30585557
	wuxMagic1 = 0x1099D02E
	// wuxHeaderSize — l'en-tête, avant la table des secteurs (un entier par secteur de l'image).
	wuxHeaderSize = 32
	// wiiuProductLength — `WUP-P-ALZP`.
	wiiuProductLength = 10
)

// WiiUProductCode — le code produit d'un `meta.xml` de la Wii U (celui d'un jeu déballé, celui d'une sauvegarde) ; ""
// sans code lisible.
func WiiUProductCode(metaXML []byte) string {
	if match := wiiuProductTag.FindSubmatch(metaXML); match != nil {
		if code := strings.TrimSpace(string(match[1])); wiiuProductPattern.MatchString(code) {
			return code
		}
	}

	return ""
}

// wiiuFolderTitle — un jeu déballé, ou le dossier qui range son image.
func wiiuFolderTitle(dir string) string {
	if raw, err := os.ReadFile(filepath.Join(dir, "meta", "meta.xml")); err == nil {
		return WiiUProductCode(raw)
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return ""
	}
	for _, entry := range entries {
		if entry.IsDir() || strings.HasPrefix(entry.Name(), ".") {
			continue
		}
		if code := wiiuFileTitle(filepath.Join(dir, entry.Name())); code != "" {
			return code
		}
	}

	return ""
}

// wiiuFileTitle — une image (`.wud`, `.wux`), ou le `.rpx` d'un jeu déballé (`<jeu>/code/<x>.rpx`).
func wiiuFileTitle(path string) string {
	switch strings.ToLower(filepath.Ext(path)) {
	case ".rpx":
		if raw, err := os.ReadFile(filepath.Join(filepath.Dir(filepath.Dir(path)), "meta", "meta.xml")); err == nil {
			return WiiUProductCode(raw)
		}
	case ".wud", ".wux":
		return wiiuImageTitle(path)
	}

	return ""
}

// wiiuImageTitle — le code au premier octet de l'image ; un `.wux` dit par sa table où est rangé son premier secteur.
func wiiuImageTitle(path string) string {
	file, err := os.Open(path)
	if err != nil {
		return ""
	}
	defer file.Close()

	offset := int64(0)
	header := make([]byte, wuxHeaderSize)
	read, _ := file.ReadAt(header, 0)
	if read == wuxHeaderSize && binary.LittleEndian.Uint32(header) == wuxMagic0 && binary.LittleEndian.Uint32(header[4:]) == wuxMagic1 {
		sectorSize := int64(binary.LittleEndian.Uint32(header[8:]))
		imageSize := int64(binary.LittleEndian.Uint64(header[16:]))
		// Une taille de secteur hors de ce qu'écrivent les outils (32 Kio) n'est pas un `.wux`.
		if sectorSize < 512 || sectorSize > 1<<24 || imageSize <= 0 {
			return ""
		}
		sectors := (imageSize + sectorSize - 1) / sectorSize
		index := make([]byte, 4)
		if _, err := file.ReadAt(index, wuxHeaderSize); err != nil {
			return ""
		}
		data := (wuxHeaderSize + 4*sectors + sectorSize - 1) / sectorSize * sectorSize
		offset = data + int64(binary.LittleEndian.Uint32(index))*sectorSize
	}
	code := make([]byte, wiiuProductLength)
	if _, err := file.ReadAt(code, offset); err != nil || !wiiuProductPattern.Match(code) {
		return ""
	}

	return string(code)
}
