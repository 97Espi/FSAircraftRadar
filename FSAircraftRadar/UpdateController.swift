import Foundation

/// Where "Update now" stands.
enum UpdatePhase: Equatable {
    case idle
    case downloading(Double)
    case verifying
    /// The checked file is ready to be handed to AltStore / Files.
    case ready(URL)
    case error(String)
}

/// Runs the update check (at start and each time About is opened) and "Update now". The check downloads and
/// installs nothing. "Update now" downloads the .ipa and its .sig, installs only a file whose signature checks out
/// against the public key built into the app, and then hands it to AltStore / Files: an iPhone app cannot install
/// an app by itself, the user's signing tool does that.
@MainActor
final class UpdateController: ObservableObject {
    @Published private(set) var status: UpdateStatus = .notChecked
    @Published private(set) var phase: UpdatePhase = .idle
    /// True when the start-up check found a newer version and the user has not answered the notice yet.
    @Published private(set) var noticePending = false

    private let current: String
    private let fetchPage: () async throws -> String
    private var started = false
    private var checkTask: Task<Void, Never>? = nil
    private var updateTask: Task<Void, Never>? = nil

    init(current: String, fetchPage: @escaping () async throws -> String = UpdateCheck.fetchPage) {
        self.current = current
        self.fetchPage = fetchPage
        cleanUpDownloads()
    }

    /// The start-up check, in the background. Only a newer version shows a notice.
    func onAppStart() {
        if started { return }
        started = true
        check(notify: true)
    }

    /// About was opened.
    func onAboutOpened() { check(notify: false) }

    func dismissNotice() { noticePending = false }

    private func check(notify: Bool) {
        if case .checking = status { return }
        if case .downloading = phase { return }
        status = .checking
        checkTask = Task { [self] in
            let result = await UpdateCheck.check(current: current, fetch: fetchPage)
            if Task.isCancelled { return }
            status = result
            if notify, case .available = result { noticePending = true }
        }
    }

    // MARK: Update now

    var canUpdateNow: Bool {
        if case let .available(_, ipa, sig) = status, ipa != nil, sig != nil { return true }
        return false
    }

    func updateNow() {
        guard case let .available(version, ipaId, sigId) = status, let ipaId, let sigId else {
            phase = .error("This update has no signature file in the download folder, so it was not downloaded.")
            return
        }
        if case .downloading = phase { return }
        noticePending = false
        phase = .downloading(0)
        updateTask = Task { [self] in
            let file = Self.downloadFolder.appendingPathComponent(UpdateCheck.ipaName(version))
            do {
                let sig = try await UpdateDownload.downloadText(fileId: sigId)
                try await UpdateDownload.download(fileId: ipaId, to: file) { [weak self] p in
                    Task { @MainActor in self?.phase = .downloading(p) }
                }
                phase = .verifying
                let hash = try UpdateSignature.sha256(of: file)
                guard UpdateSignature.verify(version: version, sha256: hash, signatureBase64: sig) else {
                    try? FileManager.default.removeItem(at: file)
                    throw UpdateError("The downloaded file is not signed by the developer, so it was deleted and not used.")
                }
                phase = .ready(file)
            } catch is CancellationError {
                try? FileManager.default.removeItem(at: file)
                phase = .idle
            } catch {
                try? FileManager.default.removeItem(at: file)
                phase = .error(error.localizedDescription)
            }
        }
    }

    func cancelUpdate() {
        updateTask?.cancel()
        phase = .idle
    }

    func finishedSharing() { phase = .idle }

    private static var downloadFolder: URL {
        FileManager.default.temporaryDirectory.appendingPathComponent("updates", isDirectory: true)
    }

    private func cleanUpDownloads() {
        try? FileManager.default.removeItem(at: Self.downloadFolder)
    }
}
