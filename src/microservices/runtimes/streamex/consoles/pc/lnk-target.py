#!/usr/bin/env python3
"""lnk-target.py <raccourci.lnk> — ce que lance un raccourci Windows (chantier 97).

run-pc.sh s'en sert à la fin d'une installation : le raccourci que l'installateur a créé dit où est le jeu. Écrit sur
la sortie, une valeur par ligne : la cible (un chemin Windows, « C:\\Program Files\\Jeu\\jeu.exe »), le dossier de
travail (vide s'il n'y en a pas), puis chacun des arguments. Rend 1 si le raccourci ne nomme aucune cible.

Le format est celui de Microsoft, [MS-SHLLINK] : un en-tête de 76 octets, la liste d'identifiants de la cible (sautée),
le LinkInfo, où est le chemin local de la cible, puis les chaînes (nom, chemin relatif, dossier de travail, arguments).
"""
import struct
import sys

HAS_ID_LIST, HAS_LINK_INFO, HAS_NAME, HAS_RELATIVE_PATH, HAS_WORKING_DIR, HAS_ARGUMENTS, IS_UNICODE = (
    0x1, 0x2, 0x4, 0x8, 0x10, 0x20, 0x80)


def c_string(data, offset, wide):
    """Une chaîne terminée par un zéro, en ANSI ou en UTF-16."""
    if wide:
        end = offset
        while data[end:end + 2] not in (b"\0\0", b""):
            end += 2
        return data[offset:end].decode("utf-16-le", "replace")
    end = data.index(b"\0", offset)
    return data[offset:end].decode("cp1252", "replace")


def split_arguments(line):
    """Une ligne de commande Windows en arguments : des blancs entre eux, des guillemets autour d'un argument qui en
    contient (la règle de CommandLineToArgvW, sans ses barres obliques inverses doublées, que les raccourcis de jeux
    n'emploient pas)."""
    arguments, current, quoted, started = [], "", False, False
    for character in line:
        if character == '"':
            quoted, started = not quoted, True
        elif character in " \t" and not quoted:
            if started:
                arguments.append(current)
            current, started = "", False
        else:
            current, started = current + character, True
    if started:
        arguments.append(current)
    return arguments


def main(path):
    data = open(path, "rb").read()
    if len(data) < 76 or struct.unpack_from("<I", data, 0)[0] != 0x4C:
        return 1
    flags = struct.unpack_from("<I", data, 0x14)[0]
    wide = bool(flags & IS_UNICODE)
    offset = 76
    if flags & HAS_ID_LIST:
        offset += 2 + struct.unpack_from("<H", data, offset)[0]

    target = ""
    if flags & HAS_LINK_INFO:
        info = offset
        size, header, info_flags, _, base, _, suffix = struct.unpack_from("<7I", data, info)
        if info_flags & 0x1:  # VolumeIDAndLocalBasePath
            if header >= 0x24:
                base_wide, suffix_wide = struct.unpack_from("<2I", data, info + 28)
                target = c_string(data, info + base_wide, True) + c_string(data, info + suffix_wide, True)
            else:
                target = c_string(data, info + base, False) + c_string(data, info + suffix, False)
        offset += size

    strings = {}
    for flag in (HAS_NAME, HAS_RELATIVE_PATH, HAS_WORKING_DIR, HAS_ARGUMENTS):
        if flags & flag:
            count = struct.unpack_from("<H", data, offset)[0]
            width = 2 if wide else 1
            raw = data[offset + 2:offset + 2 + count * width]
            # Certains écrivent le zéro final dans le compte (Wine) : la chaîne s'arrête au premier.
            strings[flag] = raw.decode("utf-16-le" if wide else "cp1252", "replace").split("\0")[0]
            offset += 2 + count * width

    if not target:
        return 1
    print(target)
    print(strings.get(HAS_WORKING_DIR, ""))
    for argument in split_arguments(strings.get(HAS_ARGUMENTS, "")):
        print(argument)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
