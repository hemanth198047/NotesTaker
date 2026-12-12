// Siri and Shortcuts (J05): adds a small Swift file to the iPhone app that offers three App Shortcuts, so "Hey Siri, new note in Notecary"
// and the Shortcuts app work without any setup. Each one opens the app on a notecary:// link, which the app already understands.
// Written, not compiled on a Mac yet: the first iOS build (EAS or Xcode) is the real test.
const { withDangerousMod, withXcodeProject, IOSConfig } = require('expo/config-plugins');
const fs = require('fs'); const path = require('path');

const SWIFT = `import AppIntents
import UIKit

@available(iOS 16.0, *)
struct NotecaryNewNoteIntent: AppIntent {
  static var title: LocalizedStringResource = "New note"
  static var description = IntentDescription("Start a new note in Notecary.")
  static var openAppWhenRun: Bool = true
  @MainActor func perform() async throws -> some IntentResult {
    if let url = URL(string: "notecary://new") { await UIApplication.shared.open(url) }
    return .result()
  }
}

@available(iOS 16.0, *)
struct NotecarySearchIntent: AppIntent {
  static var title: LocalizedStringResource = "Search notes"
  static var description = IntentDescription("Open Notecary on the search box.")
  static var openAppWhenRun: Bool = true
  @MainActor func perform() async throws -> some IntentResult {
    if let url = URL(string: "notecary://search") { await UIApplication.shared.open(url) }
    return .result()
  }
}

@available(iOS 16.0, *)
struct NotecaryTasksIntent: AppIntent {
  static var title: LocalizedStringResource = "Show my tasks"
  static var description = IntentDescription("Open the task list in Notecary.")
  static var openAppWhenRun: Bool = true
  @MainActor func perform() async throws -> some IntentResult {
    if let url = URL(string: "notecary://tasks") { await UIApplication.shared.open(url) }
    return .result()
  }
}

@available(iOS 16.4, *)
struct NotecaryShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(intent: NotecaryNewNoteIntent(), phrases: ["New note in \\(.applicationName)", "Start a note in \\(.applicationName)"], shortTitle: "New note", systemImageName: "square.and.pencil")
    AppShortcut(intent: NotecarySearchIntent(), phrases: ["Search \\(.applicationName)", "Search my notes in \\(.applicationName)"], shortTitle: "Search notes", systemImageName: "magnifyingglass")
    AppShortcut(intent: NotecaryTasksIntent(), phrases: ["My tasks in \\(.applicationName)", "Show tasks in \\(.applicationName)"], shortTitle: "Tasks", systemImageName: "checklist")
  }
}
`;
const FILE = 'NotecaryShortcuts.swift';
module.exports = function withAppShortcuts(config) {
  config = withDangerousMod(config, ['ios', (c) => {
    const dir = path.join(c.modRequest.platformProjectRoot, c.modRequest.projectName); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, FILE), SWIFT); return c;
  }]);
  return withXcodeProject(config, (c) => {
    const name = c.modRequest.projectName; const project = c.modResults;
    if (!project.hasFile(`${name}/${FILE}`)) IOSConfig.XcodeUtils.addBuildSourceFileToGroup({ filepath: `${name}/${FILE}`, groupName: name, project, isBuildFile: true, verbose: false });
    return c;
  });
};
module.exports.SWIFT = SWIFT;
