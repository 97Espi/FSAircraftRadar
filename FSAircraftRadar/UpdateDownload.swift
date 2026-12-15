import Foundation

/// A problem the user can be told about in plain words. Nothing was installed.
struct UpdateError: LocalizedError {
    let text: String
    init(_ text: String) { self.text = text }
    var errorDescription: String? { text }
}

/// Downloads a newer .ipa (and its .sig) from the shared Google Drive folder, only after the user tapped
/// "Update now". No key, token or account is sent.
enum UpdateDownload {
    static let minBytes = 100 * 1024
    static let maxBytes = 200 * 1024 * 1024
    private static let maxPageBytes = 1024 * 1024
    /// Only these hosts are followed when Drive asks to confirm a download.
    private static let driveHosts: Set<String> = ["drive.usercontent.google.com", "drive.google.com"]

    private static func request(_ url: String) throws -> URLRequest {
        guard let u = URL(string: url) else { throw UpdateError("Bad download address.") }
        var r = URLRequest(url: u)
        r.timeoutInterval = 30 // nothing for this long and the download is given up
        r.setValue("FSAircraftRadar", forHTTPHeaderField: "User-Agent")
        return r
    }

    /// Saves the Drive file `fileId` as `target`. Throws `UpdateError` (leaving nothing behind) when it can't.
    static func download(fileId: String, to target: URL, onProgress: @escaping (Double) -> Void) async throws {
        let fm = FileManager.default
        try fm.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
        let part = target.appendingPathExtension("part")
        defer { try? fm.removeItem(at: part) } // already moved when all went well
        var url = "https://drive.usercontent.google.com/download?id=\(encode(fileId))&export=download&confirm=t"
        var step = 0
        while true {
            let (bytes, response) = try await URLSession.shared.bytes(for: request(url))
            guard let http = response as? HTTPURLResponse else { throw UpdateError("No answer from Google Drive.") }
            guard (200..<300).contains(http.statusCode) else {
                throw UpdateError("Google Drive did not give the file (\(http.statusCode)).")
            }
            if (http.mimeType ?? "") == "text/html" {
                // Drive's "can't scan for viruses" page: one more request, with its own form.
                var page = Data()
                for try await b in bytes {
                    page.append(b)
                    if page.count > maxPageBytes { break }
                }
                guard step == 0, let next = confirmUrl(String(decoding: page, as: UTF8.self)) else {
                    throw UpdateError("Google Drive gave a web page instead of the file.")
                }
                step += 1
                url = next
                continue
            }
            try await save(bytes, expected: http.expectedContentLength, to: part, onProgress: onProgress)
            let size = (try? fm.attributesOfItem(atPath: part.path)[.size] as? Int) ?? 0
            if size < minBytes { throw UpdateError("The downloaded file is too small to be the app.") }
            try? fm.removeItem(at: target)
            do { try fm.moveItem(at: part, to: target) } catch { throw UpdateError("The download could not be saved.") }
            return
        }
    }

    /// A small text file (the .sig) as text.
    static func downloadText(fileId: String) async throws -> String {
        let tmp = FileManager.default.temporaryDirectory.appendingPathComponent("sig-\(UUID().uuidString).txt")
        defer { try? FileManager.default.removeItem(at: tmp) }
        let url = "https://drive.usercontent.google.com/download?id=\(encode(fileId))&export=download&confirm=t"
        let (data, response) = try await URLSession.shared.data(for: request(url))
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode), data.count < 4096,
              (http.mimeType ?? "") != "text/html"
        else { throw UpdateError("Could not read the signature file.") }
        return String(decoding: data, as: UTF8.self)
    }

    private static func save(
        _ bytes: URLSession.AsyncBytes, expected: Int64, to part: URL, onProgress: (Double) -> Void
    ) async throws {
        let tooLarge = UpdateError("The file in the download folder is larger than expected.")
        if expected > Int64(maxBytes) { throw tooLarge }
        FileManager.default.createFile(atPath: part.path, contents: nil)
        let out = try FileHandle(forWritingTo: part)
        defer { try? out.close() }
        var buffer = Data()
        var done = 0
        var shown = -1
        for try await byte in bytes {
            try Task.checkCancellation()
            buffer.append(byte)
            done += 1
            if done > maxBytes { throw tooLarge }
            if buffer.count >= 64 * 1024 {
                try out.write(contentsOf: buffer)
                buffer.removeAll(keepingCapacity: true)
                if expected > 0 {
                    let percent = min(Int(Int64(done) * 100 / expected), 100)
                    if percent != shown {
                        shown = percent
                        onProgress(Double(percent) / 100)
                    }
                }
            }
        }
        try out.write(contentsOf: buffer)
        if expected >= 0 && Int64(done) < expected { throw UpdateError("The download was cut off. Try again.") }
    }

    private static func encode(_ v: String) -> String {
        v.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? v
    }

    private static func decode(_ v: String) -> String {
        v.replacingOccurrences(of: "&quot;", with: "\"").replacingOccurrences(of: "&#39;", with: "'")
            .replacingOccurrences(of: "&amp;", with: "&")
    }

    /// The address in Drive's confirm page, or nil when it has none or it points anywhere but Drive over https.
    static func confirmUrl(_ page: String) -> String? {
        guard let formRe = try? NSRegularExpression(pattern: #"<form[^>]*action="([^"]+)""#, options: .caseInsensitive),
              let m = formRe.firstMatch(in: page, range: NSRange(page.startIndex..., in: page)),
              let r = Range(m.range(at: 1), in: page)
        else { return nil }
        let action = decode(String(page[r]))
        guard let u = URL(string: action), u.scheme == "https", let host = u.host, driveHosts.contains(host) else { return nil }
        guard let inputRe = try? NSRegularExpression(pattern: #"<input[^>]*type="hidden"[^>]*>"#, options: .caseInsensitive),
              let nameRe = try? NSRegularExpression(pattern: #"name="([^"]*)""#),
              let valueRe = try? NSRegularExpression(pattern: #"value="([^"]*)""#)
        else { return nil }
        func first(_ re: NSRegularExpression, in s: String) -> String? {
            guard let mm = re.firstMatch(in: s, range: NSRange(s.startIndex..., in: s)),
                  let rr = Range(mm.range(at: 1), in: s) else { return nil }
            return String(s[rr])
        }
        var fields: [String] = []
        for input in inputRe.matches(in: page, range: NSRange(page.startIndex..., in: page)) {
            guard let ir = Range(input.range, in: page) else { continue }
            let tag = String(page[ir])
            guard let name = first(nameRe, in: tag) else { continue }
            let value = first(valueRe, in: tag) ?? ""
            fields.append("\(encode(decode(name)))=\(encode(decode(value)))")
        }
        if fields.isEmpty { return nil }
        let base = action.split(separator: "?", maxSplits: 1, omittingEmptySubsequences: false).first.map(String.init) ?? action
        return base + "?" + fields.joined(separator: "&")
    }
}
