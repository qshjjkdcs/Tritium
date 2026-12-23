import SwiftUI

struct SettingsView: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        NavigationStack {
            Form {
                Section("Volunteer consent") {
                    Toggle("I consent to voluntary CPU/GPU training work", isOn: $model.consentGranted)
                    Text("Work only runs after you press Start. You can pause or stop at any time. Tritium does not collect contacts, location, browsing history or private files.")
                        .font(.footnote)
                }
                Section("Contribution profile") {
                    Picker("Profile", selection: $model.profile) {
                        ForEach(ContributionProfile.allCases) { p in
                            Text(p.title).tag(p)
                        }
                    }
                    Text(model.profile.detail).font(.footnote).foregroundStyle(.secondary)
                }
                Section("Resource protection") {
                    Toggle("Wi-Fi only", isOn: $model.wifiOnly)
                    Toggle("Allow cellular data", isOn: $model.cellularAllowed)
                    Toggle("Charge only", isOn: $model.chargeOnly)
                    Text("iOS schedules background work. Low Power Mode, thermal pressure and memory pressure can pause or end a session.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                Section("Coordinator (optional, experimental)") {
                    Toggle("Allow network access for coordinator tasks",
                           isOn: $model.networkConsentGranted)
                    TextField("Coordinator URL (https://…)", text: $model.coordinatorURLString)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .keyboardType(.URL)
                    TextField("Task signing key (base64url, optional)",
                              text: $model.taskSigningPublicKeyBase64)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    Text("No coordinator is configured by default. Nothing is sent unless you enable network consent and press Run one coordinator task.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
            }
            .navigationTitle("Settings")
        }
    }
}
