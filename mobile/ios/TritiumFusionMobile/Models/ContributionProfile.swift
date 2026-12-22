import Foundation

enum ContributionProfile: String, CaseIterable, Identifiable, Codable {
    case eco, balanced, custom
    var id: String { rawValue }
    var title: String {
        switch self {
        case .eco: return "Eco"
        case .balanced: return "Balanced"
        case .custom: return "Custom"
        }
    }
    var detail: String {
        switch self {
        case .eco: return "Lightest workloads; least battery and responsiveness impact."
        case .balanced: return "Adaptive limits validated on your device."
        case .custom: return "Your session limits within safe bounds."
        }
    }
}
