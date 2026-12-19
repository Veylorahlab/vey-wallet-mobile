// Copyright (c) 2026, The Veylorah Project
// SPDX-License-Identifier: BSD-3-Clause
package uk.co.veylorah.wallet.core;

/** JNI door to libveycore.so (the Veylorah wallet library behind a JSON interface). */
final class VeyCore {

    static {
        System.loadLibrary("veycore");
    }

    private VeyCore() {}

    private static native byte[] call(byte[] requestUtf8);

    /** Blocking. Takes a JSON request, returns a JSON response. */
    static String call(String requestJson) {
        byte[] out = call(requestJson.getBytes(java.nio.charset.StandardCharsets.UTF_8));
        if (out == null) return "{\"ok\":false,\"error\":\"out of memory\"}";
        return new String(out, java.nio.charset.StandardCharsets.UTF_8);
    }
}
