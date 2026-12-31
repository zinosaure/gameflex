package docker

import (
	_ "embed"
	"encoding/json"
	"slices"
)

// LE FILTRE DES APPELS SYSTÈME D'UNE PARTIE : celui de Docker, recopié tel quel (moby/profiles seccomp v0.1.0, celui de Docker 29),
// auquel deux genres de parties changent une ligne. Donner la capacité qu'une ligne demande ouvrirait tout ce que cette capacité ouvre ;
// « unconfined » ouvrirait tout.
//
//go:embed seccomp-docker.json
var dockerSeccomp []byte

var (
	// writeWatchSeccomp — userfaultfd en plus, pour l'émulateur qui suit la mémoire du jeu (streamexEmulator.writeWatch) : aucune
	// capacité ne l'ouvre.
	writeWatchSeccomp = seccompProfile(func(rules []map[string]any) []map[string]any {
		return append(rules, map[string]any{"names": []string{"userfaultfd"}, "action": "SCMP_ACT_ALLOW"})
	})
	// confinedSeccomp — une partie rétro (retroRights) : SYS_ADMIN, que son portier reçoit le temps de l'enfermer, n'y ouvre que
	// l'espace de noms réseau. Ni montage, ni espace de noms d'utilisateurs, et la partie, qui peut tout lire, n'ouvre pas un fichier
	// par son numéro (open_by_handle_at), hors de ses dossiers.
	confinedSeccomp = seccompProfile(func(rules []map[string]any) []map[string]any {
		rules = slices.DeleteFunc(rules, func(rule map[string]any) bool {
			return ruleNames(rule, "includes", "CAP_SYS_ADMIN") || ruleNames(rule, "includes", "CAP_DAC_READ_SEARCH")
		})
		for _, rule := range rules {
			if ruleNames(rule, "excludes", "CAP_SYS_ADMIN") {
				delete(rule["excludes"].(map[string]any), "caps")
			}
		}

		return append(rules, map[string]any{
			"names": []string{"unshare"}, "action": "SCMP_ACT_ALLOW",
			"args": []map[string]any{{"index": 0, "value": cloneNewNet, "op": "SCMP_CMP_EQ"}},
		})
	})
)

// cloneNewNet — CLONE_NEWNET, le seul espace de noms de confinedSeccomp.
const cloneNewNet = 0x40000000

// seccompProfile — le profil de Docker, ses règles changées. Un fichier abîmé rend un profil vide, que le démon refuse : les tests le
// lisent.
func seccompProfile(change func(rules []map[string]any) []map[string]any) string {
	var profile map[string]json.RawMessage
	var rules []map[string]any
	if json.Unmarshal(dockerSeccomp, &profile) != nil || json.Unmarshal(profile["syscalls"], &rules) != nil {
		return ""
	}
	changed, err := json.Marshal(change(rules))
	if err != nil {
		return ""
	}
	profile["syscalls"] = changed
	text, err := json.Marshal(profile)
	if err != nil {
		return ""
	}

	return string(text)
}

// ruleNames — la règle parle-t-elle de cette capacité, dans `includes` (elle ne vaut qu'avec) ou `excludes` (que sans) ?
func ruleNames(rule map[string]any, filter, capability string) bool {
	conditions, _ := rule[filter].(map[string]any)
	capabilities, _ := conditions["caps"].([]any)

	return slices.Contains(capabilities, any(capability))
}
