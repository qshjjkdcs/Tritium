# Fusion UI utilisation study, 22 December 2026 NZDT

**Release held.** The worker can keep the machine busy through validation. The
measurements below include substantial concurrent work. They do not establish
a stable 95% Fusion CPU share or sustained 95% GPU use.

## What changed

* One pool starts with approximately one self-play search per budgeted logical
  CPU plus one. A 350 ms timer smooths total CPU with an exponential moving
  average (new sample weight 0.25). Below target by more than two points it
  admits another lane. Above target by more than three it parks one. Adjustments
  are spaced 2.8 s apart, or 1.05 s for a deficit exceeding eight points (+2).
  At 95 on this host the range is 1–28. The UI's 12-lane argument is a sizing
  hint. Read controller.lanes for requested work and lanesActive for running
  lanes. A lane finishes its current game before parking.
* Labelling and local or remote validation reserve one lane. Pull, remote
  validation and push yield to the sampling loop. Completed games queue on
  disk across cycle boundaries. Below the last observed cycle duration or
  configured reserve, continue self-play for the next session. The first cycle
  has no duration estimate. The UI can still interrupt a long cycle on Stop
  or timeout. The UI job retains kill-on-close and only the worker helper
  sets a CPU rate. Job share uses cumulative CPU time divided by elapsed
  time and logical CPU count.
* At GPU budgets of 90 or higher, select up to 1,024 unseen canonical positions
  across games per cycle. Preserve side-relative outcomes and splits, search
  them in one UCI process with a new-game reset per position, and reuse the
  cumulative store. Both second-cycle input files had 1,024 distinct positions
  with outcomes and splits checked against source games. Larger batches change
  the effective gradient scale under the existing sum loss. Retuning and
  validation are required before promotion.
* CUDA graphs replay one full SGD update and validation per epoch. The first
  three real updates warm the stream. WDL indices are prepared once. Save every
  25 epochs and at completion, so interruption can lose up to 24 completed
  updates between saves. No extra epochs, games or synthetic GPU loads were
  added for utilisation. The existing search chose 300 then 600 epochs.
  Use worker flags `--cuda-graph 0 --label-limit 192` to disable replay and
  restore the earlier label budget. CPU training remains eager.
* A single streaming worker probe reads GPU 0 at 200 ms. GPU budget remains
  advisory. The original 58% peak applies to the earlier experiment only.

## Method

Windows, Ryzen AI 9 HX 370 (24 logical CPUs), RTX 5060 Laptop. Separate
portable directories with the v0.1.81 Fusion and Tritium executable image
(SHA-256 `891a61dabb7fee90080db3cd057860c2ffdb6f625a65cc44090663e2b5375aef`)
and changed tools beside the executables. The embedded archive was not rebuilt.
Each directory started with a copy of the same existing labelled store,
a fresh registry and no checkpoint. Isolated plugin connection state,
`FUSION_SYNC=0`, configured CUDA Python. The harness opened the desktop app,
entered Settings and clicked Start at 95/95 with the default 30-minute
duration. These are observations from startup, not full 30-minute tests.

An independent Python process sampled Win32 GetSystemTimes at nominal 250 ms
and ran `nvidia-smi -i 0 --query-gpu=timestamp,utilization.gpu --format=csv,noheader,nounits -lms 250`.
CPU busy fraction is one minus delta idle divided by delta kernel plus delta
user. Relative seconds in each CSV start at the CPU baseline or first GPU
reading. Blank values indicate unavailable readings, including zero CPU
counter deltas during catch-up and NVIDIA unknown errors. Exclude blanks
from sample statistics. Scheduling delays and catch-up give uneven spacing.
Worker stage names are approximate and include Python startup. No baseline
A/B inference is justified across different games and background workloads.

## Results

