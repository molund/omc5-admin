// The check-in widget's push, following it until it's live, and its refresh from main. The work is the app's own JavaScript (src/lib/widgetPush.js), run here in JavaScriptCore; this gives it
// the widget's token, from the Keychain, and a way to reach api.github.com, and keeps what it returns with the widget.
final class LeashLogPush: @unchecked Sendable {
  // the widgets' names in app.json. The first has everything they show; the others get a copy of their part of it
  private static let checkIn = "CheckIn"
  private static let companions = ["SpanProgress"]
  // as src/platform/secrets.native.js saves it, through expo-secure-store
  private static let tokenService = "leash-log-widget:no-auth"
  private static let tokenAccount = "github-token-widget"
  // iOS gives a widget's button about half a minute, and there's nothing to see while a refresh runs
  private static let pushLimit: TimeInterval = 25
  private static let refreshLimit: TimeInterval = 10

  private let lock = NSLock()
  private var continuation: CheckedContinuation<String?, Never>?
  private var over = false
  private var context: JSContext?

  /// Pushes the check-in in this entry of the widget's timeline, and keeps the outcome in it.
  static func run(source: String, entryIndex: Int) async {
    let key = "__expo_widgets_\(source)_timeline"
    guard let entry = entries(key, entryIndex)?[entryIndex],
          let props = entry["props"] as? [String: Any],
          let data = try? JSONSerialization.data(withJSONObject: props),
          let json = String(data: data, encoding: .utf8) else {
      return
    }

    let answer = await LeashLogPush().call("run", props: json, token: token(), limit: pushLimit)
    var change: [String: Any] = ["pushing": 0, "failed": "No answer, check app"]
    if let answer,
       let answerData = answer.data(using: .utf8),
       let parsed = (try? JSONSerialization.jsonObject(with: answerData)) as? [String: Any] {
      change = parsed
    }

    // read again: the app may have shown something new on it meanwhile
    guard var timeline = entries(key, entryIndex) else { return }
    let current = timeline[entryIndex]["props"] as? [String: Any] ?? [:]
    timeline[entryIndex]["props"] = current.merging(change) { _, new in new }
    WidgetsStorage.set(timeline, forKey: key)
    share(timeline[entryIndex], shownBy: source)
  }

  /// Gives the check-in widget's companions their part of its props (src/lib/glance.js), and has iOS load the widgets again, all but
  /// the one that's being loaded.
  private static func share(_ entry: [String: Any], shownBy source: String, companionsToo: Bool = true) {
    if companionsToo, let props = entry["props"] as? [String: Any], let glance = props["glance"] as? [String: Any] {
      for name in companions {
        let key = "__expo_widgets_\(name)_timeline"
        // turned the way the last tap on it left it
        let turned: Any = (entries(key, 0)?[0]["props"] as? [String: Any])?["fromArrival"] ?? false
        var own = entry
        own["props"] = glance.merging(["fromArrival": turned]) { _, new in new }
        WidgetsStorage.set([own], forKey: key)
      }
    }
    for name in [checkIn] + (companionsToo ? companions : []) where name != source {
      WidgetCenter.shared.reloadTimelines(ofKind: name)
    }
  }

