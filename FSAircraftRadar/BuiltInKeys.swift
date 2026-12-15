// The committed file holds no key. The GitHub build overwrites it with the IVAO key from the repository
// secret IVAO_API_KEY (see .github/workflows/build-ios.yml); never put a key in here by hand.
enum BuiltInKeys {
    static let ivaoApiKey = ""
}
