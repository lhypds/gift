import Foundation

/// What the server said when it refused, or why it could not be asked.
struct APIError: LocalizedError {
    let status: Int
    let message: String
    var errorDescription: String? { message }

    /// The dashboard is locked and this phone has not given the password.
    var isLocked: Bool { status == 401 }

    static let badServer = APIError(status: 0, message: String(localized: "That is not a server's address."))
    static let notGift = APIError(status: 0, message: String(localized: "That server did not answer as gift does."))
}

// MARK: - What GET /api/status says

/// Anything JSON can hold: what an app reported to POST /track is its own.
enum JSONValue: Decodable, Hashable {
    case null
    case bool(Bool)
    case number(Double)
    case string(String)
    case array([JSONValue])
    case object([String: JSONValue])

    init(from decoder: Decoder) throws {
        let value = try decoder.singleValueContainer()
        if value.decodeNil() { self = .null }
        else if let b = try? value.decode(Bool.self) { self = .bool(b) }
        else if let n = try? value.decode(Double.self) { self = .number(n) }
        else if let s = try? value.decode(String.self) { self = .string(s) }
        else if let a = try? value.decode([JSONValue].self) { self = .array(a) }
        else { self = .object((try? value.decode([String: JSONValue].self)) ?? [:]) }
    }

    /// As JSON would write it, on one line; a string in its quotes.
    var json: String {
        switch self {
        case .null: return "null"
        case .bool(let b): return b ? "true" : "false"
        case .number(let n): return n == n.rounded() && abs(n) < 1e15 ? String(Int64(n)) : String(n)
        case .string(let s):
            let data = try? JSONEncoder().encode(s)
            return data.flatMap { String(data: $0, encoding: .utf8) } ?? "\"\(s)\""
        case .array(let a): return "[" + a.map(\.json).joined(separator: ",") + "]"
        case .object(let o): return "{" + o.keys.sorted().map { "\"\($0)\":\(o[$0]!.json)" }.joined(separator: ",") + "}"
        }
    }

    /// A string as it is, anything else as JSON.
    var plain: String {
        if case .string(let s) = self { return s }
        return json
    }
}

/// What an event happened to: a repository, a URL, a file, a snatch of text —
/// with somewhere to go, for the ones that have.
struct EventSource: Decodable, Hashable {
    var label: String
    var href: String?

    enum CodingKeys: String, CodingKey { case label, href }

    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        label = (try? values.decodeIfPresent(String.self, forKey: .label)) ?? "—"
        href = try? values.decodeIfPresent(String.self, forKey: .href)
    }

    var url: URL? {
        guard let href, let url = URL(string: href), ["http", "https"].contains(url.scheme?.lowercased() ?? "") else { return nil }
        return url
    }
}

/// One hook's command, run for an event: how it ended and what it printed.
struct HookRun: Decodable, Hashable {
    var hook: String
    var ms: Double?
    var exit: Int?
    var signal: String?
    var error: String?
    var output: String

    enum CodingKeys: String, CodingKey { case hook, ms, exit, signal, error, output }

    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        hook = (try? values.decodeIfPresent(String.self, forKey: .hook)) ?? "—"
        ms = try? values.decodeIfPresent(Double.self, forKey: .ms)
        exit = try? values.decodeIfPresent(Int.self, forKey: .exit)
        signal = try? values.decodeIfPresent(String.self, forKey: .signal)
        error = try? values.decodeIfPresent(String.self, forKey: .error)
        output = (try? values.decodeIfPresent(String.self, forKey: .output)) ?? ""
    }

    /// "exit 0 · 1.2s", as the website's detail box says it.
    var status: String {
        if let error { return String(localized: "failed to start — \(error)") }
        var parts = [signal.map { String(localized: "killed (\($0))") } ?? "exit \(exit.map(String.init) ?? "—")"]
        if let ms { parts.append(ms < 1000 ? "\(Int(ms))ms" : String(format: "%.1fs", ms / 1000)) }
        return parts.joined(separator: " · ")
    }

    /// The output without the colours a terminal would have made of it: the
    /// CSI form, OSC strings and the bare two-character escapes are dropped.
    var plainOutput: String {
        output.replacing(/\u{1B}(?:\[[0-9;?]*[ -\/]*[@-~]|\][\s\S]*?(?:\u{07}|\u{1B}\\)|[@-_])/, with: "")
    }
}

/// Something a trigger noticed, and what the hooks made of it.
struct GiftEvent: Decodable, Hashable {
    var id: String
    var trigger: String
    var event: String
    var source: EventSource?
    var timestamp: String?
    var outcome: String
    /// ready, warning or neutral: how the outcome's badge is drawn.
    var tone: String
    var detail: String?
    var runs: [HookRun]

