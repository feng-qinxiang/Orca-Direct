import AppKit
import Darwin
import Foundation

// The running Direct app hands us its validated sibling bundle, then closes all its windows.
let args = CommandLine.arguments
guard args.count == 4, let pid = pid_t(args[1]), pid > 1 else { exit(1) }
let current = URL(fileURLWithPath: args[2]).standardizedFileURL
let replacement = URL(fileURLWithPath: args[3]).standardizedFileURL
let stage = replacement.deletingLastPathComponent()
let ownPath = URL(fileURLWithPath: args[0]).standardizedFileURL
let name = "Orca Direct.app"
let id = "dev.orca.direct"
guard current.lastPathComponent == name, replacement.lastPathComponent == name,
      stage.lastPathComponent.hasPrefix(".orca-direct-update-"),
      stage.deletingLastPathComponent().path == current.deletingLastPathComponent().path,
      ownPath.path == current.appendingPathComponent("Contents/Resources/bin/direct-update").path,
      current.resolvingSymlinksInPath().path == current.path,
      replacement.resolvingSymlinksInPath().path == replacement.path,
      Bundle(url: current)?.bundleIdentifier == id,
      Bundle(url: replacement)?.bundleIdentifier == id else { exit(1) }

FileHandle.standardOutput.write(Data([1]))
for _ in 0..<600 {
    if kill(pid, 0) == -1 && errno == ESRCH { break }
    usleep(100_000)
}
guard kill(pid, 0) == -1, errno == ESRCH,
      !NSRunningApplication.runningApplications(withBundleIdentifier: id).contains(where: {
          $0.processIdentifier != pid && !$0.isTerminated && $0.bundleURL?.standardizedFileURL.path == current.path
      }) else { exit(1) }

func swap() -> Bool {
    renamex_np(current.path, replacement.path, UInt32(RENAME_SWAP)) == 0
}

func launch() -> Bool {
    let launcher = Process()
    launcher.executableURL = URL(fileURLWithPath: "/usr/bin/open")
    launcher.standardOutput = FileHandle.nullDevice
    launcher.arguments = [current.path]
    do {
        try launcher.run()
        launcher.waitUntilExit()
        return launcher.terminationStatus == 0
    } catch { return false }
}

if !swap() {
    _ = launch()
    exit(1)
}
if !launch() {
    if swap() { _ = launch() }
    exit(1)
}
try? FileManager.default.removeItem(at: replacement)
_ = rmdir(stage.path)
