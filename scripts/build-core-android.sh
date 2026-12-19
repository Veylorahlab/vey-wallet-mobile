#!/usr/bin/env bash
# Copyright (c) 2026, The Veylorah Project
# SPDX-License-Identifier: BSD-3-Clause
#
# Cross-compiles libveycore.so for Android (default arm64-v8a) using the
# dependency system shipped in the Veylorah source tree, and installs it into the
# plugin's jniLibs. Needs: cmake, ninja, rust with the Android target, curl, unzip.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ABI="${1:-arm64-v8a}"
case "$ABI" in
  arm64-v8a) HOST=aarch64-linux-android; RUST_TARGET=aarch64-linux-android; CLANG=aarch64-linux-android21-clang ;;
  *) echo "unsupported ABI $ABI" >&2; exit 1 ;;
esac
SRC="$("$HERE/scripts/fetch-core-source.sh")"
JOBS="${JOBS:-$(nproc)}"

rustup target add "$RUST_TARGET"
make -C "$SRC/contrib/depends" HOST="$HOST" -j"$JOBS"
PREFIX="$SRC/contrib/depends/$HOST"
NDKBIN="$SRC/contrib/depends/$HOST/native/bin"
[ -d "$NDKBIN" ] || NDKBIN="$(dirname "$(find "$SRC/contrib/depends" -name "$CLANG" -print -quit)")"
export CARGO_TARGET_AARCH64_LINUX_ANDROID_LINKER="$NDKBIN/$CLANG"
export CC_aarch64_linux_android="$NDKBIN/$CLANG"
export AR_aarch64_linux_android="$NDKBIN/llvm-ar"

cmake -S "$SRC" -B "$SRC/build-android" -G Ninja \
  -DCMAKE_TOOLCHAIN_FILE="$PREFIX/share/toolchain.cmake" \
  -DCMAKE_BUILD_TYPE=Release -DSTATIC=ON -DBUILD_TESTS=OFF -DBUILD_DOCUMENTATION=OFF \
  -DUSE_DEVICE_TREZOR=OFF -DVEYCORE_BUILD_CLI=OFF -DBUILD_TAG=android-armv8
cmake --build "$SRC/build-android" --target veycore -j"$JOBS"

OUT="$HERE/plugins/vey-core/android/src/main/jniLibs/$ABI"
mkdir -p "$OUT"
cp "$(find "$SRC/build-android" -name libveycore.so -print -quit)" "$OUT/"
"$NDKBIN/llvm-strip" --strip-unneeded "$OUT/libveycore.so"
ls -l "$OUT/libveycore.so"
