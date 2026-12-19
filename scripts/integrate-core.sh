#!/usr/bin/env bash
# Copyright (c) 2026, The Veylorah Project
# SPDX-License-Identifier: BSD-3-Clause
#
# Links core/ into a Veylorah source tree as src/veycore and registers it with
# the tree's CMake build. Idempotent. The Veylorah sources are not modified
# beyond the one added line in src/CMakeLists.txt.
#
#   scripts/integrate-core.sh /path/to/veylorah
set -euo pipefail

SRC="${1:?usage: integrate-core.sh <veylorah source dir>}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

[ -f "$SRC/src/wallet/api/wallet2_api.h" ] || { echo "not a Veylorah source tree: $SRC" >&2; exit 1; }

ln -sfn "$HERE/core" "$SRC/src/veycore"
if ! grep -q '^add_subdirectory(veycore)$' "$SRC/src/CMakeLists.txt"; then
  printf '\nadd_subdirectory(veycore)\n' >> "$SRC/src/CMakeLists.txt"
fi
echo "veycore linked into $SRC/src/veycore"
