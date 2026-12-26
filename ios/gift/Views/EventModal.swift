import SwiftUI

/// What an event's hooks did, in a box over the list: each run under its
/// hook's name, with how it ended and what it printed. One delivery can fan
/// out to several hooks, so no single hook owns the title: it counts them.
struct EventModal: View {
    let event: GiftEvent
    let onClose: () -> Void

    private var title: String {
        switch event.runs.count {
        case 0: return event.source?.label ?? event.event
        case 1: return String(localized: "1 hook run")
        default: return String(localized: "\(event.runs.count) hook runs")
        }
    }

    var body: some View {
        ModalBox(title: title, onClose: onClose) {
            if event.runs.isEmpty {
                Note(text: String(localized: "No hook ran for this event."))
                    .padding(.top, 4)
            } else if event.runs.count == 1 {
                // The only one has the whole box.
                run(event.runs[0])
            } else {
                ScrollView {
                    VStack(alignment: .leading, spacing: 14) {
                        ForEach(Array(event.runs.enumerated()), id: \.offset) { _, each in
                            run(each).frame(height: height(of: each))
                        }
                    }
                }
            }
        }
    }

    /// How tall one of several runs stands: as tall as what it printed, up
    /// to a box that leaves the next one's name in sight. One that failed to
    /// start has no box, and is as tall as its two lines.
    private func height(of run: HookRun) -> CGFloat? {
        guard run.error == nil else { return nil }
        let lines = run.plainOutput.split(separator: "\n", omittingEmptySubsequences: false).count
        return 48 + min(260, CGFloat(max(lines, 1)) * 16 + 22)
    }

    private func run(_ run: HookRun) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            VStack(alignment: .leading, spacing: 1) {
                Text(verbatim: run.hook)
                    .fontWeight(.semibold)
                Text(verbatim: run.status)
                    .font(Compact.small)
                    .foregroundStyle(.secondary)
            }
            .padding(.horizontal, Compact.inset)
            // One that failed to start printed nothing: there is no box.
            if run.error == nil {
                // A log's news is at its end: the box opens there.
                CodeBox(text: run.output.isEmpty ? String(localized: "(no output)") : run.plainOutput, fromEnd: true)
            }
        }
    }
}
