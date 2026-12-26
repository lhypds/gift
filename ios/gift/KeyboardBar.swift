import SwiftUI
import UIKit

extension View {
    /// A button over the keyboard, whichever field under this view brings it
    /// up, at its right, that puts the keyboard away — the keyboard itself
    /// has nothing for that over a field of several lines, where Return
    /// only starts a new one. Put on the root of a screen once; every field
    /// under it has the button.
    func keyboardBar() -> some View {
        background(KeyboardBarInstaller().frame(width: 0, height: 0).allowsHitTesting(false))
    }
}

/// The keyboard, wherever it is up under a `keyboardBar`.
enum Keyboard {
    /// Puts it away: what the bar's button does, and what a menu does before it
    /// drops, so that it is not behind the keyboard.
    static func hide() {
        KeyboardBar.shown?.responder?.resignFirstResponder()
    }
}

/// An empty view in the screen's hierarchy, for the window it is in: when a
/// field in that window takes the keyboard, it is given the bar.
private struct KeyboardBarInstaller: UIViewRepresentable {
    func makeUIView(context: Context) -> Installer { Installer() }
    func updateUIView(_ view: Installer, context: Context) {}

    final class Installer: UIView {
        private let bar = KeyboardBar()

        override init(frame: CGRect) {
            super.init(frame: frame)
            isUserInteractionEnabled = false
            // The field says when it starts, with itself; the keyboard says
            // when it comes up, which is also when the first responder
            // changes from one field to another with the keyboard up.
            let center = NotificationCenter.default
            center.addObserver(self, selector: #selector(began(_:)), name: UITextField.textDidBeginEditingNotification, object: nil)
            center.addObserver(self, selector: #selector(began(_:)), name: UITextView.textDidBeginEditingNotification, object: nil)
            center.addObserver(self, selector: #selector(keyboardWillShow), name: UIResponder.keyboardWillShowNotification, object: nil)
        }

        required init?(coder: NSCoder) { fatalError() }

        @objc private func began(_ notification: Notification) {
            guard let field = notification.object as? UIView, field.window === window else { return }
            attach(to: field)
        }

        @objc private func keyboardWillShow() {
            guard let field = window?.firstResponder else { return }
            attach(to: field)
        }

        /// Hangs the bar under the field's keyboard — only a text field or
        /// view takes one — and remembers the field as what the button puts away.
        private func attach(to field: UIView) {
            let had: UIView?
            switch field {
            case let text as UITextField:
                had = text.inputAccessoryView
                text.inputAccessoryView = bar
            case let text as UITextView:
                had = text.inputAccessoryView
                text.inputAccessoryView = bar
            default:
                return
            }
            bar.responder = field
            KeyboardBar.shown = bar
            if had !== bar { field.reloadInputViews() }
        }
    }
}

/// The bar itself: nothing but a round button at its right, the system's
/// glass where it has it, standing a little clear of the keys.
final class KeyboardBar: UIView {
    /// The button's side.
    static let side: CGFloat = 40
    /// From the button down to the keyboard.
    static let lift: CGFloat = 10
    /// The one over the keyboard now, for `Keyboard.hide`.
    static weak var shown: KeyboardBar?
    /// The field whose keyboard this is over.
    weak var responder: UIResponder?

    init() {
        let width: CGFloat = 320
        super.init(frame: CGRect(x: 0, y: 0, width: width, height: Self.side + Self.lift))
        autoresizingMask = .flexibleWidth
        backgroundColor = .clear

        var look: UIButton.Configuration
        if #available(iOS 26.0, *) {
            look = .glass()
        } else {
            look = .gray()
            look.baseBackgroundColor = .white
        }
        look.image = UIImage(systemName: "keyboard.chevron.compact.down")
        look.preferredSymbolConfigurationForImage = UIImage.SymbolConfiguration(pointSize: 15, weight: .regular)
        look.baseForegroundColor = .black
        look.cornerStyle = .capsule
        let hide = UIButton(configuration: look)
        hide.accessibilityLabel = String(localized: "Hide keyboard")
        hide.addTarget(self, action: #selector(done), for: .touchUpInside)
        hide.frame = CGRect(x: width - Compact.margin - Self.side, y: 0, width: Self.side, height: Self.side)
        hide.autoresizingMask = [.flexibleLeftMargin, .flexibleBottomMargin]
        addSubview(hide)
    }

    required init?(coder: NSCoder) { fatalError() }

    @objc private func done() {
        responder?.resignFirstResponder()
    }
}

private extension UIView {
    /// The view in this one that has the keyboard, where one has.
    var firstResponder: UIView? {
        if isFirstResponder { return self }
        for view in subviews {
            if let found = view.firstResponder { return found }
        }
        return nil
    }
}
