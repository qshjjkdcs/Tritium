import Foundation

/// Executes one leased position-eval task end to end.
///
/// A local validation, download, or engine failure is reported as a failed
/// result so the coordinator can release the lease. A failed result submission
/// is thrown back to the caller instead of being hidden.
struct MobilePositionEvalTaskRunner {
    let client: MobileAPIClient
    let payloadLoader: MobilePositionEvalPayloadLoader
    let executor: MobilePositionEvalExecutor
    let now: () -> Date

    init(client: MobileAPIClient,
         payloadLoader: MobilePositionEvalPayloadLoader,
         executor: MobilePositionEvalExecutor = MobilePositionEvalExecutor(),
         now: @escaping () -> Date = Date.init) {
        self.client = client
        self.payloadLoader = payloadLoader
        self.executor = executor
        self.now = now
    }

    func run(lease: MobileTaskLease,
             credentials: MobileWorkerCredentials) async throws -> MobileSubmissionReceipt {
        guard lease.kind == "position-eval" else {
            throw MobileAPIClientError.unsupportedTask(lease.kind)
        }
        let startedAt = now()
        let execution: MobilePositionEvalExecution
        do {
            let work = try await payloadLoader.load(lease: lease)
            try Task.checkCancellation()
            execution = try executor.run(taskId: lease.taskId, work: work)
        } catch {
            let failed = MobileResult.failure(task: lease,
                workerId: credentials.workerId, error: error.localizedDescription,
                startedAt: startedAt, finishedAt: now())
            return try await client.submitResult(credentials: credentials,
                taskId: lease.taskId, result: failed, resultBytes: nil)
        }
        let result = MobileResult.ok(task: lease, workerId: credentials.workerId,
            resultSha256: MobilePositionEvalPayloadLoader.sha256Hex(execution.bytes),
            resultBytes: execution.bytes.count,
            positions: execution.document.results.count,
            startedAt: startedAt, finishedAt: now())
        return try await client.submitResult(credentials: credentials,
            taskId: lease.taskId, result: result, resultBytes: execution.bytes)
    }
}
