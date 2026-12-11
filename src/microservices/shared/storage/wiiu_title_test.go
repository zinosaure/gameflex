package storage

import (
	"encoding/binary"
	"path/filepath"
	"testing"
)

// wuxWith — un `.wux` de deux secteurs de 512 octets : la table range le premier secteur de l'image en second, et le
// code produit y est.
func wuxWith(code string) []byte {
	const sector = 512
	header := make([]byte, wuxHeaderSize)
	binary.LittleEndian.PutUint32(header, wuxMagic0)
	binary.LittleEndian.PutUint32(header[4:], wuxMagic1)
	binary.LittleEndian.PutUint32(header[8:], sector)
	binary.LittleEndian.PutUint64(header[16:], 2*sector)
	table := make([]byte, 8)
	binary.LittleEndian.PutUint32(table, 1)
	binary.LittleEndian.PutUint32(table[4:], 0)
	data := append(header, table...)
	data = append(data, make([]byte, sector-len(data))...)
	second := make([]byte, sector)
	copy(second, code+"-00-101EUR-2")

	return append(append(data, make([]byte, sector)...), second...)
}

// UN JEU WII U SE CONNAÎT PAR SON CODE PRODUIT (le porteur, 2026-12-09) : au premier octet d'un `.wud`, au premier
// secteur d'un `.wux` (là où sa table le range), dans le `meta/meta.xml` d'un jeu déballé ; le dossier d'une image
// le dit par elle. Un fichier quelconque n'en dit rien.
func TestAWiiUGameIsKnownByItsProductCode(t *testing.T) {
	root := t.TempDir()

	wud := filepath.Join(root, "Mario", "Mario.wud")
	writeFile(t, wud, append([]byte("WUP-P-ARPP-00-101EUR-2"), make([]byte, 64)...))
	wux := filepath.Join(root, "Zelda", "Zelda.wux")
	writeFile(t, wux, wuxWith("WUP-P-ALZP"))
	writeFile(t, filepath.Join(root, "Zelda", "README.TXT"), []byte("rien"))
	unpacked := filepath.Join(root, "Kart")
	writeFile(t, filepath.Join(unpacked, "meta", "meta.xml"), []byte(`<menu><product_code type="string" length="32">WUP-P-AMKP</product_code></menu>`))
	writeFile(t, filepath.Join(unpacked, "code", "Turbo.rpx"), []byte("rpx"))
	junk := filepath.Join(root, "Junk", "Junk.wud")
	writeFile(t, junk, []byte("pas une image Wii U, rien de lisible"))

	for path, want := range map[string]string{
		wud:               "WUP-P-ARPP",
		filepath.Dir(wud): "WUP-P-ARPP",
		wux:               "WUP-P-ALZP",
		filepath.Dir(wux): "WUP-P-ALZP",
		unpacked:          "WUP-P-AMKP",
		filepath.Join(unpacked, "code", "Turbo.rpx"): "WUP-P-AMKP",
		junk: "",
	} {
		if got := GameTitleID(path); got != want {
			t.Errorf("GameTitleID(%s) = %q, attendu %q", path, got, want)
		}
	}
	if got := WiiUProductCode([]byte(`<product_code type="string">WUP-N-AXFP</product_code>`)); got != "WUP-N-AXFP" {
		t.Fatalf("WiiUProductCode = %q", got)
	}
}
