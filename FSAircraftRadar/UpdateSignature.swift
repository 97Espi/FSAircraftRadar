import CryptoKit
import Foundation

/// Checks that a downloaded .ipa was signed by the developer, with the same ECDSA P-256 key as the Windows app's
/// setups. The private key stays on the developer's PC; only this public key (x then y, base64) is in the app.
/// What is signed: the product and the version, then the SHA-256 of the file (see tools\sign-ipa.ps1).
enum UpdateSignature {
    static let publicKey = "V1R8YMvlaQjqkLJdBTu+AS6ppmECBqnLryT1Ag9Ncqa6VlbSV7SOMSEaarJMPXEeZdip+yZYaP7O6GQnibykQg=="

    static func message(version: String, sha256: Data) -> Data {
        Data("FSAircraftRadar iPhone ipa \(version)\n".utf8) + sha256
    }

    static func verify(version: String, sha256: Data, signatureBase64: String, publicKey: String = publicKey) -> Bool {
        guard let raw = Data(base64Encoded: publicKey), raw.count == 64,
              let sig = Data(base64Encoded: signatureBase64.trimmingCharacters(in: .whitespacesAndNewlines)),
              sig.count == 64,
              let key = try? P256.Signing.PublicKey(x963Representation: Data([0x04]) + raw),
              let signature = try? P256.Signing.ECDSASignature(rawRepresentation: sig)
        else { return false }
        return key.isValidSignature(signature, for: message(version: version, sha256: sha256))
    }

    /// SHA-256 of a file, read in pieces.
    static func sha256(of file: URL) throws -> Data {
        let handle = try FileHandle(forReadingFrom: file)
        defer { try? handle.close() }
        var hasher = SHA256()
        while let chunk = try handle.read(upToCount: 256 * 1024), !chunk.isEmpty { hasher.update(data: chunk) }
        return Data(hasher.finalize())
    }
}
