package gpus

import "testing"

// LA RADEON RX 6700 XT DU SERVEUR (identifiant 0x73df, révision 0xc1) se distingue de ses sœurs par sa révision.
func TestAnAMDCardIsNamedByItsDeviceAndRevision(t *testing.T) {
	for _, example := range []struct{ device, revision, want string }{
		{"0x73df", "0xc1", "AMD Radeon RX 6700 XT"},
		{"0x73df", "0xc0", "AMD Radeon RX 6750 XT"},
		{"73DF", "DF", "AMD Radeon RX 6700"},
		{"0x1114", "0xc2", "AMD Radeon 860M Graphics"},
		{"0xffff", "0x00", ""},
	} {
		if got := AMDName(example.device, example.revision); got != example.want {
			t.Errorf("%s %s : %q, attendu %q", example.device, example.revision, got, example.want)
		}
	}
}
