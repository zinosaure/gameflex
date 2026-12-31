package remote

import "testing"

func TestCodeStableAndAvoidsTaken(t *testing.T) {
	first := Code("http://203.0.113.7:18301/", nil)
	if len(first) != CodeLength || first != Code("http://203.0.113.7:18301", nil) {
		t.Fatalf("code %q : six caractères, le même avec ou sans barre de fin", first)
	}
	second := Code("http://203.0.113.7:18301", func(code string) bool { return code == first })
	if second == first || len(second) != CodeLength {
		t.Fatalf("un code pris doit en donner un autre : %q puis %q", first, second)
	}
}
