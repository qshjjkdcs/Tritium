import SwiftUI

struct AboutView: View {
    var body: some View {
        NavigationStack {
            List {
                Section("Tritium Fusion Mobile") {
                    Text("Volunteer your spare iPhone or iPad compute time to help train and test the open-source Tritium chess engine.")
                    Text("This is a source-preview build: training, networking and background scheduling are not connected yet.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                Section("Privacy") {
                    Text("No contacts, location, browsing history or private files are collected. No third-party tracking or advertising.")
                        .font(.footnote)
                }
                Section("Volunteer control") {
                    Text("Nothing runs until you give explicit consent and press Start. Pause or Stop at any time. iOS may suspend background work.")
                        .font(.footnote)
                }
            }
            .navigationTitle("About")
        }
    }
}