| External measure | First run, eager | Final run, graphs |
|---|---:|---:|
| UI executable | Fusion.exe | Fusion-QC.exe |
| Wall seconds | 306.265 | 320.000 |
| Valid CPU readings / attempts | 1,221 / 1,225 | 1,257 / 1,280 |
| CPU min / mean / max (%) | 57.03 / 95.45 / 100 | 11.78 / 96.03 / 100 |
| CPU samples ≥90% / ≥95% | 84.44% / 70.43% | 86.48% / 72.16% |
| Time-weighted CPU mean / time ≥90% | 95.22% / 83.07% | 95.64% / 84.43% |
| Longest CPU interval (s) | 1.812 | 1.688 |
| Requested lanes observed | 7–24 | 6–28 |
| Job CPU seconds / job wall seconds | 3,479.922 / 306.329 | 3,668.953 / 318.797 |
| Job share of 24 logical CPUs | 47.33% | 47.95% |
| CPU mean during engine validation | 93.95% | 95.40% |
| CPU mean over final 30 s | 91.84% | 93.94% |
| Valid GPU readings / attempts | 1,147 / 1,177 | 1,140 / 1,206 |
| GPU min / mean / max (%) | 0 / 8.50 / 89 | 0 / 10.55 / 100 |
| GPU samples ≥95% | 0% | 9.04% |
| Best 30 s GPU mean | 27.71% | 73.78% |
| Worker system CPU / GPU means | 95.6% / 8.5% | 96.3% / 10.8% |
| Self-play games | 551 | 582 |
| First cycle / validation seconds | 159.6 / 77.467 | 152.5 / 78.486 |
| First candidate score, 32 games | 0.328125 | 0.34375 |

[First CPU](../BENCHMARKS/fusion-ui-20261222/1221-cpu.csv) ·
[First GPU](../BENCHMARKS/fusion-ui-20261222/1221-gpu.csv) ·
[Final CPU](../BENCHMARKS/fusion-ui-20261222/graphs-cpu.csv) ·
[Final GPU](../BENCHMARKS/fusion-ui-20261222/graphs-gpu.csv)

Best windows start at a sample, cover 30 seconds with at least 105 readings
and no missing GPU values. Final best window began at 211.608 s (117 readings).
The final 10 s best was 87.28% over 40 readings starting at 218.836 s.
Missing samples prevent a precise full-session GPU estimate. The 100% peak
does not establish sustained 95%. Labelling, Python startup, reload and engine
validation occupy much of the cycle. Keep the gate and avoid artificial loads.

The earlier run used slower recovery, per-interval job telemetry and no
previous-cycle admission estimate. It ended unexpectedly during the second
validation. The cause remains unknown. The final run used the same executable
image under a distinct filename, stayed alive until the harness closed it
during the second validation and used the final source files verified by hash.
Both job reports confirmed enforcement at 95%. Other workloads ran concurrently.
The job counters account for less than half the host capacity. No isolated
Fusion-only stability claim is supported. The final series still dropped
below 90% for about 16% of elapsed time.

## Trainer and regression checks

* Eager trainer times were 33.91 s for 300 epochs on 3,044 rows and 66.07 s
  for 600 on 3,772. Graph times were 12.67 s for 300 on 3,029 and 30.74 s
  for 600 on 3,855, resuming at epoch 300. The two graph training stages
  including setup averaged approximately 25.47% and 38.57% GPU.
* A separate same-input CUDA check used 3,772 training rows, 25 epochs,
  learning rate 0.0001 and the base network. Replay took 1.239 s versus
  1.640 s eager. The maximum training loss difference was zero and exported
  binaries matched byte for byte (SHA-256
  `c735ea23395295853b09702f7174e2cd11e6471f523a85e54d220e55be3ceb34`).
  This checks one fixture and device only.
* 13 Node tests passed across fusion_control, fusion_training_methods,
  fusion_aux_training_methods and fusion_registry. A separate 9 s CLI
  session with a 20% cap and 150 s prior cycle estimate started no cycles,
  drained 12 games into 12 pending runs and exited after 14.7 s. In-flight
  games can overrun the CLI timer. The desktop job can terminate them.
* Both completed validations rejected the candidate. No promotion, release,
  network upload or publication. Recheck under isolated and variable host
  loads, investigate the first exit, retest a full timed session and embedded
  package, verify sync and pipeline separation, and investigate the poor
  match scores before release. Pages retains v0.1.80 and separates the sync
  data link from the 78 versioned builds.
