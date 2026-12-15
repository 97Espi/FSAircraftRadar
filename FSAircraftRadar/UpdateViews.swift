import SwiftUI
import UIKit

/// The iOS share sheet, for handing the checked .ipa to AltStore or Files.
struct ActivityView: UIViewControllerRepresentable {
    let items: [Any]
    let onDone: () -> Void

    func makeUIViewController(context: Context) -> UIActivityViewController {
        let vc = UIActivityViewController(activityItems: items, applicationActivities: nil)
        vc.completionWithItemsHandler = { _, _, _, _ in onDone() }
        return vc
    }

    func updateUIViewController(_ vc: UIActivityViewController, context: Context) {}
}

/// Settings > About: the update status and "Update now".
struct UpdateSection: View {
    @ObservedObject var updates: UpdateController
    @Environment(\.openURL) private var openURL

    var body: some View {
        Group {
            statusRow
            actions
            if case let .error(text) = updates.phase {
                Text(text).font(.footnote).foregroundStyle(.red)
            }
        }
        .task { updates.onAboutOpened() }
    }

    @ViewBuilder
    private var statusRow: some View {
        switch updates.status {
        case .notChecked: Text("Update: not checked yet").foregroundStyle(.secondary)
        case .checking: HStack { ProgressView(); Text("Checking for a new version…") }
        case let .available(version, _, _): Text("Version \(version) is available").bold()
        case .latest: Text("You have the latest version")
        case .failed: Text("Could not check for a new version").foregroundStyle(.secondary)
        }
    }

    @ViewBuilder
    private var actions: some View {
        switch updates.phase {
        case let .downloading(p):
            VStack(alignment: .leading) {
                ProgressView(value: p)
                Text("Downloading… \(Int(p * 100))%").font(.footnote).foregroundStyle(.secondary)
            }
            Button("Cancel", role: .cancel) { updates.cancelUpdate() }
        case .verifying:
            HStack { ProgressView(); Text("Checking the signature…") }
        default:
            if case .available = updates.status {
                if updates.canUpdateNow {
                    Button("Update now") { updates.updateNow() }
                    Text("Downloads the update, checks that it is signed by the developer, then opens the share sheet: choose AltStore (or Files, to sign it with Sideloadly). iOS does not let an app install itself.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                Button("Open download page") {
                    if let url = URL(string: UpdateCheck.pageUrl) { openURL(url) }
                }
            }
            if case .checking = updates.status {} else {
                Button("Check again") { updates.onAboutOpened() }
            }
        }
    }
}

private struct ShareItem: Identifiable, Equatable {
    let url: URL
    var id: String { url.absoluteString }
}

/// The notice at start-up: only for a newer version, after the version-changes window.
struct UpdateNotice: ViewModifier {
    @ObservedObject var updates: UpdateController
    let blocked: Bool
    @Environment(\.openURL) private var openURL

    private var version: String {
        if case let .available(v, _, _) = updates.status { return v }
        return ""
    }

    @State private var sharing: URL? = nil

    func body(content: Content) -> some View {
        content
        .overlay(alignment: .top) { banner }
        .sheet(item: Binding(
            get: { sharing.map { ShareItem(url: $0) } },
            set: { if $0 == nil { sharing = nil } }
        )) { item in
            ActivityView(items: [item.url]) {
                sharing = nil
                updates.finishedSharing()
            }
        }
        .onChange(of: updates.phase) { _, phase in
            if case let .ready(url) = phase { sharing = url }
        }
        .alert(
            "Update available",
            isPresented: Binding(
                get: { updates.noticePending && !blocked },
                set: { if !$0 { updates.dismissNotice() } }
            )
        ) {
            if updates.canUpdateNow {
                Button("Update now") { updates.updateNow() }
            }
            Button("Open download page") {
                if let url = URL(string: UpdateCheck.pageUrl) { openURL(url) }
                updates.dismissNotice()
            }
            Button("Later", role: .cancel) { updates.dismissNotice() }
        } message: {
            Text("Version \(version) is available. Settings > About shows how to install it.")
        }
    }
}

extension UpdateNotice {
    @ViewBuilder
    fileprivate var banner: some View {
        switch updates.phase {
        case let .downloading(p):
            Text("Downloading the update… \(Int(p * 100))%")
                .font(.footnote).padding(.horizontal, 12).padding(.vertical, 6)
                .background(.thinMaterial, in: Capsule()).padding(.top, 4)
        case .verifying:
            Text("Checking the signature…")
                .font(.footnote).padding(.horizontal, 12).padding(.vertical, 6)
                .background(.thinMaterial, in: Capsule()).padding(.top, 4)
        case let .error(text):
            Text(text)
                .font(.footnote).foregroundStyle(.red).multilineTextAlignment(.center)
                .padding(.horizontal, 12).padding(.vertical, 6)
                .background(.thinMaterial, in: RoundedRectangle(cornerRadius: 12))
                .padding(.top, 4).padding(.horizontal, 12)
                .onTapGesture { updates.finishedSharing() }
        default:
            EmptyView()
        }
    }
}
