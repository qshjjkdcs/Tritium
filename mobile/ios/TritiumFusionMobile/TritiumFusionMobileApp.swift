import SwiftUI

@main
struct TritiumFusionMobileApp: App {
    @StateObject private var model = AppModel()
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            TabView {
                HomeView().environmentObject(model).tabItem { Label("Home", systemImage: "house") }
                ContributionStatisticsView().tabItem { Label("Contribution", systemImage: "chart.bar") }
                GlobalProgressView().tabItem { Label("Progress", systemImage: "globe") }
                SettingsView().environmentObject(model).tabItem { Label("Settings", systemImage: "gearshape") }
                AboutView().tabItem { Label("About", systemImage: "info.circle") }
            }
            .onAppear { BackgroundTaskController.shared.register() }
            .onChange(of: scenePhase) { phase in
                if phase == .background { BackgroundTaskController.shared.scheduleNext() }
            }
        }
    }
}
