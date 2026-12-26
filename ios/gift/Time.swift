import Foundation

/// How a moment is written on a row, as the website writes it.
enum Moment {
    private static let parsers: [ISO8601DateFormatter] = {
        let fractional = ISO8601DateFormatter()
        fractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return [fractional, ISO8601DateFormatter()]
    }()

    private static let written: DateFormatter = {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = "yyyy-MM-dd HH:mm:ss"
        return formatter
    }()

    static func date(_ timestamp: String?) -> Date? {
        guard let timestamp else { return nil }
        for parser in parsers {
            if let date = parser.date(from: timestamp) { return date }
        }
        return nil
    }

    /// "2026-12-27 14:03:09", in the phone's own time; a dash for none.
    static func stamp(_ timestamp: String?) -> String {
        date(timestamp).map(written.string(from:)) ?? "—"
    }

    /// Whether it happened within the last minute: such a row is yellow.
    static func isFresh(_ timestamp: String?, now: Date = Date()) -> Bool {
        guard let date = date(timestamp) else { return false }
        return now.timeIntervalSince(date) < 60
    }

    /// "just now" or "5 minutes ago", within the first hour only — past that
    /// the moment itself says enough.
    static func relative(_ timestamp: String?, now: Date = Date()) -> String? {
        guard let date = date(timestamp) else { return nil }
        let seconds = Int(now.timeIntervalSince(date).rounded())
        if seconds < 60 { return String(localized: "just now") }
        let minutes = Int((Double(seconds) / 60).rounded())
        if minutes < 60 { return String(localized: "\(minutes) min ago") }
        return nil
    }

    /// The monitor's shorter form: "just now", "5m ago", "3h ago", "12d ago".
    static func ago(_ timestamp: String?, now: Date = Date()) -> String {
        guard let date = date(timestamp) else { return "—" }
        let seconds = max(0, Int(now.timeIntervalSince(date).rounded()))
        if seconds < 60 { return String(localized: "just now") }
        let minutes = Int((Double(seconds) / 60).rounded())
        if minutes < 60 { return String(localized: "\(minutes)m ago") }
        let hours = Int((Double(minutes) / 60).rounded())
        if hours < 48 { return String(localized: "\(hours)h ago") }
        return String(localized: "\(Int((Double(hours) / 24).rounded()))d ago")
    }
}
