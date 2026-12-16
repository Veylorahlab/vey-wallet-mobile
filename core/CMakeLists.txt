# Copyright (c) 2026, The Veylorah Project
# SPDX-License-Identifier: BSD-3-Clause
#
# Built from inside the Veylorah source tree: scripts/integrate-core.sh links
# this directory in as src/veycore and adds it to src/CMakeLists.txt, so the
# bridge is compiled with exactly the flags, dependencies and FCMP++ library of
# the wallet it wraps.

set(VEYCORE_STATIC_DEFAULT OFF)
if(IOS OR CMAKE_SYSTEM_NAME STREQUAL "iOS")
  set(VEYCORE_STATIC_DEFAULT ON)
endif()
option(VEYCORE_STATIC "Build veycore as a static library (iOS)" ${VEYCORE_STATIC_DEFAULT})
option(VEYCORE_BUILD_CLI "Build the veycore-cli test driver" ON)

set(veycore_sources src/veycore.cpp)
if(ANDROID)
  list(APPEND veycore_sources src/veycore_jni.cpp)
endif()

if(VEYCORE_STATIC)
  add_library(veycore STATIC ${veycore_sources})
else()
  add_library(veycore SHARED ${veycore_sources})
endif()

target_include_directories(veycore
  PUBLIC  ${CMAKE_CURRENT_SOURCE_DIR}/include
  PRIVATE ${CMAKE_SOURCE_DIR}/src
          ${CMAKE_SOURCE_DIR}/external/rapidjson/include)
target_link_libraries(veycore PRIVATE wallet_api ${EXTRA_LIBRARIES})
set_target_properties(veycore PROPERTIES
  CXX_VISIBILITY_PRESET hidden
  VISIBILITY_INLINES_HIDDEN ON
  POSITION_INDEPENDENT_CODE ON)

if(ANDROID)
  # Hide every dependency symbol and align for 16 KB page devices.
  target_link_libraries(veycore PRIVATE log)
  target_link_options(veycore PRIVATE
    -static-libstdc++
    -Wl,--exclude-libs,ALL
    -Wl,-z,max-page-size=16384
    -Wl,--gc-sections)
endif()

if(VEYCORE_BUILD_CLI AND NOT ANDROID AND NOT VEYCORE_STATIC)
  add_executable(veycore-cli test/veycore_cli.cpp)
  target_include_directories(veycore-cli PRIVATE ${CMAKE_CURRENT_SOURCE_DIR}/include)
  target_link_libraries(veycore-cli PRIVATE veycore)
endif()