    enum CodingKeys: String, CodingKey { case id, trigger, event, source, timestamp, outcome, tone, detail, runs }

    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        id = (try? values.decodeIfPresent(String.self, forKey: .id)) ?? "No id"
        trigger = (try? values.decodeIfPresent(String.self, forKey: .trigger)) ?? "unknown"
        event = (try? values.decodeIfPresent(String.self, forKey: .event)) ?? "Unknown"
        source = try? values.decodeIfPresent(EventSource.self, forKey: .source)
        timestamp = try? values.decodeIfPresent(String.self, forKey: .timestamp)
        outcome = (try? values.decodeIfPresent(String.self, forKey: .outcome)) ?? ""
        tone = (try? values.decodeIfPresent(String.self, forKey: .tone)) ?? "neutral"
        detail = try? values.decodeIfPresent(String.self, forKey: .detail)
        runs = (try? values.decodeIfPresent([HookRun].self, forKey: .runs)) ?? []
    }
}

/// What POST /notify was sent.
struct GiftNotification: Decodable, Hashable, Identifiable {
    var id: String
    var timestamp: String?
    var title: String
    var message: String?
    var app: String?
}

struct Status: Decodable {
    var events: [GiftEvent]
    var notifications: [GiftNotification]
    var locked: Bool
    /// Whether the server sends notifications on to phones at all. Nil from a
    /// server from before it could.
    var push: Bool?

    enum CodingKeys: String, CodingKey { case events, notifications, locked, push }

    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        // The events are what makes it gift's answer: anything else is not.
        events = try values.decode([GiftEvent].self, forKey: .events)
        notifications = (try? values.decodeIfPresent([GiftNotification].self, forKey: .notifications)) ?? []
        locked = (try? values.decodeIfPresent(Bool.self, forKey: .locked)) ?? false
        push = try? values.decodeIfPresent(Bool.self, forKey: .push)
    }
}

// MARK: - What the monitor is told (GET /api/track…)

struct ActionCount: Decodable, Hashable {
    var action: String
    var count: Int
}

struct TrackedApp: Decodable, Hashable {
    var app: String
    var today: Int
    var week: Int
    var total: Int
    var last: String?
    var actions: [ActionCount]
}

struct TrackSummary: Decodable {
    var days: Int
    var apps: [TrackedApp]
}

struct TrackDetails: Decodable {
    struct Value: Decodable, Hashable {
        var value: String
        var count: Int
        var last: String?
    }
    struct Field: Decodable, Hashable {
        var field: String
        var distinct: Int
        var values: [Value]
    }
    struct Event: Decodable, Hashable {
        var at: String?
        var info: JSONValue?
        var from: String?

        /// The event's info on one line: the page it came from, then whatever
        /// else it said, as the website writes it.
        var text: String {
            guard let info, info != .null else { return "" }
            guard case .object(let fields) = info else { return info.json }
            var page = ""
            if case .string(let host)? = fields["host"] { page += host }
            if case .string(let path)? = fields["path"] { page += path }
            let others = fields.keys.sorted().filter { $0 != "host" && $0 != "path" }.map { "\($0)=\(fields[$0]!.plain)" }
            return ([page] + others).filter { !$0.isEmpty }.joined(separator: "  ")
        }
    }

    var app: String
    var action: String
    var days: Int
    var total: Int
    var fields: [Field]
    var events: [Event]
}

struct TrackSources: Decodable {
    struct Source: Decodable, Hashable {
        var from: String?
        var count: Int
        var last: String?
        var actions: [ActionCount]
    }

    var app: String
    var days: Int
    var total: Int
    var sources: [Source]
}

// MARK: - The API

/// gift's HTTP API, as its dashboard uses it, at one server. The session is
/// the cookie the server hands out for the password (`gift_auth`); the
/// system's cookie store keeps it between launches.
struct GiftAPI {
    let baseURL: URL

