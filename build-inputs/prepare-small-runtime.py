#!/usr/bin/env python3
"""Build a compact Blender Web distribution from the tested full distribution."""

import argparse
from copy import copy
from gettext import GNUTranslations
from hashlib import sha256
from io import BytesIO
import json
import os
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile

from fontTools import subset
from fontTools.ttLib import TTFont


FONT_DIR = "5.3/datafiles/fonts/"
CJK_FONT = FONT_DIR + "Noto Sans CJK Regular.woff2"
CHINESE_CATALOG = "5.3/datafiles/locale/zh_HANS/LC_MESSAGES/blender.mo"
OTHER_FONTS = {
    "DejaVuSansMono.woff2",
    "Inter.woff2",
    "NotoEmoji-VariableFont_wght.woff2",
    "NotoSansMath-Regular.woff2",
    "NotoSansSymbols-VariableFont_wght.woff2",
    "NotoSansSymbols2-Regular.woff2",
}
SPLASH = "5.3/datafiles/splash.png"
WORLD_DIR = "5.3/datafiles/studiolights/world/"
DEFAULT_WORLD = WORLD_DIR + "forest.exr"
EXR_MAGIC = b"\x76\x2f\x31\x01"


def gb2312_codepoints():
    characters = set(range(0x20, 0x7F))
    for first in range(0xA1, 0xF8):
        for second in range(0xA1, 0xFF):
            try:
                characters.add(ord(bytes((first, second)).decode("gb2312")))
            except UnicodeDecodeError:
                continue
    return characters


def translated_codepoints(data):
    catalog = GNUTranslations(BytesIO(data))
    return {ord(character) for value in catalog._catalog.values() for character in value}


def rename_font(font):
    family = "Web CJK UI SC"
    postscript = "WebCJKUISC-Regular"
    names = {
        1: family, 2: "Regular", 3: postscript, 4: family + " Regular",
        6: postscript, 16: family, 17: "Regular", 18: family + " Regular",
        20: postscript, 21: family, 22: "Regular", 25: "WebCJKUISC",
    }
    table = font["name"]
    for record in list(table.names):
        if record.nameID in names:
            table.setName(names[record.nameID], record.nameID, record.platformID,
                          record.platEncID, record.langID)
    if "CFF " in font:
        cff = font["CFF "].cff
        cff.fontNames[0] = postscript
        top = cff.topDictIndex[0]
        top.FamilyName = family
        top.FullName = family + " Regular"


def subset_cjk(original, translations):
    font = TTFont(BytesIO(original), recalcTimestamp=False)
    original_points = set(font.getBestCmap())
    standard_chinese = gb2312_codepoints()
    charsets = (standard_chinese | translations | set(range(0x3000, 0x3100))
                | set(range(0xFF00, 0xFFF0)))
    required = original_points & charsets
    options = subset.Options()
    options.name_IDs = ["*"]
    options.name_languages = ["*"]
    options.layout_scripts = ["DFLT", "latn", "hani.ZHS"]
    selection = subset.Subsetter(options=options)
    selection.populate(unicodes=required)
    selection.subset(font)
    rename_font(font)
    data = BytesIO()
    font.save(data)
    result = data.getvalue()
    checking = TTFont(BytesIO(result))
    retained = set(checking.getBestCmap())
    if not required <= retained:
        raise ValueError("The font subset lost required Simplified Chinese coverage")
    return result, {
        "originalBytes": len(original), "subsetBytes": len(result),
        "originalCodepoints": len(original_points), "subsetCodepoints": len(retained),
        "gb2312CodepointsRetained": len(original_points & standard_chinese),
        "uiCodepointsRetained": len(original_points & translations),
        "originalSha256": sha256(original).hexdigest(),
        "subsetSha256": sha256(result).hexdigest(),
    }


def put_file(archive, member, data):
    replacement = copy(member)
    replacement.size = len(data)
    archive.addfile(replacement, BytesIO(data))


def ffmpeg_path(path, executable):
    if os.name != "nt" and executable.lower().endswith(".exe"):
        return subprocess.check_output(["wslpath", "-w", str(path)], text=True).strip()
    return str(path)


def compact_environment(image, ffmpeg, scratch):
    # File inputs preserve image boundaries for the OpenEXR decoder.
    with tempfile.TemporaryDirectory(prefix="hdr-", dir=scratch) as folder:
        source = Path(folder) / "input.exr"
        target = Path(folder) / "output.exr"
        source.write_bytes(image)
        command = [
            ffmpeg, "-hide_banner", "-loglevel", "error", "-threads", "1",
            "-i", ffmpeg_path(source, ffmpeg), "-frames:v", "1",
            "-filter_threads", "1", "-vf", "scale=w='min(iw,192)':h=-2:flags=area",
            "-an", "-c:v", "exr", "-format", "half", "-pix_fmt", "gbrpf32le",
            "-compression", "zip16", ffmpeg_path(target, ffmpeg),
        ]
        encoded = subprocess.run(command, capture_output=True, text=True)
        if encoded.returncode:
            raise RuntimeError(f"FFmpeg could not encode OpenEXR: {encoded.stderr.strip()}")
        converted = target.read_bytes()
    if not converted.startswith(EXR_MAGIC):
        raise ValueError("The compact environment is not an OpenEXR image")
    return converted if len(converted) < len(image) else image


