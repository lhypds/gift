import SwiftUI
import UIKit

@main
struct GiftApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    @State private var model = GiftModel.shared

    init() {
        // No bar down the side of anything that scrolls up and down.
        UIScrollView.appearance().showsVerticalScrollIndicator = false
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model)
                .giftLook()
                .keyboardBar()
        }
    }
}

struct RootView: View {
    @Environment(GiftModel.self) private var model

    var body: some View {
        // The dashboard is the app; where no server has let this phone in,
        // the way in stands over it, in the middle, until one has.
        DashboardView()
            .overlay {
                if !model.isConnected || model.shut {
                    // In the middle as it first stands, and held by its top
                    // from then on: what opens in it opens downwards.
                    GeometryReader { window in
                        ZStack(alignment: .top) {
                            Color.black.opacity(0.25).ignoresSafeArea()
                            ConnectView()
                                .padding(.top, max(Compact.margin, (window.size.height - ConnectView.closedHeight) / 2))
                        }
                        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
                    }
                    .transaction { $0.animation = nil }
                }
            }
    }
}