  /// Catches the widgets up with main, whichever of them (`source`) iOS is loading. What was done on it meanwhile wins: then this one is dropped, and the next one does it.
  /// `doing` is "refresh", or "track" to see how the last push is going.
  static func refresh(source: String, doing: String = "refresh") async {
    let key = "__expo_widgets_\(checkIn)_timeline"
    guard let before = entries(key, 0)?[0]["props"] as? [String: Any],
          let data = try? JSONSerialization.data(withJSONObject: before),
          let json = String(data: data, encoding: .utf8),
          let answer = await LeashLogPush().call(doing, props: json, token: doing == "track" ? token() : "", limit: refreshLimit),
          let answerData = answer.data(using: .utf8),
          let change = (try? JSONSerialization.jsonObject(with: answerData)) as? [String: Any],
          !change.isEmpty,
          var timeline = entries(key, 0),
          let current = timeline[0]["props"] as? [String: Any],
          NSDictionary(dictionary: current).isEqual(to: before) else {
      return
    }
    let after = current.merging(change) { _, new in new }
    guard !NSDictionary(dictionary: after).isEqual(to: before) else { return }
    timeline[0]["props"] = after
    WidgetsStorage.set(timeline, forKey: key)
    let glance = (before["glance"] as? [String: Any]).map { NSDictionary(dictionary: $0) }
    share(timeline[0], shownBy: source, companionsToo: glance?.isEqual(to: after["glance"] as? [String: Any] ?? [:]) != true)
  }

  /// Whether a push is on its way to the site.
  static var isTracking: Bool {
    let props = entries("__expo_widgets_\(checkIn)_timeline", 0)?[0]["props"] as? [String: Any]
    return (props?["tracking"] as? String ?? "") != ""
  }

  private static func entries(_ key: String, _ index: Int) -> [[String: Any]]? {
    guard let timeline = WidgetsStorage.getArray(forKey: key) as? [[String: Any]],
          timeline.indices.contains(index) else {
      return nil
    }
    return timeline
  }

  private static func token() -> String {
    let query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: tokenService,
      kSecAttrAccount as String: Data(tokenAccount.utf8),
      kSecAttrAccessGroup as String: WidgetsStorage.appGroupIdentifier ?? "",
      kSecMatchLimit as String: kSecMatchLimitOne,
      kSecReturnData as String: true
    ]
    var item: CFTypeRef?
    guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess, let data = item as? Data else {
      return ""
    }
    return String(data: data, encoding: .utf8) ?? ""
  }

  private func call(_ function: String, props: String, token: String, limit: TimeInterval) async -> String? {
    let answer: String? = await withCheckedContinuation { (waiting: CheckedContinuation<String?, Never>) in
      continuation = waiting
      DispatchQueue.global().asyncAfter(deadline: .now() + limit) { self.finish(nil) }
      start(function, props: props, token: token)
    }
    context = nil
    return answer
  }

  private func start(_ function: String, props: String, token: String) {
    guard let codeData = Data(base64Encoded: leashLogPushCode),
          let code = String(data: codeData, encoding: .utf8),
          let context = JSContext() else {
      finish(nil)
      return
    }
    self.context = context
    context.exceptionHandler = { _, _ in self.finish(nil) }

    let send: @convention(block) (String, JSValue) -> Void = { request, answer in self.send(request, answer) }
    let done: @convention(block) (String) -> Void = { change in self.finish(change) }
    context.setObject(send, forKeyedSubscript: "leashLogSend" as NSString)
    context.setObject(done, forKeyedSubscript: "leashLogDone" as NSString)
    context.setObject(props, forKeyedSubscript: "leashLogProps" as NSString)
    context.setObject(token, forKeyedSubscript: "leashLogToken" as NSString)
    context.evaluateScript(code)
    context.evaluateScript("leashLogPush.\(function)(leashLogProps, leashLogToken, leashLogSend, leashLogDone)")
  }

  private func send(_ request: String, _ answer: JSValue) {
    guard !isOver,
          let data = request.data(using: .utf8),
          let fields = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
          let headers = fields["headers"] as? [String: String],
          let address = fields["url"] as? String,
          let url = URL(string: address),
          url.scheme == "https", let host = url.host,
          // the token goes to GitHub's API and nowhere else
          host == "api.github.com" ||
            (["github.com", "raw.githubusercontent.com", "comments.olund.ca"].contains(host) && headers["Authorization"] == nil) else {
      answer.call(withArguments: [0, "Not sent"])
      return
    }
    var call = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 10)
    call.httpMethod = fields["method"] as? String ?? "GET"
    for (name, value) in headers {
      call.setValue(value, forHTTPHeaderField: name)
    }
    if let body = fields["body"] as? String, !body.isEmpty {
      call.httpBody = body.data(using: .utf8)
    }
    URLSession.shared.dataTask(with: call) { data, response, error in
      let status = (response as? HTTPURLResponse)?.statusCode ?? 0
      let text = status == 0 ? (error?.localizedDescription ?? "No answer") : String(decoding: data ?? Data(), as: UTF8.self)
      answer.call(withArguments: [status, text])
    }.resume()
  }

  private var isOver: Bool {
    lock.lock()
    defer { lock.unlock() }
    return over
  }

  /// Answers once: the first of the push's own answer, a mistake in it, or the time running out. Nothing is sent after that.
  private func finish(_ answer: String?) {
    lock.lock()
    let waiting = continuation
    continuation = nil
    over = true
    lock.unlock()
    waiting?.resume(returning: answer)
  }
}