    /// A server's address as typed: a scheme is put in front where there is
    /// none (https, or http for an address on the local network), and anything
    /// after the host and port is dropped.
    static func url(from typed: String) -> URL? {
        var text = typed.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return nil }
        if !text.contains("://") {
            let host = text.split(separator: "/").first.map(String.init) ?? text
            let name = host.split(separator: ":").first.map(String.init) ?? host
            let local = name == "localhost" || name.hasSuffix(".local") || name.wholeMatch(of: /[0-9.]+/) != nil
            text = (local ? "http://" : "https://") + text
        }
        guard var parts = URLComponents(string: text),
              let scheme = parts.scheme?.lowercased(), ["http", "https"].contains(scheme),
              let host = parts.host, !host.isEmpty else { return nil }
        parts.path = ""
        parts.query = nil
        parts.fragment = nil
        parts.user = nil
        parts.password = nil
        return parts.url
    }

    private func request(_ path: String, method: String = "GET", json: [String: Any]? = nil, query: [String: String] = [:]) -> URLRequest {
        var parts = URLComponents(url: baseURL.appendingPathComponent(path), resolvingAgainstBaseURL: false)!
        if !query.isEmpty { parts.queryItems = query.map { URLQueryItem(name: $0.key, value: $0.value) } }
        var request = URLRequest(url: parts.url!)
        request.httpMethod = method
        request.timeoutInterval = 15
        request.cachePolicy = .reloadIgnoringLocalCacheData
        if let json {
            request.setValue("application/json", forHTTPHeaderField: "content-type")
            request.httpBody = try? JSONSerialization.data(withJSONObject: json)
        }
        return request
    }

    /// Sends it, and gives the body back where the server said yes. What it
    /// says in refusing — `{"error": …}` or a line of text — is the error's.
    @discardableResult
    private func send(_ request: URLRequest) async throws -> Data {
        let (data, response) = try await URLSession.shared.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw APIError.notGift }
        guard (200..<300).contains(http.statusCode) else {
            var message = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["error"] as? String
            if message == nil, let text = String(data: data, encoding: .utf8), !text.isEmpty, text.count < 200, !text.contains("<") {
                message = text
            }
            throw APIError(status: http.statusCode, message: message ?? String(localized: "Request failed (\(http.statusCode))"))
        }
        return data
    }

    private func decode<T: Decodable>(_ type: T.Type, from request: URLRequest) async throws -> T {
        let data = try await send(request)
        do {
            return try JSONDecoder().decode(type, from: data)
        } catch {
            throw APIError.notGift
        }
    }

    /// The notifications and the events. Throws a locked error (401) where
    /// the password has to be given first.
    func status() async throws -> Status {
        try await decode(Status.self, from: request("api/status"))
    }

    func login(_ password: String) async throws {
        do {
            try await send(request("api/login", method: "POST", json: ["password": password]))
        } catch let error as APIError {
            switch error.status {
            case 401: throw APIError(status: 401, message: String(localized: "Wrong password."))
            case 429: throw APIError(status: 429, message: String(localized: "Too many attempts. Try again in a minute."))
            default: throw error
            }
        }
    }

    func logout() async {
        _ = try? await send(request("api/logout", method: "POST", json: [:]))
    }

    /// The × on a notification.
    func dismiss(_ id: String) async throws {
        try await send(request("api/notifications/\(id)", method: "DELETE"))
    }

    /// Something to see the notifications working with: POST /notify, as any
    /// script would send it.
    func notify(title: String, message: String, app: String) async throws {
        try await send(request("notify", method: "POST", json: ["title": title, "message": message, "app": app]))
    }

    /// hooks.json as the server shows it, credentials taken out.
    func hooks() async throws -> String {
        String(decoding: try await send(request("api/hooks.json")), as: UTF8.self)
    }

    func track() async throws -> TrackSummary {
        try await decode(TrackSummary.self, from: request("api/track"))
    }

    func trackEvents(app: String, action: String) async throws -> TrackDetails {
        try await decode(TrackDetails.self, from: request("api/track/events", query: ["app": app, "action": action]))
    }

    func trackSources(app: String) async throws -> TrackSources {
        try await decode(TrackSources.self, from: request("api/track/sources", query: ["app": app]))
    }

    /// The × beside an address in the monitor: its events leave every count.
    func ignore(ip: String) async throws {
        try await send(request("api/track/ignore", method: "POST", json: ["ip": ip]))
    }

    /// Hands the server this phone's token for Apple's push service, so that
    /// what POST /notify is sent reaches the phone. Says whether the server
    /// pushes at all.
    @discardableResult
    func register(device token: String, environment: String, name: String) async throws -> Bool {
        struct Answer: Decodable { var push: Bool? }
        let answer = try await decode(Answer.self, from: request("api/devices", method: "POST", json: [
            "token": token, "environment": environment, "name": name,
        ]))
        return answer.push ?? false
    }

    func unregister(device token: String) async {
        _ = try? await send(request("api/devices/\(token)", method: "DELETE"))
    }

    /// Forgets the session cookie this server handed out.
    func forgetSession() {
        let store = HTTPCookieStorage.shared
        for cookie in store.cookies ?? [] where cookie.domain == baseURL.host || cookie.name == "gift_auth" && cookie.domain.hasSuffix(baseURL.host ?? "\u{0}") {
            store.deleteCookie(cookie)
        }
    }
}
