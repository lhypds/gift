import SwiftUI

/// hooks.json as the server shows it — credentials taken out — in a box over
/// the list. Read again every ten seconds while it is up, so that an edit
/// made on the server shows without the box being opened again.
struct HooksModal: View {
    @Environment(GiftModel.self) private var model

    let onClose: () -> Void

    @State private var text: String?
    @State private var error: String?

    var body: some View {
        ModalBox(title: "hooks.json", onClose: onClose) {
            if let error {
                Note(text: error).padding(.top, 4)
            } else if let text {
                CodeBox(text: text, wraps: true)
            } else {
                RowSpinner().padding(Compact.inset)
            }
        }
        .task {
            while !Task.isCancelled {
                await load()
                try? await Task.sleep(for: DashboardView.poll)
            }
        }
    }

    private func load() async {
        guard let api = model.api else { return }
        do {
            text = try await api.hooks()
            error = nil
        } catch is CancellationError {
        } catch {
            if text == nil { self.error = String(localized: "Could not load hooks.json.") }
        }
    }
}
