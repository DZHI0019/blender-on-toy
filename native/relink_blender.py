#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-or-later

"""Link Blender's configured WebAssembly objects against the documented browser ABI."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import shlex
import shutil
import subprocess
import tempfile


PROVIDER_FILES = {
    "provider_backend.cpp": "85f6f14c240ee3c0c9fdb9e486341bc53ae41d82",
    "provider-fs.js": "44ad03ef49dc6d2e317167104d9fc18b18490b52",
}
REJECTED_RUNTIME_NAMES = (b"wasmfs_mount_localdir", b"wasmfs_localdir_mount_status",
                          b"wasmfs_create_localdir_backend", b"localdir_lib.js")
HERE = Path(__file__).resolve().parent


def checked_provider(name):
    path = HERE / "input" / name
    data = path.read_bytes()
    blob_id = hashlib.sha1(f"blob {len(data)}\0".encode() + data).hexdigest()
    if blob_id != PROVIDER_FILES[name]:
        raise ValueError(f"Unexpected upstream content for {name}: {blob_id}")
    return path


def cmake_link_command(build, compiler, output):
    listing = subprocess.check_output(
        ["ninja", "-C", str(build), "-t", "commands", "blender"], text=True
    )
    candidates = [line for line in listing.splitlines() if " -o bin/blender.js " in line]
    if len(candidates) != 1:
        raise ValueError("Expected exactly one CMake Blender link instruction")
    words = shlex.split(candidates[0])
    first = words.index(str(compiler))
    last = words.index("&&", first)
    command = words[first:last]
    requested = command.index("-o") + 1
    command[requested] = str(output)
    # CMake's native target is built for Node. The browser gets its own WasmFS.
    command = [part for part in command
               if part not in ("-sNODERAWFS=1", "-sNODERAWFS", "-no-pie")
               and not part.startswith("-Wl,--version-script=")]
    # The inputs here are already compiled. Do not inject CMake's native target
    # header into independently licensed sources compiled by this link.
    if "-include" in command:
        position = command.index("-include")
        if Path(command[position + 1]).name != "wasm_compat.h":
            raise ValueError("Review the newly introduced force-included header")
        del command[position:position + 2]
    if any(token.startswith(("-sNODERAWFS", "--js-library")) for token in command):
        raise ValueError("Unexpected platform-specific inputs in the CMake link instruction")
    if any(Path(token).name in ("localdir_backend.cpp", "localdir_lib.js") for token in command):
        raise ValueError("The native target unexpectedly links a local directory adapter")
    return command


def wink_link_inputs(sysroot):
    wink = sysroot / "wink"
    link = json.loads((wink / "manifest.json").read_text())["link"]
    archives = [wink / name for name in link["archives"]]
    js_libraries = [wink / name for name in link["js_libraries"]]
    if any(not path.is_file() or not path.resolve().is_relative_to(wink) for path in archives + js_libraries):
        raise ValueError("A Wink manifest entry is missing or outside the Wink sysroot")
    switches = [str(path) for path in archives]
    for path in js_libraries:
        switches.extend(("--js-library", str(path)))
    return switches


def verify_runtime(path):
    data = path.read_bytes()
    if any(name in data for name in REJECTED_RUNTIME_NAMES):
        raise ValueError(f"The old directory interface was detected in {path.name}")
    return {
        "bytes": len(data),
        "sha256": hashlib.sha256(data).hexdigest(),
    }


def relink(root, output, cache, compression_threads):
    build = root / "build-blender-gl"
    sysroot = root / "wasm-sysroot"
    sdk = root / "emsdk"
    upstream = sdk / "upstream"
    emscripten = upstream / "emscripten"
    compiler = emscripten / "em++"
    javascript = output / "blender.js"
    wasm = output / "blender.wasm"
    stripped = output / "blender.stripped.wasm"
    compressed = output / "blender.wasm.zst"

    command = cmake_link_command(build, compiler, javascript)
    command.extend(wink_link_inputs(sysroot))
    command.extend([
        "-pthread", "-O1", "-g2", "-sENVIRONMENT=web,worker", "-sEXIT_RUNTIME=0",
        "-sASSERTIONS=1", "-sALLOW_MEMORY_GROWTH=1", "-sINITIAL_MEMORY=1073741824",
        "-sMAXIMUM_MEMORY=4294967296", "-sSTACK_SIZE=16777216",
        "-sDEFAULT_PTHREAD_STACK_SIZE=4194304", "-sPTHREAD_POOL_SIZE=32",
        "-sPTHREAD_POOL_SIZE_STRICT=0", "-sPROXY_TO_PTHREAD=1",
        "-sWASM_BIGINT=1", "-sWASMFS", "-sFORCE_FILESYSTEM=1",
        "-sEXPORTED_FUNCTIONS=_main,_malloc,_free",
        "-sEXPORTED_RUNTIME_METHODS=FS,callMain,ccall,cwrap,ENV,HEAPU8,HEAPU16,HEAPU32,HEAPF32",
        "--use-port=sqlite3", "--use-port=bzip2", "-Wl,--allow-multiple-definition",
        str(sysroot / "lib/libbrotlidec.a"), str(sysroot / "lib/libbrotlicommon.a"),
        str(sysroot / "lib/numpy_inittab.o"), str(sysroot / "lib/libnumpy.a"),
        "-std=c++17", f"-I{emscripten / 'system/lib/wasmfs'}",
        str(checked_provider("provider_backend.cpp")),
        "--js-library", str(checked_provider("provider-fs.js")),
    ])

    path_symbols = ((output, "$OUTPUT"), (root, "$BLENDER_ROOT"), (HERE, "$RELINK_SOURCE"))
    release_command = []
    for argument in command:
        for path, symbol in path_symbols:
            argument = argument.replace(str(path), symbol)
        release_command.append(argument)
    metadata = {"command": release_command, "buildDirectory": "$BLENDER_ROOT/build-blender-gl",
                "firefoxWasmCommit": "bc69aaa5e2c5388bcf93a43b975b490bb940f4c0",
                "providerGitBlobs": PROVIDER_FILES}
    (output / "link-inputs.json").write_text(json.dumps(metadata, indent=2) + "\n")
    subprocess.run(["cp", "-a", "--reflink=auto", str(emscripten / "cache"), str(cache)], check=True)
    environment = {**os.environ, "EM_CONFIG": str(sdk / ".emscripten"), "EM_CACHE": str(cache)}
    print("Linking native Blender with the Firefox-wasm provider", flush=True)
    subprocess.run(command, cwd=build, env=environment, check=True)

    verify_runtime(javascript)
    verify_runtime(wasm)
    print("Removing native debugging sections", flush=True)
    subprocess.run([
        str(upstream / "bin/llvm-objcopy"), "--strip-debug", "--remove-section=name",
        "--remove-section=producers", str(wasm), str(stripped),
    ], check=True)
    print("Compressing independently linked Blender", flush=True)
    subprocess.run([
        "zstd", "--ultra", "-21", f"-T{compression_threads}",
        str(stripped), "-o", str(compressed),
    ], check=True)
    manifest = {
        "blender.js": verify_runtime(javascript),
        "blender.wasm.zst": {
            **verify_runtime(compressed),
            "uncompressedBytes": stripped.stat().st_size,
            "uncompressedSha256": verify_runtime(stripped)["sha256"],
        },
    }
    (output / "native-manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    (output / "engine-manifest.json").write_text(
        json.dumps({"wasmDecodedBytes": manifest["blender.wasm.zst"]["uncompressedBytes"]}) + "\n"
    )
    print(json.dumps(manifest), flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path, help="configured Blender sources, build tree and sysroot")
    parser.add_argument("output", type=Path, help="new directory for the independent release link")
    parser.add_argument("--compression-threads", type=int, default=1)
    args = parser.parse_args()

    root = args.root.resolve(strict=True)
    output = args.output.resolve()
    if output.is_relative_to(root):
        parser.error("choose an output directory outside the configured source and build tree")
    if output.exists():
        parser.error("choose a new output directory")

    # Emscripten uses in-place objcopy, which can require POSIX file metadata.
    # Keep all generated files on a native temporary filesystem until complete.
    with tempfile.TemporaryDirectory(prefix="blender-browser-build-") as temporary:
        temporary = Path(temporary)
        stage = temporary / "native"
        stage.mkdir()
        relink(root, stage, temporary / "cache", args.compression_threads)
        output.mkdir(parents=True, exist_ok=False)
        for name in ("blender.js", "blender.wasm.zst", "engine-manifest.json",
                     "native-manifest.json", "link-inputs.json"):
            shutil.copyfile(stage / name, output / name)


if __name__ == "__main__":
    main()
