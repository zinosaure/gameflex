package remote

import "time"

// Impatient — le silence permis à un serveur, raccourci le temps d'un test ; rend de quoi le remettre.
func Impatient(limit time.Duration) func() {
	before := quiet
	quiet = limit

	return func() { quiet = before }
}
