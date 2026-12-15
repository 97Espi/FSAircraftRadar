import Foundation

/// What the update check currently knows; Settings > About shows it.
enum UpdateStatus: Equatable {
    case notChecked
    case checking
    /// `ipaId` / `sigId` are the Drive file ids of the new .ipa and its .sig, when the page gives them.
    case available(version: String, ipaId: String?, sigId: String?)
    case latest
    case failed
}

/// Looks in the app's shared Google Drive folder for a newer release. The check itself downloads and installs
/// nothing (`UpdateDownload` does, only after "Update now"), and no key, token or account is sent. The newest
/// version is the highest one named by a release file in the folder.
enum UpdateCheck {
    static let folderId = "1SlOdv4j_OkUG0YYvGyTvSPwDj4itFXvr"

    /// The folder, to open in a browser.
    static let pageUrl = "https://drive.google.com/drive/folders/\(folderId)?usp=sharing"

    /// A plain page that names the folder's files without signing in (not an official Google API).
    private static let listingUrl = "https://drive.google.com/embeddedfolderview?id=\(folderId)"

    private static let releaseFile = try! NSRegularExpression(pattern: #"FSAircraftRadar-v(\d{1,6}\.\d{1,6}\.\d{1,6})\.ipa"#)
    private static let entry = try! NSRegularExpression(
        pattern: #"id="entry-([^"]+)".*?flip-entry-title">([^<]*)<"#, options: [.dotMatchesLineSeparators]
    )

    static func ipaName(_ version: String) -> String { "FSAircraftRadar-v\(version).ipa" }
    static func sigName(_ version: String) -> String { ipaName(version) + ".sig" }

    /// Downloads the folder listing (15 s limit).
    static func fetchPage() async throws -> String {
        var request = URLRequest(url: URL(string: listingUrl)!)
        request.timeoutInterval = 15
        request.setValue("FSAircraftRadar", forHTTPHeaderField: "User-Agent")
        let (data, response) = try await URLSession.shared.data(for: request)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw AppError("HTTP error")
        }
        return String(decoding: data, as: UTF8.self)
    }

    /// The highest version named on the page, or nil when it names none.
    static func newestIn(_ page: String) -> String? {
        let range = NSRange(page.startIndex..., in: page)
        let versions = releaseFile.matches(in: page, range: range).compactMap { m -> String? in
            Range(m.range(at: 1), in: page).map { String(page[$0]) }
        }
        return versions.max { compareVersions($0, $1) < 0 }
    }

    /// The Drive file id of the file called `name`, or nil when the page does not give it.
    static func fileId(in page: String, named name: String) -> String? {
        let range = NSRange(page.startIndex..., in: page)
        for m in entry.matches(in: page, range: range) {
            guard let t = Range(m.range(at: 2), in: page), let i = Range(m.range(at: 1), in: page) else { continue }
            if page[t].trimmingCharacters(in: .whitespaces) == name { return String(page[i]) }
        }
        return nil
    }

    /// Compares number by number, so that 1.0.10 comes after 1.0.9.
    static func compareVersions(_ a: String, _ b: String) -> Int {
        let left = a.split(separator: ".").map { Int($0) ?? 0 }
        let right = b.split(separator: ".").map { Int($0) ?? 0 }
        for i in 0..<max(left.count, right.count) {
            let l = i < left.count ? left[i] : 0
            let r = i < right.count ? right[i] : 0
            if l != r { return l < r ? -1 : 1 }
        }
        return 0
    }

    /// One check against the installed version. A page that can't be read, or that names no version, is
    /// `.failed`, never "latest".
    static func check(current: String, fetch: () async throws -> String = fetchPage) async -> UpdateStatus {
        do {
            let page = try await fetch()
            guard let newest = newestIn(page) else { return .failed }
            if compareVersions(newest, current) > 0 {
                return .available(
                    version: newest,
                    ipaId: fileId(in: page, named: ipaName(newest)),
                    sigId: fileId(in: page, named: sigName(newest))
                )
            }
            return .latest
        } catch {
            return .failed
        }
    }
}
