// swift-tools-version: 5.9
import PackageDescription

// The wallet library is linked as a prebuilt static XCFramework. Build it with
// scripts/build-core-ios.sh (CI does this); it is not committed to the repository.
let package = Package(
    name: "VeyCorePlugin",
    platforms: [.iOS(.v15)],
    products: [
        .library(
            name: "VeyCorePlugin",
            targets: ["VeyCorePlugin"])
    ],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", from: "8.0.0")
    ],
    targets: [
        .binaryTarget(
            name: "veycore",
            path: "ios/Frameworks/veycore.xcframework"),
        .target(
            name: "VeyCorePlugin",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-swift-pm"),
                .product(name: "Cordova", package: "capacitor-swift-pm"),
                "veycore"
            ],
            path: "ios/Sources/VeyCorePlugin",
            linkerSettings: [
                .linkedLibrary("c++"),
                .linkedLibrary("z"),
                .linkedLibrary("resolv"),
                .linkedFramework("Security"),
                .linkedFramework("SystemConfiguration"),
                .linkedFramework("CoreFoundation")
            ])
    ]
)
