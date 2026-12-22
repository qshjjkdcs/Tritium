import SwiftUI

@main
struct TritiumFusionMobileApp: App {
    @StateObject private var model = AppModel()

    var body: some Scene {
        WindowGroup {
            TabView {
                HomeView().environmentObject(model).tabItem { Label("Home", systemImage: "house") }
                SettingsView().environmentObject(model).tabItem { Label("Settings", systemImage: "gearshape") }
            }
        }
    }
}
