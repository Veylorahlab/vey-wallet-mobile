// Copyright (c) 2026, The Veylorah Project
// SPDX-License-Identifier: BSD-3-Clause

import Capacitor
import Foundation
import veycore

/// Passes JSON requests from the web layer to the wallet library.
/// Wallet work runs on its own queues so the UI never blocks.
@objc(VeyCorePlugin)
public class VeyCorePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "VeyCorePlugin"
    public let jsName = "VeyCore"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "call", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "walletDir", returnType: CAPPluginReturnPromise)
    ]

    private let work = DispatchQueue(label: "uk.co.veylorah.wallet.core", qos: .userInitiated)
    private let status = DispatchQueue(label: "uk.co.veylorah.wallet.core.status", qos: .userInitiated)

    @objc func call(_ call: CAPPluginCall) {
        guard let request = call.getString("request") else {
            call.reject("missing request")
            return
        }
        // "status" is answered while a long command (building a transaction) is running.
        let queue = request.contains("\"cmd\":\"status\"") ? status : work
        queue.async {
            guard let raw = veycore_call(request) else {
                call.reject("out of memory")
                return
            }
            let response = String(cString: raw)
            veycore_free(raw)
            call.resolve(["response": response])
        }
    }

    @objc func walletDir(_ call: CAPPluginCall) {
        do {
            let fm = FileManager.default
            var dir = try fm.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
                .appendingPathComponent("wallets", isDirectory: true)
            try fm.createDirectory(at: dir, withIntermediateDirectories: true,
                                   attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
            // Wallet files stay on this device: no iCloud or iTunes backup.
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try dir.setResourceValues(values)
            call.resolve(["path": dir.path])
        } catch {
            call.reject("cannot create the wallet directory: \(error.localizedDescription)")
        }
    }
}