def repack_assets(original, target, license_text, args):
    excluded = []
    compact_worlds = []
    with tarfile.open(original, "r:") as reader, tarfile.open(target, "w:", format=tarfile.GNU_FORMAT) as writer:
        font_info = reader.getmember(CJK_FONT)
        font_data = reader.extractfile(font_info).read()
        translations = translated_codepoints(reader.extractfile(CHINESE_CATALOG).read())
        compact_font, font_report = subset_cjk(font_data, translations)

        for member in reader.getmembers():
            name = member.name
            if name == CJK_FONT:
                put_file(writer, member, compact_font)
            elif ((args.compact_fallbacks and name.startswith(FONT_DIR) and member.isfile()
                   and name.endswith(".woff2") and name.removeprefix(FONT_DIR) not in OTHER_FONTS)
                  or (args.omit_splash and name == SPLASH)):
                excluded.append(name)
            elif (args.compact_lighting and member.isfile() and name.startswith(WORLD_DIR)
                  and name.endswith(".exr") and name != DEFAULT_WORLD):
                source = reader.extractfile(member).read()
                data = compact_environment(source, args.ffmpeg, args.output.resolve().parent)
                put_file(writer, member, data)
                if len(data) < len(source):
                    compact_worlds.append({"file": name, "originalBytes": len(source), "bytes": len(data)})
            else:
                writer.addfile(member, reader.extractfile(member) if member.isfile() else None)

        notice = tarfile.TarInfo(FONT_DIR + "OFL-Web-CJK-UI-SC.txt")
        notice.mode = 0o644
        put_file(writer, notice, license_text)
    return font_report, excluded, compact_worlds


def wasm_sections(data):
    if data[:8] != b"\0asm\x01\0\0\0":
        raise ValueError("Invalid Wasm header")
    offset = 8
    while offset < len(data):
        kind = data[offset]
        offset += 1
        size, shift = 0, 0
        while True:
            part = data[offset]
            offset += 1
            size |= (part & 127) << shift
            if not part & 128:
                break
            shift += 7
            if shift > 28:
                raise ValueError("Invalid Wasm section length")
        if offset + size > len(data):
            raise ValueError("Truncated Wasm section")
        if kind:
            yield kind, size, sha256(memoryview(data)[offset:offset + size]).digest()
        offset += size


def expand_zstd(source, target):
    with target.open("wb") as output:
        subprocess.run(["zstd", "-q", "-d", "-c", str(source)], stdout=output, check=True)


def copy_web_files(source, target):
    target.mkdir()
    for item in sorted(source.rglob("*")):
        relative = item.relative_to(source)
        if relative.as_posix() in {"assets.tar.zst", "blender.wasm.zst"}:
            continue
        destination = target / relative
        if item.is_symlink():
            raise ValueError(f"Unexpected link in the base distribution: {relative}")
        if item.is_dir():
            destination.mkdir()
        elif item.is_file():
            # Copy bytes only so a Windows-mounted destination need not accept Unix metadata.
            shutil.copyfile(item, destination)
        else:
            raise ValueError(f"Unexpected entry in the base distribution: {relative}")


def build(args):
    base, target = args.base.resolve(strict=True), args.output.resolve()
    if target.exists() or target.is_relative_to(base) or base.is_relative_to(target):
        raise ValueError("Choose a new output directory separate from the base distribution")
    manifest = json.loads((base / "manifest.json").read_text())
    license_text = args.font_license.read_bytes()
    if b"SIL OPEN FONT LICENSE" not in license_text:
        raise ValueError("A Noto CJK Open Font License text is required")
    with tempfile.TemporaryDirectory(prefix="compact-blender-") as scratch_name:
        scratch = Path(scratch_name)
        original_tar = scratch / "original.tar"
        compact_tar = scratch / "compact.tar"
        original_wasm = scratch / "original.wasm"
        compact_wasm = scratch / "compact.wasm"
        expand_zstd(base / "assets.tar.zst", original_tar)
        expand_zstd(base / "blender.wasm.zst", original_wasm)
        expand_zstd(args.stripped_wasm, compact_wasm)
        if list(wasm_sections(original_wasm.read_bytes())) != list(wasm_sections(compact_wasm.read_bytes())):
            raise ValueError("The stripped Wasm changes an executable section")
        font, excluded, compact_worlds = repack_assets(original_tar, compact_tar, license_text, args)
        compressed_tar = scratch / "assets.tar.zst"
        subprocess.run(["zstd", "-q", "--ultra", f"-{args.level}", "-T1", str(compact_tar),
                        "-o", str(compressed_tar)], check=True)
        copy_web_files(base, target)
        shutil.copyfile(compressed_tar, target / "assets.tar.zst")
        shutil.copyfile(args.stripped_wasm, target / "blender.wasm.zst")
        manifest["blender.wasm.zst"] = compact_wasm.stat().st_size
        manifest["assets.tar.zst"] = compact_tar.stat().st_size
        (target / "manifest.json").write_text(json.dumps(manifest, separators=(",", ":")) + "\n")
        print(json.dumps({"font": font, "removedAssets": excluded, "compactEnvironments": compact_worlds,
                         "wasmBytes": (target / "blender.wasm.zst").stat().st_size,
                         "assetsBytes": (target / "assets.tar.zst").stat().st_size}, indent=2))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("base", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--stripped-wasm", type=Path, required=True)
    parser.add_argument("--font-license", type=Path, required=True)
    parser.add_argument("--compact-fallbacks", action="store_true")
    parser.add_argument("--omit-splash", action="store_true")
    parser.add_argument("--compact-lighting", action="store_true")
    parser.add_argument("--ffmpeg", default="ffmpeg")
    parser.add_argument("--level", type=int, choices=range(10, 23), default=21)
    build(parser.parse_args())


if __name__ == "__main__":
    main()
