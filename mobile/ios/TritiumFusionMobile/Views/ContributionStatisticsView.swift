import SwiftUI

struct ContributionStatisticsView: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        NavigationStack {
            List {
                Section("This app session") {
                    LabeledContent("Standalone demo runs", value: "\(model.completedDemoRuns)")
                    LabeledContent("Positions in last demo", value: "\(model.lastEvaluatedCount)")
                    LabeledContent("Coordinator tasks submitted", value: "\(model.submittedNetworkTaskCount)")
                    if let task = model.lastNetworkTaskId {
                        LabeledContent("Last submitted task", value: task)
                    }
                }
                Section("Verified contribution") {
                    Text("Submitted work is pending validation. No server-verified totals are available in this build, so accepted samples and validated positions are not shown.")
                        .font(.footnote).foregroundStyle(.secondary)
                    Text("Unverified work is never counted as an accepted contribution.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                Section("Energy") {
                    Text("Energy estimates require measured battery and runtime data and are not shown until available.")
                        .font(.footnote).foregroundStyle(.secondary)
                }
            }
            .navigationTitle("Contribution")
        }
    }
}
