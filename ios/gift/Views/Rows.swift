import SwiftUI

/// What a row or a card stands on: white, rounded — and yellow for the
/// minute after it happened, as the website's is.
struct Card: ViewModifier {
    var fresh = false

    func body(content: Content) -> some View {
        content
            .padding(.horizontal, Compact.inset)
            .padding(.vertical, 9)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.white, in: RoundedRectangle(cornerRadius: Compact.corner))
            .overlay {
                if fresh {
                    RoundedRectangle(cornerRadius: Compact.corner)
                        .fill(Color(red: 1, green: 1, blue: 0.2).opacity(0.4))
                        .allowsHitTesting(false)
                }
            }
    }
}

extension View {
    func card(fresh: Bool = false) -> some View { modifier(Card(fresh: fresh)) }
}

/// When a row's thing happened: the moment, and for the first hour how long
/// ago that was.
struct Stamp: View {
    let timestamp: String?

    var body: some View {
        (Text(verbatim: Moment.stamp(timestamp))
            + Text(verbatim: Moment.relative(timestamp).map { " (\($0))" } ?? "").foregroundStyle(.tertiary))
            .font(Compact.small)
            .monospacedDigit()
            .foregroundStyle(.secondary)
    }
}

/// How an event ended, in a word, at its row's top right: white on black
/// where the hooks ran, in a dashed box where something wants looking at,
/// grey where nothing did.
struct OutcomeBadge: View {
    let outcome: String
    let tone: String

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: 5)
        Text(verbatim: outcome.uppercased())
            .font(.caption2.weight(.heavy))
            .kerning(0.3)
            .lineLimit(1)
            .foregroundStyle(tone == "ready" ? Color.white : tone == "warning" ? Color.black : Color.secondary)
            .padding(.horizontal, 6)
            .padding(.vertical, 3)
            .background(tone == "ready" ? Color.black : tone == "warning" ? Color.white : Color(white: 0.94), in: shape)
            .overlay {
                if tone == "warning" {
                    shape.strokeBorder(Color.black, style: StrokeStyle(lineWidth: 1, dash: [3, 2]))
                }
            }
    }
}

/// One event: when, how it ended, which trigger noticed what, and a line of
/// detail. Pressed, its hooks' output opens; the arrow at its end, where what
/// it happened to has an address, opens that.
struct EventRow: View {
    let event: GiftEvent
    let onSelect: () -> Void

    @Environment(\.openURL) private var openURL

    var body: some View {
        Button(action: onSelect) {
            VStack(alignment: .leading, spacing: 3) {
                HStack(alignment: .top, spacing: 8) {
                    Stamp(timestamp: event.timestamp)
                    Spacer(minLength: 4)
                    OutcomeBadge(outcome: event.outcome, tone: event.tone)
                }
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    // Which trigger noticed it, quietly: the list mixes all four.
                    (Text(verbatim: event.trigger).foregroundStyle(.secondary)
                        + Text(verbatim: " [\(event.event.uppercased())] ")
                        + Text(verbatim: event.source?.label ?? ""))
                        .multilineTextAlignment(.leading)
                    if let url = event.source?.url {
                        Spacer(minLength: 4)
                        Button { openURL(url) } label: {
                            Image(systemName: "arrow.up.right")
                                .font(Compact.small.weight(.medium))
                                .foregroundStyle(.secondary)
                                .frame(width: 24, height: 20)
                                .contentShape(Rectangle())
                        }
                        .accessibilityLabel("Open")
                    }
                }
                if let detail = event.detail, !detail.isEmpty {
                    Text(verbatim: detail)
                        .font(Compact.small)
                        .foregroundStyle(.secondary)
                        .multilineTextAlignment(.leading)
                }
            }
            .card(fresh: Moment.isFresh(event.timestamp))
        }
        .buttonStyle(StillButtonStyle())
    }
}

/// One notification: when, who sent it, its title and its message. Nothing
/// opens — all it has is on the row. The × takes it off the list.
struct NotificationRow: View {
    let notification: GiftNotification
    let onDismiss: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack(alignment: .top, spacing: 8) {
                Stamp(timestamp: notification.timestamp)
                Spacer(minLength: 4)
                Button(action: onDismiss) {
                    Image(systemName: "xmark")
                        .font(Compact.small.weight(.medium))
                        .foregroundStyle(.secondary)
                        .frame(width: 28, height: 20)
                        .contentShape(Rectangle())
                }
                .buttonStyle(StillButtonStyle())
                .accessibilityLabel("Dismiss notification")
                // Out towards the corner: the cross is drawn in the middle of
                // what takes its press.
                .padding(.trailing, -8)
            }
            (Text(verbatim: notification.app.map { "\($0) " } ?? "").foregroundStyle(.secondary)
                + Text(verbatim: notification.title))
            if let message = notification.message, !message.isEmpty {
                Text(verbatim: message)
                    .font(Compact.small)
                    .foregroundStyle(.secondary)
            }
        }
        .textSelection(.enabled)
        .card(fresh: Moment.isFresh(notification.timestamp))
    }
}

/// What a list's name is written as, over it.
struct SectionTitle: View {
    let title: LocalizedStringKey

    var body: some View {
        Text(title)
            .font(.caption.weight(.semibold))
            .textCase(.uppercase)
            .kerning(0.4)
            .foregroundStyle(.secondary)
            .padding(.horizontal, Compact.inset)
            .padding(.top, 6)
            .accessibilityAddTraits(.isHeader)
    }
}
