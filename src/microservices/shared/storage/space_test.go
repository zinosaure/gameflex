package storage

import "testing"

// Le disque presque plein se dit sous un vingtième et sous 50 Go ; un dossier illisible, un disque qui a de la place, non.
func TestAnAlmostFullDiskIsTold(t *testing.T) {
	const gib = int64(1) << 30
	for _, c := range []struct {
		free, total int64
		low         bool
	}{
		{0, 0, false},                  // illisible
		{0, 16 * gib, true},            // plein
		{gib / 2, 16 * gib, true},      // une clé de 16 Go
		{2 * gib, 16 * gib, false},     // un huitième
		{20 * gib, 470 * gib, true},    // un vingt-troisième
		{61 * gib, 470 * gib, false},   // assez
		{160 * gib, 3700 * gib, false}, // un grand disque presque plein garde de quoi écrire
	} {
		if low := (Space{FreeBytes: c.free, TotalBytes: c.total}).Low(); low != c.low {
			t.Errorf("%d Go libres sur %d : %v", c.free/gib, c.total/gib, low)
		}
	}
	if LowSpace("/nulle/part") != nil {
		t.Error("un dossier absent est dit presque plein")
	}
}
