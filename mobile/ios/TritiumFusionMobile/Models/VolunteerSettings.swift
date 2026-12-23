import Foundation

struct VolunteerSettings: Codable, Equatable {
    var consentGranted = false
    var profile: ContributionProfile = .eco
    var wifiOnly = true
    var cellularAllowed = false
    var chargeOnly = false
    var networkConsentGranted = false
    var coordinatorURLString = ""
    var taskSigningPublicKeyBase64 = ""

    enum CodingKeys: String, CodingKey {
        case consentGranted, profile, wifiOnly, cellularAllowed, chargeOnly
        case networkConsentGranted, coordinatorURLString, taskSigningPublicKeyBase64
    }

    init(consentGranted: Bool = false, profile: ContributionProfile = .eco,
         wifiOnly: Bool = true, cellularAllowed: Bool = false,
         chargeOnly: Bool = false, networkConsentGranted: Bool = false,
         coordinatorURLString: String = "", taskSigningPublicKeyBase64: String = "") {
        self.consentGranted = consentGranted
        self.profile = profile
        self.wifiOnly = wifiOnly
        self.cellularAllowed = cellularAllowed
        self.chargeOnly = chargeOnly
        self.networkConsentGranted = networkConsentGranted
        self.coordinatorURLString = coordinatorURLString
        self.taskSigningPublicKeyBase64 = taskSigningPublicKeyBase64
    }

    init(from decoder: Decoder) throws {
        let values = try decoder.container(keyedBy: CodingKeys.self)
        consentGranted = try values.decodeIfPresent(Bool.self, forKey: .consentGranted) ?? false
        profile = try values.decodeIfPresent(ContributionProfile.self, forKey: .profile) ?? .eco
        wifiOnly = try values.decodeIfPresent(Bool.self, forKey: .wifiOnly) ?? true
        cellularAllowed = try values.decodeIfPresent(Bool.self, forKey: .cellularAllowed) ?? false
        chargeOnly = try values.decodeIfPresent(Bool.self, forKey: .chargeOnly) ?? false
        networkConsentGranted = try values.decodeIfPresent(Bool.self, forKey: .networkConsentGranted) ?? false
        coordinatorURLString = try values.decodeIfPresent(String.self, forKey: .coordinatorURLString) ?? ""
        taskSigningPublicKeyBase64 = try values.decodeIfPresent(String.self,
            forKey: .taskSigningPublicKeyBase64) ?? ""
    }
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
