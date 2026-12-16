/* Copyright (c) 2026, The Veylorah Project
 * SPDX-License-Identifier: BSD-3-Clause
 *
 * veycore: a small C ABI in front of the Veylorah wallet library.
 *
 * One call, JSON in, JSON out. Every platform (Android JNI, iOS, the desktop
 * test driver) uses exactly this surface, so the wallet logic is tested once.
 *
 * Request:  {"cmd":"<name>", ...arguments}
 * Response: {"ok":true, ...result} or {"ok":false,"error":"<message>"}
 *
 * Amounts are decimal strings of atomic units (1 VEY = 10^12 atomic units).
 * The call blocks; run it off the UI thread. It is safe to call from several
 * threads, commands are serialised internally except "status" and "cancel".
 */
#ifndef VEYCORE_H
#define VEYCORE_H

#ifdef __cplusplus
extern "C" {
#endif

#if defined(_WIN32)
#define VEYCORE_EXPORT __declspec(dllexport)
#else
#define VEYCORE_EXPORT __attribute__((visibility("default")))
#endif

/* Returns a heap string owned by the caller; release with veycore_free.
 * NULL only when memory is exhausted. */
VEYCORE_EXPORT char *veycore_call(const char *request_json);
VEYCORE_EXPORT void veycore_free(char *response);

#ifdef __cplusplus
}
#endif
#endif
