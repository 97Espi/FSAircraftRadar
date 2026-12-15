import AVFoundation
import Foundation
import UserNotifications

/// Builds the alert tone: two short beeps at `hz`, then a pause. Returned as a WAV file in memory.
enum ToneMaker {
    static func wav(hz: Int, sampleRate: Int = 22050) -> Data {
        let beep = 0.22, gap = 0.12, tail = 0.45
        let total = beep * 2 + gap + tail
        let count = Int(total * Double(sampleRate))
        var samples = [Int16](repeating: 0, count: count)
        func fill(from start: Double) {
            let first = Int(start * Double(sampleRate))
            let length = Int(beep * Double(sampleRate))
            let fade = max(1, Int(0.01 * Double(sampleRate)))
            for i in 0..<length where first + i < count {
                var amp = 0.6
                if i < fade { amp *= Double(i) / Double(fade) }
                if length - i < fade { amp *= Double(length - i) / Double(fade) }
                let v = sin(2 * Double.pi * Double(hz) * Double(i) / Double(sampleRate)) * amp
                samples[first + i] = Int16(v * Double(Int16.max))
            }
        }
        fill(from: 0)
        fill(from: beep + gap)

        var data = Data()
        func put32(_ v: UInt32) { var x = v.littleEndian; data.append(Data(bytes: &x, count: 4)) }
        func put16(_ v: UInt16) { var x = v.littleEndian; data.append(Data(bytes: &x, count: 2)) }
        let byteCount = UInt32(count * 2)
        data.append("RIFF".data(using: .ascii)!)
        put32(36 + byteCount)
        data.append("WAVEfmt ".data(using: .ascii)!)
        put32(16)
        put16(1)
        put16(1)
        put32(UInt32(sampleRate))
        put32(UInt32(sampleRate * 2))
        put16(2)
        put16(16)
        data.append("data".data(using: .ascii)!)
        put32(byteCount)
        for s in samples { put16(UInt16(bitPattern: s)) }
        return data
    }
}

/// Plays alert sounds and posts local notifications. Works while the app is running (on screen or still alive).
@MainActor
final class AlertPlayer: NSObject, UNUserNotificationCenterDelegate {
    private var player: AVAudioPlayer?
    /// True while a sound is playing; the app shows "Stop alert sound".
    var onPlayingChanged: ((Bool) -> Void)?

    override init() {
        super.init()
        UNUserNotificationCenter.current().delegate = self
    }

    /// Asks for permission to show notifications (once; iOS remembers the answer).
    func requestPermission() {
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { _, _ in }
    }

    func play(_ setting: AlertSoundSetting, kind: AlertKind) {
        stop()
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playback, mode: .default, options: [.duckOthers])
            try session.setActive(true)
            let p = try AVAudioPlayer(data: ToneMaker.wav(hz: setting.hz(for: kind)))
            p.numberOfLoops = setting.times == untilStopped ? -1 : max(setting.times, 1) - 1
            p.play()
            player = p
            onPlayingChanged?(true)
            if setting.times != untilStopped {
                let seconds = p.duration * Double(max(setting.times, 1)) + 0.3
                Task { [weak self] in
                    try? await Task.sleep(nanoseconds: UInt64(seconds * 1_000_000_000))
                    if let self, self.player === p, !p.isPlaying { self.stop() }
                }
            }
        } catch {
            player = nil
        }
    }

    /// A short preview of a sound (used by the Test buttons in Settings).
    func preview(_ setting: AlertSoundSetting, kind: AlertKind) {
        play(setting, kind: kind)
    }

    func stop() {
        guard player != nil else { return }
        player?.stop()
        player = nil
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
        onPlayingChanged?(false)
    }

    func notify(title: String, body: String) {
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        let request = UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil)
        UNUserNotificationCenter.current().add(request, withCompletionHandler: nil)
    }

    // Show the banner even while the app is on screen.
    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter, willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        completionHandler([.banner])
    }
}
