import Foundation

enum MobileSessionPhase: String, Equatable {
    case idle, scheduled, running, paused, completed, failed, cancelled
}

enum MobileSessionEvent: Equatable {
    case arm, begin, pause, expire, finish, fail, cancel, reset
}

enum MobileSessionEffect: String, Equatable {
    case scheduleBackgroundTask = "schedule-background-task"
    case startOrResumeWork = "start-or-resume-work"
    case stopWork = "stop-work"
    case saveCheckpoint = "save-checkpoint"
    case saveResult = "save-result"
    case recordVerifiedStats = "record-verified-stats"
    case recordFailure = "record-failure"
    case cancelBackgroundRequest = "cancel-background-request"
    case clearPendingTask = "clear-pending-task"
}

struct MobileSessionState: Equatable {
    var phase: MobileSessionPhase = .idle
    var pausedReason: String? = nil
}

struct MobileSessionTransition: Equatable {
    let state: MobileSessionState
    let effects: [MobileSessionEffect]
}

enum MobileSessionError: Error, Equatable {
    case invalidTransition(MobileSessionPhase, MobileSessionEvent)
}

func reduceMobileSession(_ state: MobileSessionState, _ event: MobileSessionEvent) throws -> MobileSessionTransition {
    switch (state.phase, event) {
    case (.idle, .arm), (.paused, .arm):
        return MobileSessionTransition(state: MobileSessionState(phase: .scheduled), effects: [.scheduleBackgroundTask])
    case (.scheduled, .begin), (.paused, .begin):
        return MobileSessionTransition(state: MobileSessionState(phase: .running), effects: [.startOrResumeWork])
    case (.scheduled, .pause), (.running, .pause):
        return MobileSessionTransition(state: MobileSessionState(phase: .paused, pausedReason: "user-paused"), effects: [.stopWork, .saveCheckpoint])
    case (.scheduled, .cancel), (.running, .cancel), (.paused, .cancel):
        return MobileSessionTransition(state: MobileSessionState(phase: .cancelled),
            effects: [.stopWork, .cancelBackgroundRequest, .clearPendingTask])
    case (.running, .expire):
        return MobileSessionTransition(state: MobileSessionState(phase: .paused, pausedReason: "os-expired"), effects: [.stopWork, .saveCheckpoint])
    case (.running, .finish):
        return MobileSessionTransition(state: MobileSessionState(phase: .completed), effects: [.saveResult, .recordVerifiedStats])
    case (.running, .fail):
        return MobileSessionTransition(state: MobileSessionState(phase: .failed), effects: [.recordFailure])
    case (.completed, .reset), (.failed, .reset), (.cancelled, .reset):
        return MobileSessionTransition(state: MobileSessionState(phase: .idle), effects: [])
    default:
        throw MobileSessionError.invalidTransition(state.phase, event)
    }
}
