#!/usr/bin/env bash
# Copyright (c) 2026, The Veylorah Project
# SPDX-License-Identifier: BSD-3-Clause
#
# Fetches the pinned Veylorah source (scripts/core-version.txt) shallowly into
# $WORK/veylorah and links the veycore bridge into it. Prints the tree path.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK="${WORK:-$HERE/.work}"
REV="$(tr -d '[:space:]' < "$HERE/scripts/core-version.txt")"
SRC="$WORK/veylorah"
if [ ! -d "$SRC/.git" ]; then
  mkdir -p "$SRC"
  git -C "$SRC" init -q
  git -C "$SRC" remote add origin "${VEYLORAH_SOURCE_URL:-https://github.com/Veylorahlab/veylorah}"
  git -C "$SRC" fetch -q --depth 1 origin "$REV"
  git -C "$SRC" checkout -q FETCH_HEAD
  git -C "$SRC" submodule update --init --recursive --depth 1 -q
fi
"$HERE/scripts/integrate-core.sh" "$SRC" >&2
echo "$SRC"
