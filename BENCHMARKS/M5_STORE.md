# M5 profile snapshot isolation

Astra review and implementation at 35fd4c5, issue #41. The previous writer
truncated a shared .profile.tmp and checked the existing profile kind before
owning any write lock. An interrupted writer's file disappeared in the
regression test. The self-test also used a fixed path in the current directory.

Use a private local directory with restricted permissions. Every participating
writer opens the same per-ID lock file before checking the previous kind.
Windows denies sharing. POSIX uses a nonblocking exclusive flock. The OS
releases ownership on close or process exit. Leave the empty lock file in
place because removing a live lock path can split writers across two files.
Locking only the profile itself would lose protection during replacement.

Create an exclusive same-directory snapshot, check the write and close, then
rename. Use mode 0600 on POSIX and inherited directory access controls on
Windows. Skip occupied names and fail after 64 slots. Preserve interrupted
snapshots for local recovery. Git ignores profile, staging and lock files.
Treat all of these, including names, as private.

False means the snapshot was not published. Reload and reconcile evidence
before retrying. This protects save operations between cooperating writers.
It does not merge stale snapshots, synchronize older binaries, guarantee
network filesystem behavior or provide power-loss durability. Backup and
schema recovery remain open.

Windows GCC AVX2 -O2, net87perm.bin. The previous staging regression failed
on the baseline. The fix passed 320 conflicting human/engine first-write
pairs across 20 runs with separate store objects in two threads. The final
test also fills all staging slots and checks that the committed profile
survives. Local make test passed and bench stayed at 3,125,283 nodes.
A follow-up Windows process test at d655d28 used 24 fresh synthetic IDs.
For each ID, start one engine writer and one human writer, wait for both
processes to signal readiness, then release both via a shared marker.
Each calls save once with a 32,768-character name containing the first
letter of its kind. All 24 pairs had exactly one success and the final name
and kind matched the winning process. This was a local experiment outside
CI. Forced power interruption remains untested.
