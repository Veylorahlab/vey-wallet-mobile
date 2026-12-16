#!/usr/bin/env bash
# Copyright (c) 2026, The Veylorah Project
# SPDX-License-Identifier: BSD-3-Clause
#
# Builds the veycore static library for iOS (device and simulator, arm64) and
# packs it into plugins/vey-core/ios/Frameworks/veycore.xcframework. macOS only.
# Dependency versions and hashes are the ones pinned by the Veylorah source tree.
#
#   scripts/build-core-ios.sh [device] [simulator]
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WORK="${WORK:-$HERE/.work}"
SLICES=("$@"); [ ${#SLICES[@]} -gt 0 ] || SLICES=(device simulator)
MIN_IOS=15.0
JOBS="${JOBS:-$(sysctl -n hw.ncpu)}"
DL="$WORK/dl"; mkdir -p "$DL"

fetch() { # url sha256 file
  [ -f "$DL/$3" ] || curl -fsSL -o "$DL/$3" "$1"
  echo "$2  $DL/$3" | shasum -a 256 -c - >&2
}
ZMQ_V=4.3.5; BOOST_V=1.91.0-1; OPENSSL_V=3.5.8; SODIUM_V=1.0.18; UNBOUND_V=1.25.2
fetch "https://github.com/boostorg/boost/releases/download/boost-$BOOST_V/boost-$BOOST_V-b2-nodocs.tar.gz" b5a3d1490118e012f8b12688240d981bcdfcd009fd35bc70d120fbc907df4f7c boost.tgz
fetch "https://github.com/openssl/openssl/releases/download/openssl-$OPENSSL_V/openssl-$OPENSSL_V.tar.gz" a8f84a39918ec6415ce765d9b429d313ba97b8143169c172e734b9514464f5b2 openssl.tgz
fetch "https://github.com/jedisct1/libsodium/releases/download/$SODIUM_V-RELEASE/libsodium-$SODIUM_V.tar.gz" 6f504490b342a4f8a4c4a02fc9b866cbef8622d5df4e5452b46be121e46636c1 sodium.tgz
fetch "https://github.com/zeromq/libzmq/releases/download/v$ZMQ_V/zeromq-$ZMQ_V.tar.gz" 6653ef5910f17954861fe72332e68b03ca6e4d9c7160eb3a8de5a5a913bfab43 zeromq.tgz
fetch "https://www.nlnetlabs.nl/downloads/unbound/unbound-$UNBOUND_V.tar.gz" 0d92275c703d5f5f8baba3dab22117dd8c29b495588a5c229768ed6581566600 unbound.tgz

SRC="$("$HERE/scripts/fetch-core-source.sh")"
# The tree's legacy iOS toolchain include predates CMake's own iOS support; use the latter.
if ! grep -q 'NOT CMAKE_SYSTEM_NAME STREQUAL "iOS"' "$SRC/CMakeLists.txt"; then
  sed -i.bak 's/^if (IOS)$/if (IOS AND NOT CMAKE_SYSTEM_NAME STREQUAL "iOS")/' "$SRC/CMakeLists.txt"
fi

# The block miner reads Mac power-source state through IOKit, which iOS does not have; a phone wallet
# never mines, so drop those includes and take the existing "iOS" branch of that code.
MINER="$SRC/src/cryptonote_basic/miner.cpp"
sed -i.bak -e '/#include <IOKit\//d' -e 's/#if TARGET_OS_MAC \&\& (/#if TARGET_OS_MAC \&\& !TARGET_OS_IPHONE \&\& (/' "$MINER"

build_slice() {
  local slice="$1" sdk plat
  if [ "$slice" = device ]; then sdk=iphoneos; plat="-miphoneos-version-min=$MIN_IOS"
  else sdk=iphonesimulator; plat="-mios-simulator-version-min=$MIN_IOS"; fi
  local SYSROOT; SYSROOT="$(xcrun --sdk $sdk --show-sdk-path)"
  local P="$WORK/ios-$slice"; mkdir -p "$P"
  local TARGET="arm64-apple-ios$MIN_IOS"; [ "$slice" = simulator ] && TARGET="arm64-apple-ios$MIN_IOS-simulator"
  local CC="xcrun --sdk $sdk clang -target $TARGET"
  local CXX="xcrun --sdk $sdk clang++ -target $TARGET"
  local CF="-arch arm64 -isysroot $SYSROOT $plat -O2 -fPIC"

  if [ ! -f "$P/lib/libssl.a" ]; then
    rm -rf "$P/b-openssl"; mkdir "$P/b-openssl"; tar -xzf "$DL/openssl.tgz" -C "$P/b-openssl" --strip-components=1
    ( cd "$P/b-openssl"
      CC="$CC" CFLAGS="$CF" ./Configure darwin64-arm64-cc no-shared no-apps no-tests no-dso no-async \
        no-ui-console --prefix="$P" --openssldir="$P/etc"
      make -j"$JOBS" build_libs && make install_dev )
  fi
  if [ ! -f "$P/lib/libsodium.a" ]; then
    rm -rf "$P/b-sodium"; mkdir "$P/b-sodium"; tar -xzf "$DL/sodium.tgz" -C "$P/b-sodium" --strip-components=1
    ( cd "$P/b-sodium"
      ./configure --host=aarch64-apple-darwin --disable-shared --enable-static --prefix="$P" \
        CC="$CC" CFLAGS="$CF" LDFLAGS="-arch arm64 -isysroot $SYSROOT"
      make -j"$JOBS" && make install )
  fi
  if [ ! -f "$P/lib/libunbound.a" ]; then
    rm -rf "$P/b-unbound"; mkdir "$P/b-unbound"; tar -xzf "$DL/unbound.tgz" -C "$P/b-unbound" --strip-components=1
    ( cd "$P/b-unbound"
      ./configure --host=aarch64-apple-darwin --disable-shared --enable-static --without-pyunbound \
        --with-libexpat="$SYSROOT/usr" --with-ssl="$P" --with-libevent=no --without-pythonmodule --disable-flto \
        --with-pthreads --with-libunbound-only --prefix="$P" \
        CC="$CC" CFLAGS="$CF" LDFLAGS="-arch arm64 -isysroot $SYSROOT"
      make -j"$JOBS" && make install )
  fi
  if [ ! -f "$P/lib/libzmq.a" ]; then
    rm -rf "$P/b-zmq"; mkdir "$P/b-zmq"; tar -xzf "$DL/zeromq.tgz" -C "$P/b-zmq" --strip-components=1
    ( cd "$P/b-zmq"
      ./configure --host=aarch64-apple-darwin --without-documentation --disable-shared --enable-static \
        --without-libsodium --disable-curve --disable-Werror --prefix="$P" \
        CC="$CC" CXX="$CXX" CFLAGS="$CF" CXXFLAGS="$CF -std=c++17" LDFLAGS="-arch arm64 -isysroot $SYSROOT"
      make -j"$JOBS" && make install )
  fi
  if [ ! -f "$P/lib/libboost_system.a" ] && [ ! -f "$P/lib/libboost_thread.a" ]; then
    rm -rf "$P/b-boost"; mkdir "$P/b-boost"; tar -xzf "$DL/boost.tgz" -C "$P/b-boost" --strip-components=1
    ( cd "$P/b-boost"
      ./bootstrap.sh --with-toolset=clang --without-icu --with-libraries=chrono,filesystem,program_options,thread,test,serialization
      echo "using clang : ios : xcrun --sdk $sdk clang++ : <cxxflags>\"-target $TARGET $CF -std=c++17\" <linkflags>\"-target $TARGET -arch arm64 -isysroot $SYSROOT\" <archiver>\"$(xcrun --sdk $sdk -f ar)\" <ranlib>\"$(xcrun --sdk $sdk -f ranlib)\" ;" > user-config.jam
      ./b2 -d1 -j"$JOBS" --user-config=user-config.jam --prefix="$P" --layout=system toolset=clang-ios \
        target-os=iphone architecture=arm address-model=64 threading=multi link=static runtime-link=static \
        variant=release -sNO_BZIP2=1 -sNO_ZLIB=1 install )
  fi

  local B="$SRC/build-ios-$slice"
  export PKG_CONFIG_LIBDIR="$P/lib/pkgconfig" PKG_CONFIG_PATH="$P/lib/pkgconfig"
  cmake -S "$SRC" -B "$B" -G Ninja \
    -DCMAKE_SYSTEM_NAME=iOS -DCMAKE_OSX_SYSROOT="$sdk" -DCMAKE_OSX_ARCHITECTURES=arm64 \
    -DCMAKE_OSX_DEPLOYMENT_TARGET="$MIN_IOS" -DCMAKE_BUILD_TYPE=Release -DSTATIC=ON \
    -DCMAKE_FIND_ROOT_PATH="$P" -DCMAKE_PREFIX_PATH="$P" -DOPENSSL_ROOT_DIR="$P" -DOPENSSL_USE_STATIC_LIBS=ON \
    -DBoost_DIR="$P/lib/cmake/Boost-${BOOST_V%-*}" -DBoost_USE_STATIC_LIBS=ON \
    -DSodium_LIBRARY="$P/lib/libsodium.a" -DSodium_INCLUDE_DIR="$P/include" \
    -DUNBOUND_LIBRARIES="$P/lib/libunbound.a" -DUNBOUND_INCLUDE_DIR="$P/include" \
    -DBUILD_TESTS=OFF -DBUILD_DOCUMENTATION=OFF -DUSE_DEVICE_TREZOR=OFF -DUSE_READLINE=OFF -DVEYCORE_BUILD_CLI=OFF
  cmake --build "$B" --target veycore -j"$JOBS"

  # One self-contained archive per slice: veycore plus every static library it needs.
  local libs=(); while IFS= read -r f; do libs+=("$f"); done < <(find "$B" -name '*.a' ! -path '*/CMakeFiles/*' | sort)
  libs+=("$P"/lib/libssl.a "$P"/lib/libcrypto.a "$P"/lib/libsodium.a "$P"/lib/libunbound.a "$P"/lib/libzmq.a "$P"/lib/libboost_*.a)
  mkdir -p "$WORK/out-$slice"
  xcrun libtool -static -o "$WORK/out-$slice/libveycore_all.a" "${libs[@]}"
  mkdir -p "$WORK/out-$slice/Headers"; cp "$HERE/core/include/veycore.h" "$WORK/out-$slice/Headers/"
  cat > "$WORK/out-$slice/Headers/module.modulemap" <<M
module veycore { header "veycore.h" export * }
M
}

ARGS=()
for s in "${SLICES[@]}"; do
  build_slice "$s"
  ARGS+=(-library "$WORK/out-$s/libveycore_all.a" -headers "$WORK/out-$s/Headers")
done
OUT="$HERE/plugins/vey-core/ios/Frameworks/veycore.xcframework"
rm -rf "$OUT"; mkdir -p "$(dirname "$OUT")"
xcodebuild -create-xcframework "${ARGS[@]}" -output "$OUT"
echo "built $OUT"
