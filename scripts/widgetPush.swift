// The check-in widget's push. The work is the app's own JavaScript (src/lib/widgetPush.js), run here in JavaScriptCore; this gives it
// the widget's token, from the Keychain, and a way to reach api.github.com, and keeps what it returns with the widget.
private final class LeashLogPush: @unchecked Sendable {
  // as src/platform/secrets.native.js saves it, through expo-secure-store
  private static let tokenService = "leash-log-widget:no-auth"
  private static let tokenAccount = "github-token-widget"
  // iOS gives a widget's button about half a minute
  private static let limit: TimeInterval = 25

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

    let answer = await LeashLogPush().push(props: json, token: token())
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

  private func push(props: String, token: String) async -> String? {
    let answer: String? = await withCheckedContinuation { (waiting: CheckedContinuation<String?, Never>) in
      continuation = waiting
      DispatchQueue.global().asyncAfter(deadline: .now() + LeashLogPush.limit) { self.finish(nil) }
      start(props: props, token: token)
    }
    context = nil
    return answer
  }

  private func start(props: String, token: String) {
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
    context.evaluateScript("leashLogPush.run(leashLogProps, leashLogToken, leashLogSend, leashLogDone)")
  }

  private func send(_ request: String, _ answer: JSValue) {
    guard !isOver,
          let data = request.data(using: .utf8),
          let fields = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
          let address = fields["url"] as? String,
          let url = URL(string: address),
          // the token goes nowhere else
          url.scheme == "https", url.host == "api.github.com" else {
      answer.call(withArguments: [0, "Not sent"])
      return
    }
    var call = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 10)
    call.httpMethod = fields["method"] as? String ?? "GET"
    for (name, value) in fields["headers"] as? [String: String] ?? [:] {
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
