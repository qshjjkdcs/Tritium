import Foundation
import Network

/// Supplies the current network path for resource-policy decisions.
/// `wiredEthernet` (host/simulator) and other satisfied interfaces are treated
/// as unmetered so Wi-Fi-only does not block a connected desktop test host.
final class NetworkStateProvider {
    static let shared = NetworkStateProvider()

    private let monitor = NWPathMonitor()
    private let queue = DispatchQueue(label: "org.tritium.fusionmobile.network-state")

    private init() {
        monitor.start(queue: queue)
    }

    func currentState() -> String {
        let path = monitor.currentPath
        guard path.status == .satisfied else { return "none" }
        if path.usesInterfaceType(.cellular) { return "cellular" }
        return "wifi"
    }
}
