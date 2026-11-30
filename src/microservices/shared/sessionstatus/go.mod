module gameflex/sessionstatus

go 1.23

require gameflex/consoles v0.0.0

// Le nom des cartes AMD (consoles/gpus) : même chemin absolu que les autres modules partagés.
replace gameflex/consoles => /shared/consoles
