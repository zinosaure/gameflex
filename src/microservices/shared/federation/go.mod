module gameflex/federation

go 1.23

require (
	gameflex/consoles v0.0.0
	gameflex/metadata v0.0.0
	gameflex/storage v0.0.0
)

require (
	gameflex/libretro v0.0.0 // indirect
	github.com/google/uuid v1.6.0 // indirect
	github.com/makiuchi-d/gozxing v0.1.1 // indirect
	golang.org/x/net v0.29.0 // indirect
	golang.org/x/text v0.18.0 // indirect
	golang.org/x/xerrors v0.0.0-20200804184101-5ec99f83aff1 // indirect
)

// La fédération en un module (chantier 107), montée par le kernel du serveur et par celui du téléphone, de l'AppImage et
// de GameFlex OS. Même mécanisme de chemin absolu que les autres modules partagés : chaque image et chaque conteneur de
// développement monte /shared.
replace gameflex/consoles => /shared/consoles

replace gameflex/metadata => /shared/metadata

replace gameflex/storage => /shared/storage

replace gameflex/libretro => /shared/libretro
