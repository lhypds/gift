import SwiftUI

/// The way in, in a box over the dashboard: the server's address first, which
/// says whether it is gift's and whether it is locked, then — only where it
/// is — the dashboard's password, as the website asks for it.
struct ConnectView: View {
    @Environment(GiftModel.self) private var model

    @State private var server = ""
    @State private var password = ""
    /// The server is locked: the password is asked for.
    @State private var asking = false
    @State private var busy = false
    @State private var error: String?
    @FocusState private var focus: Field?

    private enum Field { case server, password }

    /// How tall the box is as it first stands: the address, the line under
    /// it and the button, with the gaps between and the margin round them.
    static let closedHeight: CGFloat = Compact.row * 2 + 16 + Compact.gap * 2 + Compact.margin * 2

    private var ready: Bool {
        guard !busy, !server.trimmingCharacters(in: .whitespaces).isEmpty else { return false }
        return !asking || !password.isEmpty
    }

    var body: some View {
        VStack(alignment: .leading, spacing: Compact.gap) {
            // The fields, in one white box, a line between the two.
            VStack(spacing: 0) {
                TextField("gift.example.com", text: $server)
                    .keyboardType(.URL)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .textContentType(.URL)
                    .focused($focus, equals: .server)
                    .submitLabel(.next)
                    .onSubmit(go)
                    .onChange(of: server) {
                        // Another address is another server: whether it is
                        // locked is asked again.
                        asking = model.shut && server == model.server
                        error = nil
                    }
                    .compactRow()
                if asking {
                    Divider().padding(.leading, Compact.inset)
                    SecureField("Password", text: $password)
                        .textContentType(.password)
                        .focused($focus, equals: .password)
                        .submitLabel(.go)
                        .onSubmit(go)
                        .compactRow()
                }
            }
            .background(Color.white, in: RoundedRectangle(cornerRadius: Compact.corner))

            Group {
                if asking {
                    Text("This server is locked.")
                } else {
                    Text("The address of your gift server.")
                }
            }
            .font(Compact.small)
            .foregroundStyle(.secondary)
            .padding(.horizontal, Compact.inset)

            BlackButton(title: asking ? "Unlock" : "Connect", ready: ready, busy: busy, action: go)

            if let error {
                Text(verbatim: error)
                    .font(Compact.small)
                    .foregroundStyle(.red)
                    .padding(.horizontal, Compact.inset)
            }
        }
        .font(Compact.font)
        .compactBox()
        .transaction { $0.animation = nil }
        .onAppear {
            // Locked out of a server already chosen: only its password is
            // wanted. Otherwise the address.
            server = model.server
            asking = model.shut
            focus = asking ? .password : .server
        }
    }

    private func go() {
        guard ready else { return }
        busy = true
        error = nil
        Task {
            defer { busy = false }
            do {
                if !asking, try await model.probe(server) {
                    asking = true
                    focus = .password
                } else {
                    try await model.connect(server, password: asking ? password : nil)
                    password = ""
                }
            } catch {
                self.error = error.localizedDescription
                if asking { password = "" }
            }
        }
    }
}
