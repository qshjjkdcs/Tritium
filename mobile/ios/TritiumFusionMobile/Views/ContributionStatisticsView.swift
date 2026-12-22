import SwiftUI

struct ContributionStatisticsView: View {
    var body: some View {
        NavigationStack {
            List {
                Section("Verified contribution") {
                    LabeledContent("Accepted training samples", value: "0")
                    LabeledContent("Validated positions", value: "0")
                    LabeledContent("Completed tasks", value: "0")
                }
                Section("This device") {
                    Text("No completed sessions yet.")
                        .foregroundStyle(.secondary)
                    Text("Unverified work is never counted as a contribution.")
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
