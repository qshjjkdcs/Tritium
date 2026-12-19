# Tritium — What We've Found, in Plain English

A short, jargon-light summary for anyone who wants to understand where the
project is and what has been learned so far. The technical version is
`DEVELOPMENT_FINDINGS.md`.

## What is Tritium, in one paragraph?

Tritium is a chess engine: a program that picks chess moves. It is built on
a strong existing engine called Obsidian, and is being extended with an
"adaptive" layer that tries to learn how a particular opponent plays and
adjust to them. It is a work in progress — some parts are solid and tested,
some are only early experiments.

## Where the project stands

- **Finished and tested:** the basic chess engine (rules, moves, search,
  evaluation), the correctness checks, and a "human-like" play mode.
- **Working prototypes, not yet proven:** opponent profiling, weakness
  detection, move prediction, adaptive move choice, the volunteer-computing
  pieces, and the cloud/release/engine-adaptation helpers.
- **Not started:** the actual training of new neural networks, and the
  large "autonomous" infrastructure that ties everything together.

## Findings in plain English

### 1. A score was being read the wrong way round (fixed)
The engine gives each position a score. There are two ways to read a score:
"how good is this for White?" or "how good is this for whoever is to move?".
Our new evaluator said it used the first way but actually used the second.
So in a position where White was a queen ahead, the number flipped sign when
it became Black's turn to move. ChatGPT/Astra caught this; it was fixed and
a test now checks both colours and both turns.

### 2. The engine could accept an illegal move (fixed)
When told to replay a list of moves, the engine could accept a move that left
its own king in check — a move that is not allowed in chess. It now rejects
it. (The lesson: "is this move legal?" must be asked of the full move
generator, not a quick partial check.)

### 3. Some strange positions made it crash (fixed)
- A position where nobody has a legal move (checkmate/stalemate) made the
  engine look at an empty list and crash. It now just says "no move" (0000).
- Positions with a 0-second clock could make it think forever. Bad numbers
  for the clocks are now rejected, and a 0 clock is treated as "one quick
  move, then stop".
- A malformed position description (FEN) could have been read past its end.
  Bad descriptions are now refused with a message.

### 4. "Thinking on the opponent's time" (pondering) was missing
A chess engine can start thinking while the opponent is still thinking.
We added that, and learned a subtle trap: while pondering, the normal
"stop when time runs out" check must be switched off, and switched back on
correctly when the opponent actually moves.

### 5. The neural evaluation still matches the old one exactly
The engine's neural network (NNUE) keeps a running summary of the position
that is updated after each move. A test now proves this quick update gives
exactly the same answer as recomputing from scratch (240 random moves).

### 6. Human-like mode is a careful approximation, not a cheat
The "human-like" mode limits how deep the engine looks and makes it choose
among good moves with a skill-appropriate amount of randomness and style
preference (e.g. aggressive, positional). A test shows weaker settings really
do pick worse moves on average. It is clearly announced and has no
"anti-detection" tricks.

### 7. The adaptive ideas are experiments, and we said so
Weakness detection, move prediction and opponent-specific strategy are
early prototypes tested only on synthetic (computer-generated) games. On
synthetic tests, drift-aware prediction improved top-choice accuracy but
slightly worsened probability quality in one case — so it is **not** enabled
in real play yet. We keep these behind evidence gates.

### 8. We learned to distrust our own tests
Several test tools had bugs (wrong pawn direction, reading the wrong line of
engine output, waiting for a reply that would never come). Every fix now has
a test and runs in CI. "A test passed" only means something once the test
itself has been checked.

## What is actually validated?

| Level | Meaning | Examples |
|---|---|---|
| Tested & trusted | unit tests + CI + independent audit | chess rules, evaluation contract, human-like mode, parser fixes |
| Working prototype | tests pass, but only synthetic data / offline | opponent profiles, prediction, probing, strategy memory |
| Skeleton only | interfaces or a small core, not connected to anything real yet | volunteer computing, cloud store, release/rollout helpers |
| Not started | — | training new networks, cloud servers, meta-learning, autonomous lifecycle |

## How long will the whole project take?

There is no honest single number, because "finished" includes training new
networks and running competitions, which depend on compute money and data.
A reasonable planning estimate, assuming steady work and a modest cloud
budget (roughly $50–$500/month for compute):

| Block | Rough time |
|---|---|
| Finish & validate M3–M8 (adaptive intelligence on real data) | 2–6 weeks |
| M10–M16 infrastructure & engine adaptation | 4–10 weeks |
| M17–M19 training/benchmark infrastructure, website | 4–12 weeks |
| M20–M23 meta-learning, live modes, cloud packages, release lifecycle | 3–6+ months |
| The 45 LLM-inspired training techniques (0 of 45 started) | months, tied to training data/compute |

**Bottom line: about 6–18 months of continued effort with some cloud budget
for the milestone list to be genuinely finished and validated.** Without
cloud compute/data the adaptive and training parts will stay prototypes.
The roadmap also describes a *continuously improving* system — that has no
final finish line, by design.

## Words we use

- **NNUE** — the small neural network that scores positions.
- **Evaluation** — the number saying how good a position is.
- **Perft** — a counting test of move generation (a chess-rules checker).
- **SEE** — a quick calculation of whether a capture wins or loses material.
- **Prototype** — code that runs and has tests but is not yet proven in real use.
- **CI** — the automated build-and-test service that runs on every change.
