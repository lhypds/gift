import SwiftUI
import UIKit

/// The dashboard, as the website's is: what POST /notify was sent, then what
/// the triggers noticed, newest first, under the bar — the monitor, hooks.json,
/// the server, the arrow, and the lock where the server has one.
/// It is asked for again every ten seconds while the app is in front, when
/// the app comes back, and when a notification arrives.
struct DashboardView: View {
    @Environment(GiftModel.self) private var model
    @Environment(\.scenePhase) private var scenePhase

    /// The event whose hooks' output is up, as it was when pressed.
    @State private var selected: GiftEvent?
    @State private var showingHooks = false
    @State private var showingMonitor = false
    @State private var showingServer = false
    @State private var toast: String?

    /// How often the server is asked, as the website asks it.
    static let poll: Duration = .seconds(10)

    /// The selected event as the latest answer has it, so that output still
    /// arriving shows in the open box. One with no id cannot be found again:
    /// it stays as it was when pressed.
    private var selectedEvent: GiftEvent? {
        guard let selected else { return nil }
        guard selected.id != "No id" else { return selected }
        return model.status?.events.first { $0.id == selected.id } ?? selected
    }

    var body: some View {
        PullToRefresh(distance: { _ in 70 }, action: { await model.load() }) {
            content
                .padding(.horizontal, Compact.margin)
                .padding(.top, 4)
                .padding(.bottom, 24)
        }
        .safeAreaInset(edge: .top, spacing: 0) { bar }
        .background(Gift.background.ignoresSafeArea())
        .overlay {
            if let event = selectedEvent {
                EventModal(event: event, onClose: { selected = nil })
            }
        }
        .overlay {
            if showingHooks { HooksModal(onClose: { showingHooks = false }) }
        }
        .overlay {
            if showingMonitor { MonitorModal(onClose: { showingMonitor = false }) }
        }
        .compactDialog(
            isPresented: $showingServer,
            title: Text(verbatim: model.host),
            message: Text(verbatim: model.pushSummary),
            other: ("Send a test notification", sendTest),
            confirm: "Disconnect"
        ) {
            Task { await model.disconnect() }
        }
        .toast($toast)
        .task(id: scenePhase) {
            guard scenePhase == .active else { return }
            while !Task.isCancelled {
                await model.load()
                try? await Task.sleep(for: Self.poll)
            }
        }
        .onChange(of: model.status == nil) {
            // Locked or left: nothing of the server's stays up.
            if model.status == nil {
                selected = nil
                showingHooks = false
                showingMonitor = false
            }
        }
    }

    private var bar: some View {
        GiftHeader {
            Button { showingMonitor = true } label: { BarIcon(name: "chart.bar", scale: 0.9) }
                .accessibilityLabel("Monitor")
            Button { showingHooks = true } label: { BarIcon(name: "doc.text", scale: 0.9) }
                .accessibilityLabel("Hooks")
            Button { showingServer = true } label: { BarIcon(name: "server.rack", scale: 0.95) }
                .accessibilityLabel("Server")
            RefreshButton(scale: BarIcon.side * 0.8 / RefreshIcon.side) { await model.load() }
                .frame(width: BarIcon.side, height: BarIcon.side)
                .offset(y: 1.5)
            // Only where the server has a password: pressed, this phone is
            // locked out again until it is given.
            if model.status?.locked == true {
                Button { Task { await model.lock() } } label: { BarIcon(name: "lock.open", scale: 0.9) }
                    .accessibilityLabel("Lock")
            }
        }
        .buttonStyle(StillButtonStyle())
    }

    @ViewBuilder private var content: some View {
        VStack(alignment: .leading, spacing: Compact.gap) {
            if let error = model.loadError {
                Text(verbatim: error)
                    .font(Compact.small)
                    .foregroundStyle(.red)
                    .padding(.horizontal, Compact.inset)
            }
            if let status = model.status {
                // Above the events: a notification is something somebody
                // meant to be seen.
                SectionTitle(title: "Notifications")
                if status.notifications.isEmpty {
                    NotifyExample(server: model.server) { toast = String(localized: "Copied") }
                }
                ForEach(status.notifications) { notification in
                    NotificationRow(notification: notification) {
                        Task { await model.dismiss(notification) }
                    }
                }

                SectionTitle(title: "Events")
                    .padding(.top, 6)
                if status.events.isEmpty {
                    Text("Nothing has happened yet.")
                        .foregroundStyle(.secondary)
                        .card()
                }
                // By their place, not their id: one with none is "No id",
                // and several can be.
                ForEach(Array(status.events.enumerated()), id: \.offset) { _, event in
                    EventRow(event: event) { selected = event }
                }
            } else if model.loading && model.loadError == nil && model.isConnected && !model.shut {
                // The first time it is asked for: the wheel, where the list
                // will be.
                RowSpinner()
                    .frame(maxWidth: .infinity)
                    .padding(.top, 40)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func sendTest() {
        Task {
            do {
                try await model.sendTest()
                toast = String(localized: "Sent")
            } catch {
                toast = error.localizedDescription
            }
        }
    }
}

/// What the empty list shows: a curl command, addressed to this very server,
/// that sends a first notification — and a button that copies it.
struct NotifyExample: View {
    let server: String
    let onCopy: () -> Void

    private var command: String {
        let origin = server.hasSuffix("/") ? String(server.dropLast()) : server
        return [
            "curl -X POST \(origin)/notify \\",
            "     -H 'content-type: application/json' \\",
            "     -d '{\"title\": \"Hello\", \"message\": \"My first notification\", \"app\": \"test\"}'",
        ].joined(separator: "\n")
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("No notifications yet. Send one to try it:")
                .foregroundStyle(.secondary)
            ScrollView(.horizontal) {
                Text(verbatim: command)
                    .font(.system(.caption, design: .monospaced))
                    .textSelection(.enabled)
                    .fixedSize()
                    .padding(8)
            }
            .scrollIndicators(.hidden)
            .background(Gift.background, in: RoundedRectangle(cornerRadius: 6))
            Button {
                UIPasteboard.general.string = command
                onCopy()
            } label: {
                Text("Copy")
                    .foregroundStyle(.white)
                    .padding(.horizontal, 14)
                    .frame(minHeight: 28)
                    .background(Color.black, in: RoundedRectangle(cornerRadius: Compact.corner))
            }
            .buttonStyle(StillButtonStyle())
        }
        .card()
    }
}
