import SwiftUI

/// What each app has reported to POST /track, in a box over the list: the
/// app, chosen at the top, busiest first; its counts; a button for each of
/// its actions; and under them what the chosen action's count is made of —
/// which pages an "open" opened, and from which address. The last button,
/// "ip source", adds the app's events up by where they came from instead.
/// The website sets the apps beside all this; a phone has not the width.
struct MonitorModal: View {
    @Environment(GiftModel.self) private var model

    let onClose: () -> Void

    @State private var summary: TrackSummary?
    @State private var error: String?
    /// What was chosen, by name. Until something is — or once it is gone from
    /// the summary — the first app and its most reported action stand in.
    @State private var pickedApp: String?
    @State private var pickedAction: String?
    @State private var bySource = false
    @State private var details: TrackDetails?
    @State private var sources: TrackSources?
    @State private var detailsError: String?
    /// The address whose × was pressed: asked about before it is ignored.
    @State private var ignoring: String?
    /// Counts up with each answer, so that what the counts are made of is
    /// asked for again whenever they are.
    @State private var round = 0

    private var apps: [TrackedApp] { summary?.apps ?? [] }
    private var current: TrackedApp? { apps.first { $0.app == pickedApp } ?? apps.first }
    private var action: String? {
        guard let current, !bySource else { return nil }
        return (current.actions.first { $0.action == pickedAction } ?? current.actions.first)?.action
    }

    /// What the lower part shows, and so when it has to be asked for again.
    private struct Asked: Equatable {
        var app: String?
        var action: String?
        var bySource: Bool
        var round: Int
    }

    var body: some View {
        ModalBox(title: String(localized: "Monitor"), onClose: onClose) {
            RefreshButton { await load() }
                .frame(width: BarIcon.side, height: BarIcon.side)
        } content: {
            if let error {
                Note(text: error).padding(.top, 4)
            } else if let summary {
                if let current {
                    panes(summary, current)
                } else {
                    Note(text: String(localized: "No app has reported anything in the last \(summary.days) days."))
                        .padding(.top, 4)
                }
            } else {
                RowSpinner().padding(Compact.inset)
            }
        }
        .compactDialog(
            isPresented: Binding(get: { ignoring != nil }, set: { if !$0 { ignoring = nil } }),
            title: Text("Ignore this address?"),
            message: ignoring.map { Text("Events from \($0) leave every count. It is added to track_ignore in config.json.") },
            confirm: "Ignore"
        ) {
            if let ip = ignoring { ignore(ip) }
        }
        .task {
            while !Task.isCancelled {
                await load()
                try? await Task.sleep(for: DashboardView.poll)
            }
        }
        .task(id: Asked(app: current?.app, action: action, bySource: bySource, round: round)) {
            await loadDetails()
        }
    }

    private func panes(_ summary: TrackSummary, _ current: TrackedApp) -> some View {
        VStack(alignment: .leading, spacing: Compact.gap) {
            CompactDropdown(
                label: "App",
                options: apps.map(\.app),
                selection: Binding(get: { current.app }, set: { pickedApp = $0; pickedAction = nil; bySource = false; detailsError = nil }),
                name: { name in
                    apps.first { $0.app == name }.map { "\($0.app)  \($0.total)" } ?? name
                }
            )
            ScrollView {
                VStack(alignment: .leading, spacing: Compact.gap) {
                    HStack(spacing: 0) {
                        stat("Today", "\(current.today)")
                        stat("7 days", "\(current.week)")
                        stat("\(summary.days) days", "\(current.total)")
                        stat("Last", Moment.ago(current.last))
                    }
                    .padding(.vertical, 8)
                    .background(Color.white, in: RoundedRectangle(cornerRadius: Compact.corner))

                    ScrollView(.horizontal) {
                        HStack(spacing: 6) {
                            ForEach(current.actions, id: \.action) { item in
                                chip("\(item.action) \(item.count)", on: item.action == action) {
                                    pickedAction = item.action
                                    bySource = false
                                    detailsError = nil
                                }
                            }
                            chip(String(localized: "ip source"), on: bySource) {
                                bySource = true
                                detailsError = nil
                            }
                        }
                    }
                    .scrollIndicators(.hidden)

                    if let detailsError {
                        Note(text: detailsError)
                    } else if bySource {
                        sourceList(current)
                    } else {
                        detailList(current)
                    }
                }
            }
        }
        // The app's choices drop down over what is under them.
        .zIndex(1)
    }

    private func stat(_ name: LocalizedStringKey, _ value: String) -> some View {
        VStack(spacing: 2) {
            Text(name)
                .font(.caption2.weight(.semibold))
                .textCase(.uppercase)
                .foregroundStyle(.secondary)
            Text(verbatim: value)
                .fontWeight(.semibold)
                .monospacedDigit()
        }
        .lineLimit(1)
        .minimumScaleFactor(0.7)
        .frame(maxWidth: .infinity)
    }

