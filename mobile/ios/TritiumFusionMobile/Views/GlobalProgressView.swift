import SwiftUI

struct GlobalProgressView: View {
    var body: some View {
        NavigationStack {
            List {
                Section("Tritium") {
                    Text("No coordinator is connected yet, so no global training progress is available.")
                    Text("Only signed, validated results may be counted as progress. No stats are fabricated in this preview.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
            }
            .navigationTitle("Global Progress")
        }
    }
}
