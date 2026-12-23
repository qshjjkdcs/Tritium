import SwiftUI

struct AboutView: View {
    var body: some View {
        NavigationStack {
            List {
                Section("Tritium Fusion Mobile") {
                    Text("Volunteer your spare iPhone or iPad compute time to help train and test the open-source Tritium chess engine.")
                    Text("This is a development build. The local demo works offline. Optional coordinator tasks are sent only after you enter a coordinator URL, enable network consent and press Run one coordinator task.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                Section("Privacy") {
                    Text("No contacts, location, browsing history or private files are read. No third-party tracking or advertising. With network consent and a coordinator URL, the app sends the device identifier used for worker registration, app/profile data, task data and results to that coordinator. Nothing is sent by default.")
                        .font(.footnote)
                }
                Section("Volunteer control") {
                    Text("Nothing runs until you give explicit consent and press Start. Pause or Stop at any time. iOS may schedule a small local background evaluation after consent, decides when it runs, and may suspend it.")
                        .font(.footnote)
                }
            }
            .navigationTitle("About")
        }
    }
}
