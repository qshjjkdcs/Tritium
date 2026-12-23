import Foundation

enum TritiumEngine {
    struct SearchResult {
        let nodes: UInt64
        let bestMove: Int32
    }

    static func initialize() -> Bool {
        return tritium_mobile_init() != 0
    }

    static func evaluate(fen: String) -> Int32 {
        return tritium_mobile_evaluate_fen(fen)
    }

    static func search(fen: String, depth: Int32) -> SearchResult? {
        var nodes: UInt64 = 0
        var best: Int32 = 0
        guard tritium_mobile_search_fen(fen, depth, &nodes, &best) != 0 else {
            return nil
        }
        return SearchResult(nodes: nodes, bestMove: best)
    }

    static func resetSearchState() {
        tritium_mobile_reset_search_state()
    }
}
