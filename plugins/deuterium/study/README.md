# Offline adult learner pilot v1

This short feasibility pilot tests unaided tactical accuracy. It cannot establish general chess improvement or playing strength. No participant results are included.

## Before enrollment

From plugins/deuterium run npm ci, then node study/build.mjs /private/Deuterium-Pilot.html. Distribute only the generated HTML. Keep this version unchanged during enrollment. Use one consenting adult per browser profile. Local storage consent covers this browser only. Obtain separate informed permission before collecting any exported scores. Explain who will see scores, duration, deletion contact and voluntary withdrawal. Do not upload results to GitHub or mix with game submissions.

Invite the first 20 consenting adults, close enrollment at 20 starts and record attrition. Do not stop based on scores. Record enrollment counts independently of returned files. One tester can check usability. Report incomplete enrollment if recruitment ends early.

## Tester instructions

Open the same file in the same browser each time. Avoid private browsing. Work alone without hints, engines or moving pieces elsewhere. Click a piece and destination, then submit or skip. Complete 20 initial questions and three practice positions. Return after at least 24 hours for each of three further practice blocks. Take the immediate 20-item test after the fourth block. Return seven days later for 20 more. Leave the computer clock unchanged. Local progress can be erased. Export is optional and includes timing, scores, group and random ID. Keep private copies private. Erasing the page's data cannot retract copies already sent.

## Analysis fixed before observation

The page independently randomizes adaptive versus fixed practice with equal probability and shuffles three held-out forms. Each form has ten attacking and ten defensive items. Practice gets feedback. Tests do not. Both arms receive 12 practice trials. Only adaptive practice selects according to prior responses. Do not use positions from the test bank for instruction.

Run node study/analyze.mjs with one latest authorized JSON snapshot per participant, including partial returns. Primary descriptive endpoint is adaptive within-learner change in accuracy from baseline to immediate test. Report gains, ties and declines with two-sided sign test excluding ties. Compare change against fixed practice at seven days and immediately. Report learner bootstrap intervals only where supported. Report missing returns, attrition, missing-outcome bounds for supplied records and delayed timing sensitivity. Missing files are invisible to the analyzer. Timings are descriptive and local clocks and answers are unverified. Practice effects and form difficulty can confound individual gains.

## Software validation

Run node --test study/check.test.mjs and python study/verify.py with chess==1.11.2. Independent replay checked 72 positions, 1,302 legal candidate moves and 10,216 defender replies. The three forms each have exactly one solution per item. Uniform legal move success expectations were 8.99%, 9.13% and 8.97%. This does not demonstrate equivalent human difficulty. Both browser paths were exercised with simulated dates and alternating correct answers and skips. The included generator is for provenance only.
