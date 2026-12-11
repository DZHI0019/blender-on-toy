#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
set -euo pipefail

if (( $# != 2 )); then
  printf 'Usage: %s <zstd-1.5.6.tar.gz> <emsdk-directory>\n' "$0" >&2
  exit 2
fi

base=$(cd "$(dirname "$0")" && pwd)
archive=$(realpath "$1")
emsdk=$(realpath "$2")
destination="$base/dist"
mkdir -p "$destination" "$base/input"
printf '8c29e06cf42aacc1eafc4077ae2ec6c6fcb96a626157e0593d5e82a34fd403c1  %s\n' "$archive" | sha256sum --check --status
tar -xf "$archive" -C "$base/input"

src="$base/input/zstd-1.5.6"
(
  cd "$src/build/single_file_libs"
  bash ./create_single_file_decoder.sh
)

# Use the pinned SDK already installed for this build.
export EMSDK_QUIET=1
set +u
source "$emsdk/emsdk_env.sh" >/dev/null
set -u
emcc "$src/build/single_file_libs/zstddeclib.c" \
  -Oz --no-entry -sMODULARIZE=1 -sEXPORT_ES6=1 -sSINGLE_FILE=1 \
  -sENVIRONMENT=web -sALLOW_MEMORY_GROWTH=1 -sFILESYSTEM=0 \
  -sASSERTIONS=0 -sMALLOC=emmalloc \
  -sEXPORTED_FUNCTIONS=_malloc,_free,_ZSTD_decompress,_ZSTD_isError \
  -sEXPORTED_RUNTIME_METHODS=HEAPU8 \
  -o "$destination/zstd-module.js"
cp "$src/LICENSE" "$destination/Zstandard-BSD-3-Clause.txt"
sha256sum "$destination/zstd-module.js" "$destination/Zstandard-BSD-3-Clause.txt"