    private func chip(_ title: String, on: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(verbatim: title)
                .font(Compact.small)
                .foregroundStyle(on ? Color.white : Color.black)
                .padding(.horizontal, 10)
                .frame(minHeight: 26)
                .background(on ? Color.black : Color.white, in: RoundedRectangle(cornerRadius: 8))
        }
        .buttonStyle(StillButtonStyle())
        .accessibilityAddTraits(on ? .isSelected : [])
    }

    /// One action's count, taken apart: each field of what the events said,
    /// counted by its value, then the newest events as they were sent.
    @ViewBuilder private func detailList(_ current: TrackedApp) -> some View {
        if let details, details.app == current.app, details.action == action {
            if details.total == 0 {
                Note(text: String(localized: "Nothing in the last \(details.days) days."))
            } else {
                ForEach(details.fields, id: \.field) { field in
                    group(field.distinct > field.values.count
                          ? String(localized: "\(field.field) (top \(field.values.count) of \(field.distinct))")
                          : field.field) {
                        ForEach(field.values, id: \.value) { value in
                            line {
                                Text(verbatim: value.value).lineLimit(2)
                                Spacer(minLength: 8)
                                count(value.count)
                                when(value.last)
                            }
                        }
                    }
                }
                group(details.events.count < details.total
                      ? String(localized: "latest \(details.events.count) of \(details.total)")
                      : String(localized: "events")) {
                    ForEach(Array(details.events.enumerated()), id: \.offset) { _, event in
                        line {
                            VStack(alignment: .leading, spacing: 1) {
                                Text(verbatim: event.text.isEmpty ? "—" : event.text).lineLimit(3)
                                address(event.from)
                            }
                            Spacer(minLength: 8)
                            when(event.at)
                        }
                    }
                }
            }
        } else {
            RowSpinner().padding(Compact.inset)
        }
    }

    /// One app's events by the address they came from, most first.
    @ViewBuilder private func sourceList(_ current: TrackedApp) -> some View {
        if let sources, sources.app == current.app {
            if sources.total == 0 {
                Note(text: String(localized: "Nothing in the last \(sources.days) days."))
            } else {
                group(String(localized: "\(sources.sources.count) addresses, \(sources.total) events")) {
                    ForEach(sources.sources, id: \.from) { source in
                        line {
                            VStack(alignment: .leading, spacing: 1) {
                                address(source.from, quiet: false)
                                Text(verbatim: source.actions.map { "\($0.action) \($0.count)" }.joined(separator: "  "))
                                    .font(Compact.small)
                                    .foregroundStyle(.secondary)
                                    .lineLimit(2)
                            }
                            Spacer(minLength: 8)
                            count(source.count)
                            when(source.last)
                        }
                    }
                }
            }
        } else {
            RowSpinner().padding(Compact.inset)
        }
    }

    /// A list under its name: the rows in one white box, a line between them.
    private func group<Rows: View>(_ name: String, @ViewBuilder rows: () -> Rows) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(verbatim: name)
                .font(.caption.weight(.semibold))
                .foregroundStyle(.secondary)
                .padding(.horizontal, Compact.inset)
                .padding(.top, 4)
            VStack(spacing: 0) { rows() }
                .background(Color.white)
                .clipShape(RoundedRectangle(cornerRadius: Compact.corner))
        }
    }

    private func line<Cells: View>(@ViewBuilder cells: () -> Cells) -> some View {
        VStack(spacing: 0) {
            HStack(alignment: .firstTextBaseline, spacing: 8) { cells() }
                .padding(.horizontal, Compact.inset)
                .padding(.vertical, 6)
                .frame(maxWidth: .infinity, alignment: .leading)
            Divider().padding(.leading, Compact.inset).opacity(0.6)
        }
    }

    private func count(_ value: Int) -> some View {
        Text(verbatim: "\(value)")
            .fontWeight(.semibold)
            .monospacedDigit()
    }

    private func when(_ timestamp: String?) -> some View {
        Text(verbatim: Moment.ago(timestamp))
            .font(Compact.small)
            .foregroundStyle(.secondary)
            .monospacedDigit()
            .frame(minWidth: 52, alignment: .trailing)
    }

    /// An address, with a × after it: pressed, and said yes to, the address
    /// goes into the track_ignore setting and its events leave every count.
    @ViewBuilder private func address(_ from: String?, quiet: Bool = true) -> some View {
        if let from {
            Button { ignoring = from } label: {
                HStack(spacing: 4) {
                    Text(verbatim: from)
                        .monospacedDigit()
                        .lineLimit(1)
                    Image(systemName: "xmark")
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(.tertiary)
                }
                .font(quiet ? Compact.small : Compact.font)
                .foregroundStyle(quiet ? Color.secondary : Color.black)
                .contentShape(Rectangle())
            }
            .buttonStyle(StillButtonStyle())
            .accessibilityLabel("Ignore \(from)")
        } else {
            Text(verbatim: "—").foregroundStyle(.secondary)
        }
    }

    private func load() async {
        guard let api = model.api else { return }
        do {
            summary = try await api.track()
            error = nil
            round += 1
        } catch is CancellationError {
        } catch {
            if (error as? URLError)?.code == .cancelled { return }
            if summary == nil { self.error = String(localized: "Could not load the tracking summary.") }
        }
    }

    private func loadDetails() async {
        guard let api = model.api, let app = current?.app else { return }
        do {
            if bySource {
                sources = try await api.trackSources(app: app)
            } else if let action {
                details = try await api.trackEvents(app: app, action: action)
            }
            detailsError = nil
        } catch is CancellationError {
        } catch {
            if (error as? URLError)?.code == .cancelled { return }
            detailsError = String(localized: "Could not load the details.")
        }
    }

    private func ignore(_ ip: String) {
        Task {
            guard let api = model.api else { return }
            do {
                try await api.ignore(ip: ip)
                await load()
            } catch {
                detailsError = String(localized: "Could not ignore \(ip).")
            }
        }
    }
}
