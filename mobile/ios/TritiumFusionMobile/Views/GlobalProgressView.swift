import SwiftUI

struct GlobalProgressView: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        NavigationStack {
            List {
                Section("Tritium") {
                    if model.networkConsentGranted && !model.coordinatorURLString.isEmpty {
                        Text("A coordinator is configured. This build does not yet provide a verified global progress feed.")
                        Text(model.networkStatusText).font(.footnote).foregroundStyle(.secondary)
                    } else {
                        Text("No coordinator is connected, so no global training progress is available.")
                    }
                    Text("Only signed, validated results may be counted as progress. No stats are fabricated in this preview.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
            }
            .navigationTitle("Global Progress")
        }
    }
}
