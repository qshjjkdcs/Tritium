import Foundation

struct VolunteerSettings: Codable, Equatable {
    var consentGranted = false
    var profile: ContributionProfile = .eco
    var wifiOnly = true
    var cellularAllowed = false
    var chargeOnly = false
}

final class VolunteerSettingsStore {
    private let defaults: UserDefaults
    private let key = "fusion.mobile.volunteer-settings.v1"

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
    }

    func load() -> VolunteerSettings {
        guard let data = defaults.data(forKey: key),
              let settings = try? JSONDecoder().decode(VolunteerSettings.self, from: data) else {
            return VolunteerSettings()
        }
        return settings
    }

    func save(_ settings: VolunteerSettings) {
        guard let data = try? JSONEncoder().encode(settings) else { return }
        defaults.set(data, forKey: key)
    }
}
