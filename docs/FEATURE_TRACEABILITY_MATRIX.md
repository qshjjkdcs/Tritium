# Feature traceability matrix — consolidated ecosystem (Phase 1 skeleton)

Source: docs/TRITIUM_CONSOLIDATED_MASTER_PROMPT_2026-12-21.md. Status values: implemented / tested / planned / experimental / out-of-scope-with-evidence.

Old-module owners (from the prompt): Protium = Protium+Lithium+Carbon; Helium = Helium+Neon; Beryllium = Beryllium+Nitrogen+Oxygen; Boron; Argon; Deuterium separate.

Every capability row must end with an evidence link or an explicit decision. No row may be silently discarded.

| # | Subsystem | Capability | Group | Old owner | Implementation | Status | Evidence/notes |
| ---: | --- | --- | --- | --- | --- | --- | --- |
| 1 | Protium | Neural move ordering | Search optimization | TBD |  | TBD |  |
| 2 | Protium | Learned search policies | Search optimization | TBD |  | TBD |  |
| 3 | Protium | Adaptive pruning | Search optimization | TBD |  | TBD |  |
| 4 | Protium | Adaptive late-move reductions | Search optimization | TBD |  | TBD |  |
| 5 | Protium | Selective search extensions | Search optimization | TBD |  | TBD |  |
| 6 | Protium | Critical position recognition | Search optimization | TBD |  | TBD |  |
| 7 | Protium | Search-depth prediction | Search optimization | TBD |  | TBD |  |
| 8 | Protium | Search uncertainty estimation | Search optimization | TBD |  | TBD |  |
| 9 | Protium | Dynamic branch prioritization | Search optimization | TBD |  | TBD |  |
| 10 | Protium | Transposition-aware search optimization | Search optimization | TBD |  | TBD |  |
| 11 | Protium | Principal variation prediction | Search optimization | TBD |  | TBD |  |
| 12 | Protium | Detection of incorrect pruning decisions | Search optimization | TBD |  | TBD |  |
| 13 | Protium | Deep forcing-line analysis | Tactical verification | TBD |  | TBD |  |
| 14 | Protium | Sacrifice verification | Tactical verification | TBD |  | TBD |  |
| 15 | Protium | Horizon-effect mitigation | Tactical verification | TBD |  | TBD |  |
| 16 | Protium | Detection of overlooked tactical resources | Tactical verification | TBD |  | TBD |  |
| 17 | Protium | Identification of hidden defensive moves | Tactical verification | TBD |  | TBD |  |
| 18 | Protium | Critical principal variation verification | Tactical verification | TBD |  | TBD |  |
| 19 | Protium | Search instability detection | Tactical verification | TBD |  | TBD |  |
| 20 | Protium | Independent verification of uncertain evaluations | Tactical verification | TBD |  | TBD |  |
| 21 | Protium | Selective re-search of misjudged positions | Tactical verification | TBD |  | TBD |  |
| 22 | Protium | Specialized tactical search policies | Tactical verification | TBD |  | TBD |  |
| 23 | Protium | Proof-oriented search techniques | Tactical verification | TBD |  | TBD |  |
| 24 | Protium | Monte Carlo tree search | Hybrid search | TBD |  | TBD |  |
| 25 | Protium | Neural policy-guided search | Hybrid search | TBD |  | TBD |  |
| 26 | Protium | Hybrid alpha-beta and MCTS architectures | Hybrid search | TBD |  | TBD |  |
| 27 | Protium | Parallel independent search | Hybrid search | TBD |  | TBD |  |
| 28 | Protium | Selective alternative search verification | Hybrid search | TBD |  | TBD |  |
| 29 | Protium | Position-dependent search-method routing | Hybrid search | TBD |  | TBD |  |
| 30 | Protium | Shared position evaluations | Hybrid search | TBD |  | TBD |  |
| 31 | Protium | Cross-search knowledge transfer | Hybrid search | TBD |  | TBD |  |
| 32 | Protium | Strong teacher-engine searches | Specialized training | TBD |  | TBD |  |
| 33 | Protium | Historical search data | Specialized training | TBD |  | TBD |  |
| 34 | Protium | Self-play | Specialized training | TBD |  | TBD |  |
| 35 | Protium | Tactical datasets | Specialized training | TBD |  | TBD |  |
| 36 | Protium | Historical engine mistakes | Specialized training | TBD |  | TBD |  |
| 37 | Protium | Difficult and uncertain positions | Specialized training | TBD |  | TBD |  |
| 38 | Protium | Verified search improvements | Specialized training | TBD |  | TBD |  |
| 39 | Helium | Individual opponent move prediction | Individual opponent intelligence | TBD |  | TBD |  |
| 40 | Helium | Recognition of opponent search tendencies | Individual opponent intelligence | TBD |  | TBD |  |
| 41 | Helium | Detection of systematic evaluation inaccuracies | Individual opponent intelligence | TBD |  | TBD |  |
| 42 | Helium | Identification of strategic and tactical weaknesses | Individual opponent intelligence | TBD |  | TBD |  |
| 43 | Helium | Position-dependent opponent response modelling | Individual opponent intelligence | TBD |  | TBD |  |
| 44 | Helium | Opponent-specific opening preference recognition | Individual opponent intelligence | TBD |  | TBD |  |
| 45 | Helium | Opponent uncertainty estimation | Individual opponent intelligence | TBD |  | TBD |  |
| 46 | Helium | Persistent opponent profiles where permitted | Individual opponent intelligence | TBD |  | TBD |  |
| 47 | Helium | Live individual opponent adaptation | Individual opponent intelligence | TBD |  | TBD |  |
| 48 | Helium | Adaptation across multi-round tournaments | Individual opponent intelligence | TBD |  | TBD |  |
| 49 | Helium | Rapid adaptation to unfamiliar engines | Individual opponent intelligence | TBD |  | TBD |  |
| 50 | Helium | Detection of opponent behaviour changes following updates | Individual opponent intelligence | TBD |  | TBD |  |
| 51 | Helium | Retention of useful historical search information | Persistent search experience | TBD |  | TBD |  |
| 52 | Helium | Recognition of recurring position structures | Persistent search experience | TBD |  | TBD |  |
| 53 | Helium | Preservation of verified evaluation corrections | Persistent search experience | TBD |  | TBD |  |
| 54 | Helium | Learning from historical search failures | Persistent search experience | TBD |  | TBD |  |
| 55 | Helium | Recognition of previously encountered tactical patterns | Persistent search experience | TBD |  | TBD |  |
| 56 | Helium | Retrieval of relevant strategic experience | Persistent search experience | TBD |  | TBD |  |
| 57 | Helium | Retention of useful information across permitted tournament rounds | Persistent search experience | TBD |  | TBD |  |
| 58 | Helium | Detection of outdated or unreliable knowledge | Persistent search experience | TBD |  | TBD |  |
| 59 | Helium | Automatic prioritization of high-value experiences | Persistent search experience | TBD |  | TBD |  |
| 60 | Helium | Meta-learning | Specialized learning methods | TBD |  | TBD |  |
| 61 | Helium | Individual opponent embeddings | Specialized learning methods | TBD |  | TBD |  |
| 62 | Helium | Continual learning | Specialized learning methods | TBD |  | TBD |  |
| 63 | Helium | Bayesian adaptation | Specialized learning methods | TBD |  | TBD |  |
| 64 | Helium | Lightweight opponent-specific neural heads | Specialized learning methods | TBD |  | TBD |  |
| 65 | Helium | Experience replay | Specialized learning methods | TBD |  | TBD |  |
| 66 | Helium | Efficient position embeddings | Specialized learning methods | TBD |  | TBD |  |
| 67 | Helium | Similarity-based retrieval | Specialized learning methods | TBD |  | TBD |  |
| 68 | Helium | Lightweight persistent search databases | Specialized learning methods | TBD |  | TBD |  |
| 69 | Helium | Historical knowledge distillation | Specialized learning methods | TBD |  | TBD |  |
| 70 | Helium | Memory compression | Specialized learning methods | TBD |  | TBD |  |
| 71 | Helium | Confidence-weighted retrieval | Specialized learning methods | TBD |  | TBD |  |
| 72 | Helium | Catastrophic forgetting prevention | Specialized learning methods | TBD |  | TBD |  |
| 73 | Beryllium | Closed positions | Specialized neural evaluation | TBD |  | TBD |  |
| 74 | Beryllium | Open and dynamic positions | Specialized neural evaluation | TBD |  | TBD |  |
| 75 | Beryllium | King safety | Specialized neural evaluation | TBD |  | TBD |  |
| 76 | Beryllium | Pawn structures | Specialized neural evaluation | TBD |  | TBD |  |
| 77 | Beryllium | Positional sacrifices | Specialized neural evaluation | TBD |  | TBD |  |
| 78 | Beryllium | Material imbalances | Specialized neural evaluation | TBD |  | TBD |  |
| 79 | Beryllium | Long-term strategic compensation | Specialized neural evaluation | TBD |  | TBD |  |
| 80 | Beryllium | Complex middlegames | Specialized neural evaluation | TBD |  | TBD |  |
| 81 | Beryllium | Endgame transitions | Specialized neural evaluation | TBD |  | TBD |  |
| 82 | Beryllium | Unusual or underrepresented positions | Specialized neural evaluation | TBD |  | TBD |  |
| 83 | Beryllium | Automated opening repertoire generation | Opening intelligence | TBD |  | TBD |  |
| 84 | Beryllium | Identification of promising opening variations | Opening intelligence | TBD |  | TBD |  |
| 85 | Beryllium | Opponent-specific opening preparation | Opening intelligence | TBD |  | TBD |  |
| 86 | Beryllium | Discovery of underexplored positions | Opening intelligence | TBD |  | TBD |  |
| 87 | Beryllium | Evaluation of opening performance across tournaments | Opening intelligence | TBD |  | TBD |  |
| 88 | Beryllium | Identification of recurring opening weaknesses | Opening intelligence | TBD |  | TBD |  |
| 89 | Beryllium | Adaptive opening selection | Opening intelligence | TBD |  | TBD |  |
| 90 | Beryllium | Opening diversity optimization | Opening intelligence | TBD |  | TBD |  |
| 91 | Beryllium | Detection of unreliable opening evaluations | Opening intelligence | TBD |  | TBD |  |
| 92 | Beryllium | Continuous refinement of opening knowledge | Opening intelligence | TBD |  | TBD |  |
| 93 | Beryllium | Syzygy tablebase integration | Endgame intelligence | TBD |  | TBD |  |
| 94 | Beryllium | Tablebase-derived neural training | Endgame intelligence | TBD |  | TBD |  |
| 95 | Beryllium | Specialized endgame evaluation | Endgame intelligence | TBD |  | TBD |  |
| 96 | Beryllium | Improved conversion of winning advantages | Endgame intelligence | TBD |  | TBD |  |
| 97 | Beryllium | Improved defence of difficult positions | Endgame intelligence | TBD |  | TBD |  |
| 98 | Beryllium | Fortress recognition | Endgame intelligence | TBD |  | TBD |  |
| 99 | Beryllium | Zugzwang recognition | Endgame intelligence | TBD |  | TBD |  |
| 100 | Beryllium | Pawn promotion race evaluation | Endgame intelligence | TBD |  | TBD |  |
| 101 | Beryllium | Favourable endgame transition identification | Endgame intelligence | TBD |  | TBD |  |
| 102 | Beryllium | Long-term endgame planning | Endgame intelligence | TBD |  | TBD |  |
| 103 | Beryllium | Recognition of theoretical draws | Endgame intelligence | TBD |  | TBD |  |
| 104 | Beryllium | Fifty-move-rule-aware decision-making | Endgame intelligence | TBD |  | TBD |  |
| 105 | Beryllium | High-quality teacher-engine evaluations | Specialized training | TBD |  | TBD |  |
| 106 | Beryllium | Self-play positions | Specialized training | TBD |  | TBD |  |
| 107 | Beryllium | Specialized positional datasets | Specialized training | TBD |  | TBD |  |
| 108 | Beryllium | Opening databases | Specialized training | TBD |  | TBD |  |
| 109 | Beryllium | Verified tablebase positions | Specialized training | TBD |  | TBD |  |
| 110 | Beryllium | Difficult engine endgames | Specialized training | TBD |  | TBD |  |
| 111 | Beryllium | Historical conversion failures | Specialized training | TBD |  | TBD |  |
| 112 | Beryllium | Underrepresented position types | Specialized training | TBD |  | TBD |  |
| 113 | Boron | Dynamic thinking-time allocation |  | TBD |  | TBD |  |
| 114 | Boron | Position complexity estimation |  | TBD |  | TBD |  |
| 115 | Boron | Search uncertainty estimation |  | TBD |  | TBD |  |
| 116 | Boron | Prediction of diminishing returns from additional search |  | TBD |  | TBD |  |
| 117 | Boron | Adaptive CPU and GPU resource allocation |  | TBD |  | TBD |  |
| 118 | Boron | Subsystem activation scheduling |  | TBD |  | TBD |  |
| 119 | Boron | Dynamic search budget distribution |  | TBD |  | TBD |  |
| 120 | Boron | Critical move recognition |  | TBD |  | TBD |  |
| 121 | Boron | Prevention of unnecessary computation |  | TBD |  | TBD |  |
| 122 | Boron | Coordination of simultaneous analysis tasks |  | TBD |  | TBD |  |
| 123 | Boron | Time-control-aware resource management |  | TBD |  | TBD |  |
| 124 | Boron | Prevention of time forfeits |  | TBD |  | TBD |  |
| 125 | Boron | Computational bottleneck detection |  | TBD |  | TBD |  |
| 126 | Boron | Shared cache and memory coordination |  | TBD |  | TBD |  |
| 127 | Boron | Protium's tactical verification and alternative search |  | TBD |  | TBD |  |
| 128 | Boron | Helium's opponent analysis and memory retrieval |  | TBD |  | TBD |  |
| 129 | Boron | Beryllium's specialized evaluators, opening intelligence and endgame intelligence |  | TBD |  | TBD |  |
| 130 | Argon | Automated search parameter optimization |  | TBD |  | TBD |  |
| 131 | Argon | Neural architecture experimentation |  | TBD |  | TBD |  |
| 132 | Argon | Training hyperparameter optimization |  | TBD |  | TBD |  |
| 133 | Argon | Subsystem configuration optimization |  | TBD |  | TBD |  |
| 134 | Argon | Automatic candidate generation |  | TBD |  | TBD |  |
| 135 | Argon | Automated engine-versus-engine testing |  | TBD |  | TBD |  |
| 136 | Argon | Regression detection |  | TBD |  | TBD |  |
| 137 | Argon | Computational efficiency optimization |  | TBD |  | TBD |  |
| 138 | Argon | Cross-subsystem interaction analysis |  | TBD |  | TBD |  |
| 139 | Argon | Training method evaluation |  | TBD |  | TBD |  |
| 140 | Argon | Automatic checkpoint management |  | TBD |  | TBD |  |
| 141 | Argon | Verified model promotion |  | TBD |  | TBD |  |
| 142 | Argon | Automatic rollback |  | TBD |  | TBD |  |
| 143 | Argon | SPSA parameter optimization |  | TBD |  | TBD |  |
| 144 | Argon | Bayesian optimization |  | TBD |  | TBD |  |
| 145 | Argon | Population-based training |  | TBD |  | TBD |  |
| 146 | Argon | Multi-fidelity optimization |  | TBD |  | TBD |  |
| 147 | Argon | Automated ablation studies |  | TBD |  | TBD |  |
| 148 | Argon | Evolutionary optimization |  | TBD |  | TBD |  |
| 149 | Argon | Adaptive experiment scheduling |  | TBD |  | TBD |  |
| 150 | Argon | Automated curriculum optimization |  | TBD |  | TBD |  |
| 151 | Argon | Active learning |  | TBD |  | TBD |  |
| 152 | Argon | Resource-aware experiment prioritization |  | TBD |  | TBD |  |

_Generated skeleton: 152 capability bullets. Fill Implementation/Status per Phase 1 audit._