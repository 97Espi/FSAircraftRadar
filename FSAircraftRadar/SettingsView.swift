import SwiftUI

struct SettingsView: View {
    @EnvironmentObject var model: AppModel

    private var refreshBinding: Binding<Double> {
        Binding(get: { Double(model.settings.autoRefreshSec) }, set: { model.settings.autoRefreshSec = Int($0.rounded()) })
    }

    private var countBinding: Binding<Double> {
        Binding(get: { Double(model.settings.maxAircraft) }, set: { model.settings.maxAircraft = Int($0.rounded()) })
    }

    private var rangeBinding: Binding<Double> {
        Binding(get: { Double(model.settings.maxRangeNm) }, set: { model.settings.maxRangeNm = Int($0.rounded()) })
    }

    var body: some View {
        Form {
            Section("SimBrief") {
                TextField("SimBrief username or Pilot ID", text: $model.settings.simbriefId)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                Text("Used by the SimBrief button on the main page and by auto-fetch. Digits only = Pilot ID.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                Toggle(
                    "Auto-fetch SimBrief callsign",
                    isOn: Binding(get: { model.settings.autoFetchSimbrief }, set: { model.settings.autoSimbrief = $0 })
                )
                Text("Re-reads your callsign from SimBrief when the app starts and every time you switch to the Callsign tab. On by default once a SimBrief username is filled in.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }

            Section("Auto refresh") {
                Toggle("Auto refresh", isOn: $model.settings.autoRefresh)
                Text("Reloads the traffic by itself while the app is on screen, and straight away each time the app comes back to the foreground. Also the switch on the main page.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                VStack(alignment: .leading) {
                    Text("Refresh every: \(formatInterval(model.settings.autoRefreshSec)) (\(formatInterval(minRefreshSec))–\(formatInterval(maxRefreshSec)))")
                    Slider(
                        value: refreshBinding,
                        in: Double(minRefreshSec)...Double(maxRefreshSec),
                        step: Double(refreshStepSec)
                    )
                    .disabled(!model.settings.autoRefresh)
                }
            }

            Section("List") {
                VStack(alignment: .leading) {
                    Text("Nearest aircraft to show: \(model.settings.maxAircraft) (max \(maxAircraftLimit))")
                    Slider(value: countBinding, in: 1...Double(maxAircraftLimit), step: 1)
                }
                VStack(alignment: .leading) {
                    Text("Maximum range: \(model.settings.maxRangeNm) NM (\(rangeMinNm)–\(rangeMaxNm))")
                    Slider(value: rangeBinding, in: Double(rangeMinNm)...Double(rangeMaxNm), step: Double(rangeStepNm))
                }
                Picker(
                    "Default sorting",
                    selection: Binding(
                        get: { model.settings.defaultSort },
                        set: {
                            model.settings.defaultSort = $0
                            model.sort = $0
                        }
                    )
                ) {
                    ForEach(SortOption.allCases) { option in
                        Text(option.label + (option == .altitude ? " (highest first)" : "")).tag(option)
                    }
                }
            }

            Section("Alerts") {
                Toggle("Top of descent (TOD)", isOn: $model.settings.alertTod)
                Picker("Sound it", selection: $model.settings.todDistanceNm) {
                    ForEach(todDistancesNm, id: \.self) { Text("\($0) NM before TOD").tag($0) }
                }
                Toggle("VATSIM ATC", isOn: $model.settings.alertAtcVatsim)
                Toggle("IVAO ATC", isOn: $model.settings.alertAtcIvao)
                Toggle("Every new controller", isOn: $model.settings.alertEveryAtc)
                Text("Alerts are for the callsign on the main page. TOD uses your SimBrief plan when it is for this callsign, otherwise it is estimated as 3 NM for every 1,000 ft to lose. ATC sounds when a controller comes online within your maximum range (by default only when none was in range before). iPhone limit: alerts only work while the app is open on screen (iOS does not let it keep checking with the screen off).")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }

            soundSection("Top of descent sound", kind: .topOfDescent, sound: $model.settings.todSound)
            soundSection("ATC sound", kind: .atc, sound: $model.settings.atcSound)

            Section("Theme") {
                Picker("Theme", selection: $model.settings.themeMode) {
                    ForEach(ThemeMode.allCases) { Text($0.label).tag($0) }
                }
                .pickerStyle(.inline)
                .labelsHidden()
            }

            Section("IVAO (optional)") {
                SecureField("IVAO API key", text: $model.settings.ivaoApiKey)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                Text("A key is built into the app; type your own here to use that one instead. IVAO's public feed has no pilot names. With a key, a pilot's or controller's real name is shown if they allow sharing it, together with their public nickname if they set one; otherwise the VID is shown.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }

            Section("About") {
                Text("FS Aircraft Radar").font(.body)
                Text("Version \(model.currentVersion)")
                Link("Created by 97Espi", destination: URL(string: "https://www.youtube.com/@97espi")!)
                Button("Version changes") { model.showFullChangelog() }
                UpdateSection(updates: model.updates)
            }
        }
        .navigationTitle("Settings")
        .navigationBarTitleDisplayMode(.inline)
    }

    @ViewBuilder
    private func soundSection(_ title: String, kind: AlertKind, sound: Binding<AlertSoundSetting>) -> some View {
        Section(title) {
            Picker("Sound", selection: sound.kind) {
                ForEach(SoundKind.allCases) { Text($0.label).tag($0) }
            }
            .pickerStyle(.segmented)
            if sound.wrappedValue.kind == .tone {
                VStack(alignment: .leading) {
                    Text("Pitch: \(sound.wrappedValue.toneHz) Hz (\(minToneHz)–\(maxToneHz))")
                    Slider(
                        value: Binding(
                            get: { Double(sound.wrappedValue.toneHz) },
                            set: { sound.wrappedValue.toneHz = Int($0.rounded()) }
                        ),
                        in: Double(minToneHz)...Double(maxToneHz), step: 10
                    )
                }
            }
            Picker("Plays", selection: sound.times) {
                ForEach(soundTimesChoices, id: \.self) { Text(soundTimesLabel($0)).tag($0) }
            }
            Button("Test sound") { model.testSound(kind) }
            if model.alertSoundPlaying {
                Button("Stop alert sound", role: .destructive) { model.stopAlertSound() }
            }
        }
    }
}
