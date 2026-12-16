// Copyright (c) 2026, The Veylorah Project
// SPDX-License-Identifier: BSD-3-Clause
//
// Android entry point: uk.co.veylorah.wallet.core.VeyCore.call(byte[]) -> byte[]
// Requests and responses cross as UTF-8 bytes; JNI strings use a modified
// UTF-8 that cannot carry every character a label or note may contain.

#include <jni.h>

#include <cstring>
#include <string>

#include "veycore.h"

extern "C" JNIEXPORT jbyteArray JNICALL
Java_uk_co_veylorah_wallet_core_VeyCore_call(JNIEnv *env, jclass, jbyteArray request) {
  std::string req;
  if (request) {
    const jsize n = env->GetArrayLength(request);
    req.resize(static_cast<size_t>(n));
    if (n > 0) env->GetByteArrayRegion(request, 0, n, reinterpret_cast<jbyte *>(&req[0]));
  }
  char *res = veycore_call(req.c_str());
  const char *text = res ? res : "{\"ok\":false,\"error\":\"out of memory\"}";
  const jsize len = static_cast<jsize>(std::strlen(text));
  jbyteArray out = env->NewByteArray(len);
  if (out) env->SetByteArrayRegion(out, 0, len, reinterpret_cast<const jbyte *>(text));
  veycore_free(res);
  return out;
}
