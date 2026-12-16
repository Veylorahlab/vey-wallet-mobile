// Copyright (c) 2026, The Veylorah Project
// SPDX-License-Identifier: BSD-3-Clause
package uk.co.veylorah.wallet.core;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Passes JSON requests from the web layer to the wallet library.
 * Wallet work runs on its own threads so the UI never blocks.
 */
@CapacitorPlugin(name = "VeyCore")
public class VeyCorePlugin extends Plugin {

    private final ExecutorService work = Executors.newSingleThreadExecutor();
    // "status" is answered while a long command (building a transaction) is running.
    private final ExecutorService status = Executors.newSingleThreadExecutor();

    @PluginMethod
    public void call(final PluginCall call) {
        final String request = call.getString("request");
        if (request == null) {
            call.reject("missing request");
            return;
        }
        ExecutorService queue = request.contains("\"cmd\":\"status\"") ? status : work;
        queue.execute(() -> {
            try {
                JSObject out = new JSObject();
                out.put("response", VeyCore.call(request));
                call.resolve(out);
            } catch (Throwable t) {
                call.reject("wallet library error: " + t.getClass().getSimpleName());
            }
        });
    }

    @PluginMethod
    public void walletDir(PluginCall call) {
        // noBackupFilesDir is excluded from cloud backup and device transfer.
        File dir = new File(getContext().getNoBackupFilesDir(), "wallets");
        if (!dir.isDirectory() && !dir.mkdirs()) {
            call.reject("cannot create the wallet directory");
            return;
        }
        JSObject out = new JSObject();
        out.put("path", dir.getAbsolutePath());
        call.resolve(out);
    }

    @Override
    protected void handleOnDestroy() {
        work.shutdown();
        status.shutdown();
    }
}
