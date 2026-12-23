import SwiftUI

struct HomeView: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: 20) {
                Text("Tritium Fusion Mobile")
                    .font(.largeTitle.bold())
                Text("Volunteer your spare iPhone or iPad computing time to help train and test the Tritium chess engine.")
                    .foregroundStyle(.secondary)

                VStack(alignment: .leading, spacing: 8) {
                    Label(model.isRunning ? "Contributing" : "Not contributing", systemImage: "cpu")
                        .font(.headline)
                    Text(model.statusText).foregroundStyle(.secondary)
                }
                .padding()
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(.thinMaterial, in: RoundedRectangle(cornerRadius: 16))

                if !model.consentGranted {
                    Text("Training is off until you review and give explicit consent in Settings. Nothing runs in the background without your permission.")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }

                HStack {
                    Button("Start") { model.start() }
                        .buttonStyle(.borderedProminent)
                        .disabled(!model.consentGranted || model.isRunning)
                    Button("Pause") { model.pause() }
                        .disabled(!model.isRunning)
                    Button("Stop") { model.stop() }
                        .disabled(!model.isRunning)
                }

                Text("Contribution profile: \(model.profile.title)")
                    .font(.subheadline)
                if let evaluation = model.lastEvaluation {
                    Text("Last standalone demo evaluation: \(evaluation) (side-to-move, static NNUE).")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                if model.networkConsentGranted && !model.coordinatorURLString.isEmpty {
                    Divider()
                    Text("Optional network task").font(.headline)
                    Button(model.isNetworkRunning ? "Running…" : "Run one coordinator task") {
                        Task { await model.runOneCoordinatorTask() }
                    }
                    .buttonStyle(.bordered)
                    .disabled(model.isNetworkRunning || !model.consentGranted)
                    Text(model.networkStatusText)
                        .font(.footnote).foregroundStyle(.secondary)
                }
                Spacer()
            }
            .padding(24)
            .navigationTitle("Home")
        }
    }
}
