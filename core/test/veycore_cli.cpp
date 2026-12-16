// Copyright (c) 2026, The Veylorah Project
// SPDX-License-Identifier: BSD-3-Clause
//
// Line driver for the end-to-end tests: one JSON request per line on stdin,
// one JSON response per line on stdout. It goes through the same veycore_call
// entry point as the Android and iOS apps.

#include <iostream>
#include <string>

#include "veycore.h"

int main() {
  std::ios::sync_with_stdio(false);
  std::string line;
  while (std::getline(std::cin, line)) {
    if (line.empty()) continue;
    char *res = veycore_call(line.c_str());
    std::cout << (res ? res : "{\"ok\":false,\"error\":\"out of memory\"}") << std::endl;
    veycore_free(res);
  }
  return 0;
}
