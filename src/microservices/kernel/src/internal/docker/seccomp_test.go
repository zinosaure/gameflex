package docker

import (
	"encoding/json"
	"slices"
	"testing"
)

type seccompRules struct {
	DefaultAction string `json:"defaultAction"`
	ArchMap       []any  `json:"archMap"`
	Syscalls      []struct {
		Names  []string `json:"names"`
		Action string   `json:"action"`
		Args   []struct {
			Index int    `json:"index"`
			Value uint64 `json:"value"`
			Op    string `json:"op"`
		} `json:"args"`
		Includes struct {
			Caps []string `json:"caps"`
		} `json:"includes"`
		Excludes struct {
			Caps []string `json:"caps"`
		} `json:"excludes"`
	} `json:"syscalls"`
}

// readProfile — un JSON que le démon lira : un fichier abîmé ferait refuser chaque partie à la création du conteneur.
func readProfile(t *testing.T, text string) seccompRules {
	t.Helper()
	var profile seccompRules
	if err := json.Unmarshal([]byte(text), &profile); err != nil {
		t.Fatalf("profil illisible : %v", err)
	}
	if profile.DefaultAction != "SCMP_ACT_ERRNO" || len(profile.ArchMap) == 0 {
		t.Fatalf("ce n'est pas celui de Docker : %q, %d architectures", profile.DefaultAction, len(profile.ArchMap))
	}

	return profile
}

// allows — l'appel passe-t-il, avec ces capacités et ce premier argument ? Comme le démon : une règle vaut si toutes ses conditions
// tiennent, la première action trouvée l'emporte.
func (profile seccompRules) allows(call string, argument uint64, capabilities ...string) bool {
	for _, rule := range profile.Syscalls {
		held := func(capability string) bool { return slices.Contains(capabilities, capability) }
		if !slices.Contains(rule.Names, call) || slices.ContainsFunc(rule.Excludes.Caps, held) ||
			(len(rule.Includes.Caps) > 0 && !slices.ContainsFunc(rule.Includes.Caps, held)) {
			continue
		}
		fits := true
		for _, arg := range rule.Args {
			switch {
			case arg.Index != 0:
				fits = false
			case arg.Op == "SCMP_CMP_EQ":
				fits = argument == arg.Value
			case arg.Op == "SCMP_CMP_NE":
				fits = argument != arg.Value
			case arg.Op == "SCMP_CMP_MASKED_EQ":
				fits = argument&arg.Value == 0
			}
		}
		if fits {
			return rule.Action == "SCMP_ACT_ALLOW"
		}
	}

	return false
}

// LE PROFIL DE L'ÉMULATEUR QUI SUIT LA MÉMOIRE DU JEU : celui de Docker, userfaultfd en plus.
func TestTheWriteWatchSeccompProfileAllowsUserfaultfd(t *testing.T) {
	if readProfile(t, string(dockerSeccomp)).allows("userfaultfd", 0) {
		t.Error("celui de Docker ne le laisse pas passer")
	}
	profile := readProfile(t, writeWatchSeccomp)
	if !profile.allows("userfaultfd", 0) || !profile.allows("read", 0) || profile.allows("mount", 0) {
		t.Error("userfaultfd, et rien d'autre")
	}
}

// UNE PARTIE RÉTRO : ses capacités (retroRights) n'ouvrent que l'espace de noms réseau.
func TestTheConfinedSeccompProfileOnlyOpensTheNetworkNamespace(t *testing.T) {
	const userNamespace, thread = 0x10000000, 0x3d0f00
	held := []string{"CAP_SYS_ADMIN", "CAP_DAC_READ_SEARCH"}
	if !readProfile(t, string(dockerSeccomp)).allows("mount", 0, held...) {
		t.Fatal("le profil de Docker ouvrirait tout ce que SYS_ADMIN ouvre : ce test ne prouverait rien")
	}
	profile := readProfile(t, confinedSeccomp)
	for call, argument := range map[string]uint64{"unshare": cloneNewNet, "clone": thread, "read": 0, "execve": 0} {
		if !profile.allows(call, argument, held...) {
			t.Errorf("%s(%#x) refusé", call, argument)
		}
	}
	for _, refused := range []struct {
		call     string
		argument uint64
	}{
		{"unshare", userNamespace}, {"unshare", cloneNewNet | userNamespace}, {"clone", userNamespace}, {"clone3", 0}, {"mount", 0},
		{"setns", 0}, {"bpf", 0}, {"open_by_handle_at", 0}, {"userfaultfd", 0},
	} {
		if profile.allows(refused.call, refused.argument, held...) {
			t.Errorf("%s(%#x) passe", refused.call, refused.argument)
		}
	}
}

// SEUL ASTROHYBRID reçoit SYS_PTRACE et ce profil.
func TestOnlyAstroHybridWatchesGuestWrites(t *testing.T) {
	for console, emulators := range streamexEmulators {
		for _, emulator := range emulators {
			if emulator.writeWatch != (emulator.core == "AstroHybrid (streamex)") {
				t.Errorf("%s/%s: writeWatch = %v", console, emulator.core, emulator.writeWatch)
			}
		}
	}
}