/// When the widgets refresh from main: each time iOS loads one, but for its own reload after a tap, which has to show at once.
actor LeashLogRefresh {
  static let shared = LeashLogRefresh()

  private static let tappedKey = "leash_log_widget_tapped"
  private var last = Date.distantPast
  private var running: Task<Void, Never>?

  static func tapped() {
    WidgetsStorage.set(String(Date().timeIntervalSince1970), forKey: tappedKey)
  }

  /// Whether the widget was tapped in the last few seconds.
  static var justTapped: Bool {
    let tapped = Double(WidgetsStorage.getString(forKey: tappedKey) ?? "") ?? 0
    return Date().timeIntervalSince1970 - tapped <= 10
  }

  func run(source: String) async {
    // they load together, each size and each companion, from the same props: the rest wait for the first's
    if let running {
      await running.value
      return
    }
    guard !LeashLogRefresh.justTapped, Date().timeIntervalSince(last) > 60 else { return }
    let task = Task { await LeashLogPush.refresh(source: source) }
    running = task
    await task.value
    running = nil
    last = Date()
  }
}

/// Follows a push until it's live, a check every few seconds, for as long as iOS keeps the widget's process going: it can stop
/// it at any moment, and the next time it loads the widget, or something on it is tapped, this picks up again.
actor LeashLogTracker {
  static let shared = LeashLogTracker()

  private var running = false

  func start() {
    guard !running, LeashLogPush.isTracking else { return }
    running = true
    let over = DispatchSemaphore(value: 0)
    // asks iOS for time to finish; it calls again, with true, when that time is up
    ProcessInfo.processInfo.performExpiringActivity(withReason: "Following a push to the site") { expired in
      if expired {
        over.signal()
      } else {
        over.wait()
      }
    }
    Task {
      let end = Date().addingTimeInterval(3 * 60)
      while Date() < end, LeashLogPush.isTracking {
        try? await Task.sleep(nanoseconds: 6_000_000_000)
        await LeashLogPush.refresh(source: "", doing: "track")
      }
      running = false
      over.signal()
    }
  }
}

/// The Span progress widget says how long the gantry has been at its stage, to the nearest quarter hour, and iOS shows a widget as it
/// was drawn. So it's drawn ahead, for each time that changes over the next 12 hours. Check-ins are on the quarter hour, so
/// it's halfway between two.
enum LeashLogClock {
  static func entries(_ entries: [WidgetsTimelineEntry], name: String) -> [WidgetsTimelineEntry] {
    guard name == "SpanProgress", let entry = entries.last else { return entries }
    let now = Date()
    let quarter: TimeInterval = 15 * 60
    let last = ((now.timeIntervalSince1970 - quarter / 2) / quarter).rounded(.down) * quarter + quarter / 2
    let dates = [now] + (1...48).map { Date(timeIntervalSince1970: last + Double($0) * quarter) }
    return dates.map { WidgetsTimelineEntry(date: $0, name: entry.name, props: entry.props, entryIndex: entry.entryIndex) }
  }
}
