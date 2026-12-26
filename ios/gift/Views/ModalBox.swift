import SwiftUI

/// A box over the dashboard, as the website's modal is: what it is called at
/// its top left, whatever it can do and the way out at its top right, and
/// under them what it shows, at one height whatever that is. A press outside
/// it puts it away.
struct ModalBox<Actions: View, Content: View>: View {
    let title: String
    let onClose: () -> Void
    @ViewBuilder var actions: Actions
    @ViewBuilder var content: Content

    var body: some View {
        GeometryReader { screen in
            ZStack {
                Color.black.opacity(0.25)
                    .ignoresSafeArea()
                    .onTapGesture(perform: onClose)
                VStack(alignment: .leading, spacing: Compact.gap) {
                    HStack(spacing: 16) {
                        Text(verbatim: title)
                            .fontWeight(.semibold)
                            .lineLimit(1)
                        Spacer(minLength: 8)
                        actions
                        Button(action: onClose) { BarIcon(name: "xmark", scale: 0.7) }
                            .accessibilityLabel("Close")
                    }
                    .buttonStyle(StillButtonStyle())
                    .padding(.horizontal, Compact.inset)
                    .frame(minHeight: 24)
                    content
                        .frame(maxWidth: .infinity, alignment: .topLeading)
                        .frame(height: min(screen.size.height * 0.7, 560), alignment: .top)
                }
                .padding(Compact.margin)
                .frame(maxWidth: min(screen.size.width - 2 * Compact.margin, 560))
                .background(Gift.background, in: RoundedRectangle(cornerRadius: Compact.corner + 4))
                .compositingGroup()
                .shadow(color: .black.opacity(0.15), radius: 12, y: 4)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        // There at once and gone at once: nothing fades.
        .transaction { $0.animation = nil }
    }
}

extension ModalBox where Actions == EmptyView {
    init(title: String, onClose: @escaping () -> Void, @ViewBuilder content: () -> Content) {
        self.init(title: title, onClose: onClose, actions: { EmptyView() }, content: content)
    }
}

/// A white box of text set as a terminal sets it: one width of letter, small.
/// `wraps`, a long line goes on to the next; otherwise it stays whole and the
/// box scrolls sideways, as it has to for a diff or a stack trace. `fromEnd`,
/// the box opens at its last line — where a log's news is.
struct CodeBox: View {
    let text: String
    var wraps = false
    var fromEnd = false

    var body: some View {
        ScrollView(wraps ? [.vertical] : [.vertical, .horizontal]) {
            Text(verbatim: text)
                .font(.system(.caption, design: .monospaced))
                .textSelection(.enabled)
                .fixedSize(horizontal: !wraps, vertical: true)
                .padding(10)
                .frame(maxWidth: wraps ? .infinity : nil, alignment: .leading)
        }
        .defaultScrollAnchor(fromEnd ? .bottomLeading : .topLeading)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(Color.white, in: RoundedRectangle(cornerRadius: Compact.corner))
        .clipShape(RoundedRectangle(cornerRadius: Compact.corner))
    }
}

/// A line said in place of what a box would show: loading, nothing, an error.
struct Note: View {
    let text: String
    var body: some View {
        Text(verbatim: text)
            .font(Compact.small)
            .foregroundStyle(.secondary)
            .padding(.horizontal, Compact.inset)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}
