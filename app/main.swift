// The PA5510N app: a window around the page this folder serves. It starts the server, and can run two copies of the page for a moment so
// that new code takes over without stopping the music. Everything else is in src/, which can be changed while the app is open.
import Cocoa
import WebKit

let info = Bundle.main.infoDictionary ?? [:], args = CommandLine.arguments
// A copy made to be shared (app/share.sh) carries its code and Node inside it, and works from a folder of its own.
let shared = Bundle.main.resourceURL.flatMap { FileManager.default.fileExists(atPath: $0.path + "/app/serve.mjs") ? $0.path : nil }
let own = NSHomeDirectory() + "/Library/Application Support/" + (info["AutoDJData"] as? String ?? "Auto DJ") // the folder keeps its first name, so nobody loses a library
let folder = shared != nil ? own : info["AutoDJFolder"] as? String ?? FileManager.default.currentDirectoryPath
let port = ProcessInfo.processInfo.environment["PORT"] ?? info["AutoDJPort"] as? String ?? "4455", home = "http://localhost:\(port)/"
func option(_ name: String) -> String? { guard let i = args.firstIndex(of: name), i + 1 < args.count else { return nil }; return args[i + 1] }

final class App: NSObject, NSApplicationDelegate, NSWindowDelegate, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
  var window: NSWindow!, live: WKWebView!, standby: WKWebView?, server: Process?, setup: Process?, quitting = false, tested = false, activity: NSObjectProtocol?

  func applicationDidFinishLaunching(_ n: Notification) {
    activity = ProcessInfo.processInfo.beginActivity(options: [.userInitiatedAllowingIdleSystemSleep, .latencyCritical], reason: "Playing music")
    let screen = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
    window = NSWindow(contentRect: screen, styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
    window.title = "PA5510N"; window.appearance = NSAppearance(named: .darkAqua); window.backgroundColor = NSColor(white: 0.11, alpha: 1)
    window.minSize = NSSize(width: 800, height: 520); window.delegate = self; window.isReleasedWhenClosed = false; window.setFrameAutosaveName("main")
    if !unpack() { return NSApp.terminate(nil) }
    menus(); live = page(); show(live); window.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true)
    let start = args.contains("--start") ? "#start" : option("--link").map { "#" + $0 } ?? ""
    ready { self.live.load(URLRequest(url: URL(string: home + start)!)) }
  }

  // MARK: a shared copy
  /// Put the code where it can write its library next to it: the first time, and again when a newer copy of the app is opened.
  func unpack() -> Bool {
    guard let from = shared else { return true }
    let f = FileManager.default, stamp = own + "/.build", build = info["AutoDJBuild"] as? String ?? ""
    if (try? String(contentsOfFile: stamp, encoding: .utf8)) == build { return true }
    do {
      try f.createDirectory(atPath: own + "/stems", withIntermediateDirectories: true)
      for n in ["index.html", "style.css", "package.json", "serve.mjs", "src", "stems/server.mjs", "stems/worker.py", "stems/setup.sh"] {
        if f.fileExists(atPath: own + "/" + n) { try f.removeItem(atPath: own + "/" + n) }; try f.copyItem(atPath: from + "/app/" + n, toPath: own + "/" + n) }
      try build.write(toFile: stamp, atomically: true, encoding: .utf8); return true
    } catch { say("PA5510N couldn't start", error.localizedDescription); return false }
  }
  @objc func vocals() {
    if FileManager.default.fileExists(atPath: own + "/stems/.ready") { return say("Vocal splitting is ready", "Load a song and its vocals, instruments and beats can be mixed separately.") }
    if setup != nil { return say("Still setting up", "PA5510N will tell you when it's done. You can keep playing music.") }
    #if !arch(arm64)
    say("Not available on this Mac", "Vocal splitting needs a Mac with Apple silicon (M1 or newer). Everything else works.")
    #else
    let q = NSAlert(); q.messageText = "Set up vocal splitting?"
    q.informativeText = "This downloads free tools that separate vocals, instruments and beats, and models that find the words (Python, Demucs and Whisper). They take about 2 GB and can take several minutes. Your songs stay on this Mac."
    q.addButton(withTitle: "Download"); q.addButton(withTitle: "Not Now"); if q.runModal() != .alertFirstButtonReturn { return }
    let log = NSHomeDirectory() + "/Library/Logs/AutoDJ-setup.log"; FileManager.default.createFile(atPath: log, contents: nil)
    let p = Process(); p.executableURL = URL(fileURLWithPath: "/bin/sh"); p.arguments = [own + "/stems/setup.sh"]; p.currentDirectoryURL = URL(fileURLWithPath: own + "/stems")
    if let h = FileHandle(forWritingAtPath: log) { p.standardOutput = h; p.standardError = h }
    p.terminationHandler = { t in DispatchQueue.main.async { if self.quitting { return }; self.setup = nil; self.window.title = "PA5510N"
      if t.terminationStatus == 0 { self.say("Vocal splitting is ready", "Load a song again to split it.") } else { self.say("Setup didn't finish", "Check the internet connection and try again. Details are in \(log)") } } }
    do { try p.run(); setup = p; window.title = "PA5510N (setting up vocal splitting…)" } catch { say("Setup couldn't start", error.localizedDescription) }
    #endif
  }

  // MARK: the server
  func answers(_ done: @escaping (Bool) -> Void) {
    var r = URLRequest(url: URL(string: home)!); r.timeoutInterval = 2
    URLSession.shared.dataTask(with: r) { d, _, _ in let ok = d.flatMap { String(data: $0, encoding: .utf8) }?.contains("<title>PA5510N") ?? false; DispatchQueue.main.async { done(ok) } }.resume()
  }
  func ready(_ tries: Int = 0, _ done: @escaping () -> Void) {
    answers { ok in
      if ok { return done() }
      if tries == 0 { self.serve() }
      if tries > 60 { return self.say("PA5510N couldn't start", "Its server didn't answer. Details are in \(NSHomeDirectory())/Library/Logs/AutoDJ.log") }
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { self.ready(tries + 1, done) }
    }
  }
  func serve() {
    let nodes = [shared.map { $0 + "/node" } ?? "", info["AutoDJNode"] as? String ?? "", "/usr/local/bin/node", "/opt/homebrew/bin/node"]
    guard let node = nodes.first(where: { FileManager.default.isExecutableFile(atPath: $0) }) else { return say("PA5510N needs Node", "I couldn't find it on this Mac.") }
    let log = NSHomeDirectory() + "/Library/Logs/AutoDJ.log"; FileManager.default.createFile(atPath: log, contents: nil)
    let p = Process(); p.executableURL = URL(fileURLWithPath: node); p.arguments = ["serve.mjs"]; p.currentDirectoryURL = URL(fileURLWithPath: folder)
    var env = ProcessInfo.processInfo.environment; env["PORT"] = port; env["PATH"] = (env["PATH"] ?? "") + ":/usr/local/bin:/opt/homebrew/bin"; p.environment = env
    if let h = FileHandle(forWritingAtPath: log) { p.standardOutput = h; p.standardError = h }
    p.terminationHandler = { _ in DispatchQueue.main.asyncAfter(deadline: .now() + 1) { if !self.quitting { self.ready {} } } } // it stopped by itself: start it again
    do { try p.run(); server = p } catch { say("PA5510N couldn't start", error.localizedDescription) }
  }

  // MARK: pages
  func page() -> WKWebView {
    let c = WKWebViewConfiguration(); c.mediaTypesRequiringUserActionForPlayback = []; c.userContentController.add(self, name: "app")
    // Keep full speed while the window is covered, hidden or minimised: the music has to go on.
    let p = c.preferences; for (k, v) in [("hiddenPageDOMTimerThrottlingEnabled", false), ("pageVisibilityBasedProcessSuppressionEnabled", false), ("developerExtrasEnabled", true)] as [(String, Bool)] {
      let s = "_set" + k.prefix(1).uppercased() + k.dropFirst() + ":"; if p.responds(to: Selector((s))) { p.setValue(v, forKey: k) } }
    if p.responds(to: Selector(("setInactiveSchedulingPolicy:"))) { p.setValue(2, forKey: "inactiveSchedulingPolicy") }
    let w = WKWebView(frame: .zero, configuration: c); w.navigationDelegate = self; w.uiDelegate = self; w.setValue(false, forKey: "drawsBackground")
    if w.responds(to: Selector(("_setWindowOcclusionDetectionEnabled:"))) { w.setValue(false, forKey: "windowOcclusionDetectionEnabled") }
    return w
  }
  func show(_ w: WKWebView, below: NSView? = nil) {
    guard let v = window.contentView else { return }; w.frame = v.bounds; w.autoresizingMask = [.width, .height]
    if let b = below { v.addSubview(w, positioned: .below, relativeTo: b) } else { v.addSubview(w) }
  }
  func drop(_ w: WKWebView) { w.stopLoading(); w.configuration.userContentController.removeAllScriptMessageHandlers(); w.removeFromSuperview() }

  /// standby: load the new version behind this one. relay: pass a message to the other page. swap: the new page is playing, this one can go. cancel: forget the new page.
  func userContentController(_ u: WKUserContentController, didReceive m: WKScriptMessage) {
    guard let b = m.body as? [String: Any], let kind = b["type"] as? String, let from = m.webView else { return }
    switch kind {
    case "standby": if from === live { if let s = standby { drop(s) }; let w = page(); standby = w; show(w, below: live); w.load(URLRequest(url: URL(string: home + "#standby")!, cachePolicy: .reloadIgnoringLocalCacheData)) }
    case "relay": if let t = from === live ? standby : live, let d = try? JSONSerialization.data(withJSONObject: b["body"] ?? [String: Any]()), let s = String(data: d, encoding: .utf8) { t.evaluateJavaScript("window.dispatchEvent(new CustomEvent('relay', { detail: \(s) })); 1") }
    case "swap": if let s = standby { let old = live!; live = s; standby = nil; drop(old); window.makeFirstResponder(s) }
    case "cancel": if let s = standby { drop(s); standby = nil }
    default: break
    }
  }
  func webViewWebContentProcessDidTerminate(_ w: WKWebView) { if w === standby { drop(w); standby = nil } else { w.load(URLRequest(url: URL(string: home)!)) } }
  func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
    if a.shouldPerformDownload { return decisionHandler(.download) }
    if let u = a.request.url, ["http", "https"].contains(u.scheme), !u.absoluteString.hasPrefix(home) { NSWorkspace.shared.open(u); return decisionHandler(.cancel) }
    decisionHandler(.allow)
  }
  func webView(_ w: WKWebView, didFinish n: WKNavigation!) { if w === live, !tested, let f = option("--test") { tested = true; test(w, f) } }

  // MARK: files and questions
  func webView(_ w: WKWebView, navigationAction: WKNavigationAction, didBecome d: WKDownload) { d.delegate = self }
  func download(_ d: WKDownload, decideDestinationUsing r: URLResponse, suggestedFilename name: String, completionHandler done: @escaping (URL?) -> Void) {
    let p = NSSavePanel(); p.nameFieldStringValue = name; p.beginSheetModal(for: window) { a in
      if a == .OK, let u = p.url { try? FileManager.default.removeItem(at: u); done(u) } else { done(nil) } } // the panel has asked before replacing a file
  }
  func webView(_ w: WKWebView, runOpenPanelWith o: WKOpenPanelParameters, initiatedByFrame f: WKFrameInfo, completionHandler done: @escaping ([URL]?) -> Void) {
    let p = NSOpenPanel(); p.allowsMultipleSelection = o.allowsMultipleSelection; p.canChooseDirectories = o.allowsDirectories; p.canChooseFiles = !o.allowsDirectories
    p.beginSheetModal(for: window) { done($0 == .OK ? p.urls : nil) }
  }
  func say(_ title: String, _ text: String) { let a = NSAlert(); a.messageText = title; a.informativeText = text; a.runModal() }

  // MARK: menus and quitting
  func menus() {
    let bar = NSMenu()
    func add(_ title: String, _ items: [(String, Selector?, String)]) { let m = NSMenu(title: title); for (t, s, k) in items { m.addItem(t == "-" ? .separator() : NSMenuItem(title: t, action: s, keyEquivalent: k)) }; let i = NSMenuItem(); i.submenu = m; bar.addItem(i) }
    add("PA5510N", [("About PA5510N", #selector(NSApplication.orderFrontStandardAboutPanel(_:)), ""), ("-", nil, "")] + (shared == nil ? [] : [("Set Up Vocal Splitting…", #selector(vocals), ""), ("-", nil, "")]) + [("Hide PA5510N", #selector(NSApplication.hide(_:)), "h"), ("Quit PA5510N", #selector(NSApplication.terminate(_:)), "q")])
    add("Edit", [("Undo", Selector(("undo:")), "z"), ("Redo", Selector(("redo:")), "Z"), ("-", nil, ""), ("Cut", #selector(NSText.cut(_:)), "x"), ("Copy", #selector(NSText.copy(_:)), "c"), ("Paste", #selector(NSText.paste(_:)), "v"), ("Select All", #selector(NSText.selectAll(_:)), "a")])
    add("View", [("Load the Latest Version", #selector(latest), "r"), ("Open the App's Folder", #selector(code), ""), ("-", nil, ""), ("Enter Full Screen", #selector(NSWindow.toggleFullScreen(_:)), "f")])
    add("Window", [("Minimize", #selector(NSWindow.performMiniaturize(_:)), "m"), ("Close", #selector(NSWindow.performClose(_:)), "w")]); NSApp.mainMenu = bar
  }
  @objc func latest() { live.evaluateJavaScript("window.dj?.update ? (dj.update(), 1) : 0") { r, _ in if (r as? Int) != 1 { self.live.load(URLRequest(url: URL(string: home)!)) } } }
  @objc func code() { NSWorkspace.shared.open(URL(fileURLWithPath: folder)) }
  func windowShouldClose(_ w: NSWindow) -> Bool { NSApp.terminate(nil); return false }
  func applicationShouldTerminate(_ a: NSApplication) -> NSApplication.TerminateReply {
    if option("--test") != nil { return .terminateNow }; var answered = false
    let end = { (ok: Bool) in if !answered { answered = true; a.reply(toApplicationShouldTerminate: ok) } }
    live.evaluateJavaScript("!!window.dj?.engine.decks.some((d) => d.playing)") { r, _ in
      guard (r as? Bool) == true else { return end(true) }; answered = true
      let q = NSAlert(); q.messageText = "Music is playing"; q.informativeText = "Quit PA5510N and stop the music?"; q.addButton(withTitle: "Keep Playing"); q.addButton(withTitle: "Quit"); a.reply(toApplicationShouldTerminate: q.runModal() == .alertSecondButtonReturn)
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + 3) { end(true) }; return .terminateLater // a page that hangs can't keep the app open
  }
  func applicationWillTerminate(_ n: Notification) { quitting = true; setup?.terminate(); if let s = server, s.isRunning { s.terminate(); s.waitUntilExit() } }
  func applicationShouldHandleReopen(_ a: NSApplication, hasVisibleWindows f: Bool) -> Bool { window.makeKeyAndOrderFront(nil); return true }

  /// For checking the app: run a script in the page, write what it returns to `--out`, and quit.
  func test(_ w: WKWebView, _ file: String) {
    guard let js = try? String(contentsOfFile: file, encoding: .utf8) else { exit(2) }
    w.callAsyncJavaScript(js, arguments: [:], in: nil, in: .page) { r in
      var s = ""; switch r { case .success(let v): s = "\(v)"; case .failure(let e): s = "ERROR \((e as NSError).userInfo)" }
      if let next = option("--then"), file != next { DispatchQueue.main.asyncAfter(deadline: .now() + 2) { self.test(self.live, next) }; return } // the page has been replaced: carry on in the new one
      try? s.write(toFile: option("--out") ?? "/dev/stdout", atomically: true, encoding: .utf8); NSApp.terminate(nil)
    }
  }
}
let app = NSApplication.shared, main = App(); app.delegate = main; app.setActivationPolicy(.regular); app.run()
