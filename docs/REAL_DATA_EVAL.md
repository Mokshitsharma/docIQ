# docIQ on real contracts (CUAD v1)

Truth is what the lawyers of the Atticus Project marked in the contracts. No question or answer was written by us.
The tables are generated from the result files by `eval/cuad/report.js`.

## Result

**Version 1, the best existing retrieval setting on dev (`hybrid` with MiniLM), missed the search target.** After that the app
was improved, and **version 2 passed both targets on 20 new contracts**, scored once.
Version 2 is the retrieval strategy `clause`. It is opt-in; the app default is still `bm25`.

### Version 2 on unseen contracts (final2)

<!-- FINAL2_TARGETS -->
| Searched in | Measure | Target | Result [95% interval] | Interval by contract |  |
|---|---|---|---|---|---|
| one contract | Right passage in top 5 | 85% | 97/100 = 97.0% [91.5–99.4] | 93.9–100.0 | **PASS** |
| one contract | Absent clause refused | 75% | 37/40 = 92.5% [79.6–98.4] | 85.0–100.0 | **PASS** |
| all 20 contracts | Right passage in top 5 | 85% | 94/100 = 94.0% [87.4–97.8] | 85.7–99.0 | **PASS** |
| all 20 contracts | Absent clause refused | 75% | 34/40 = 85.0% [70.2–94.3] | 71.1–97.3 | **PASS** |
<!-- /FINAL2_TARGETS -->

<!-- CITES -->
Answered and cited a passage holding the lawyers' label (one contract): clause 84/100 = 84.0% [75.3–90.6], bm25 12/100 = 12.0% [6.4–20.0].
<!-- /CITES -->

<!-- SHORT -->
Contracts of more than 5 chunks only: 83/86 = 96.5% [90.1–99.3].
<!-- /SHORT --> In shorter contracts the top 5 is the whole contract.

### Version 1 (final)

<!-- FINAL_TARGETS -->
| Searched in | Measure | Target | Result [95% interval] | Interval by contract |  |
|---|---|---|---|---|---|
| one contract | Right passage in top 5 | 85% | 77/100 = 77.0% [67.5–84.8] | 65.6–85.9 | **FAIL** |
| one contract | Absent clause refused | 75% | 38/40 = 95.0% [83.1–99.4] | 88.2–100.0 | **PASS** |
| all 20 contracts | Right passage in top 5 | 85% | 70/100 = 70.0% [60.0–78.8] | 62.0–78.3 | **FAIL** |
| all 20 contracts | Absent clause refused | 75% | 20/40 = 50.0% [33.8–66.2] | 32.4–70.0 | **FAIL** |

Answerable questions wrongly refused (one contract): 75/100 = 75.0% [65.3–83.1].
<!-- /FINAL_TARGETS -->

The refusal target was met only because version 1 refused most questions, including most of those the contract
answers. The target alone does not show this, so wrong refusals are reported next to it everywhere.

### Not measured

Accuracy of full answers with a real LLM, and whether its citations support them: **not measured**, no LLM key was set.
Refusals and citations above are those of the app without an LLM.

## All versions on the same unseen questions (final2)

<!-- FINAL2_COMPARE -->
| Searched in | Retriever | Top 5 | Top 1 | Absent refused | Answerable wrongly refused |
|---|---|---|---|---|---|
| one contract | clause | 97/100 = 97.0% [91.5–99.4] | 91/100 = 91.0% [83.6–95.8] | 37/40 = 92.5% [79.6–98.4] | 8/100 = 8.0% [3.5–15.2] |
| one contract | bm25 | 83/100 = 83.0% [74.2–89.8] | 46/100 = 46.0% [36.0–56.3] | 39/40 = 97.5% [86.8–99.9] | 68/100 = 68.0% [57.9–77.0] |
| one contract | hybrid:minilm | 84/100 = 84.0% [75.3–90.6] | 45/100 = 45.0% [35.0–55.3] | 38/40 = 95.0% [83.1–99.4] | 69/100 = 69.0% [59.0–77.9] |
| all 20 contracts | clause | 94/100 = 94.0% [87.4–97.8] | 89/100 = 89.0% [81.2–94.4] | 34/40 = 85.0% [70.2–94.3] | 8/100 = 8.0% [3.5–15.2] |
| all 20 contracts | bm25 | 65/100 = 65.0% [54.8–74.3] | 38/100 = 38.0% [28.5–48.3] | 28/40 = 70.0% [53.5–83.4] | 34/100 = 34.0% [24.8–44.1] |
| all 20 contracts | hybrid:minilm | 70/100 = 70.0% [60.0–78.8] | 45/100 = 45.0% [35.0–55.3] | 25/40 = 62.5% [45.8–77.3] | 26/100 = 26.0% [17.7–35.7] |
<!-- /FINAL2_COMPARE -->

`bm25` is the app default, `hybrid:minilm` is what version 1 used.

## What changed in version 2

The questions rarely use the words of the contract, and the refusal rule compared words. Version 2 has a small classifier
(0.9 MB, no new dependency, no API call) that learned from the lawyers' labels how each of the 41 clause types is worded.
It finds the passage, decides whether the clause exists, and picks the sentences to quote.
If a question names one of several contracts, only that contract is searched.

It was trained on 445 other CUAD contracts. None is in a test set, and near-copies of test contracts were removed.
The refusal threshold comes from cross-validation on those 445 contracts (`eval/results/cuad-clause-cv.json`).

## Top 3 fixes from here

1. **Turn `clause` on for contract workspaces.** It is opt-in; the default `bm25` still wrongly refuses most clause questions.
2. **Test everyday wording and real LLM answers.** Neither is measured yet.
3. **Improve the rare clause types.** All failures are listed below; many are types with few training examples or unusual wording
   (price restrictions, non-disparagement, covenant not to sue).

## Limits

- Version 2 helps with the **41 CUAD clause types only**. Any other question goes to `bm25`, as before.
- The test uses CUAD's official question wording. Everyday wording is covered by a short list of aliases and a few unit
  tests, not by this evaluation.
- CUAD contracts are English contracts from US SEC filings, read here as plain text. Scans and other kinds of contracts are not tested.
- 40 absent-clause questions give wide intervals, and most clause types have only a few questions.
- In the "all 20 contracts" setting the question names the contract by its labelled title and parties. For the clause types
  Document Name and Parties the question therefore contains the answer.

## Method

- **Data:** CUAD v1 (510 contracts, 41 clause types, CC BY 4.0) from the Atticus GitHub repository at a fixed commit, SHA-256 checked.
- **Selection:** seed 1234. The first 20 contracts of one random order are dev, the next 20 final, the next 20 final2. One contract
  was skipped because it is a near-copy of a dev contract. Each split has 100 random questions with a label and 40 without. IDs:
  `backend/eval/cuad/split.json` and `split2.json`.
- **Question:** the text after "Details:" in CUAD's own question, word for word.
- **Right passage:** one of the top 5 chunks contains a complete labelled span at its labelled position. The same words elsewhere do not count.
- **Settings:** "one contract" is the main result, because the labels describe one contract at a time. "All 20 contracts" is harder.
- **Intervals:** 95% Clopper-Pearson; "by contract" resamples whole contracts, because questions on one contract are related.
- **Order of work:** targets, questions and scoring were committed before the first run, and version 2 was committed before final2 was
  scored. The final set was not used again after its one run.

### Choice on dev (version 1)

Rule fixed beforehand: best top-5 result in one contract.

<!-- DEV -->
| Searched in | Retriever | Top 5 | Top 1 | Absent refused | Answerable wrongly refused |
|---|---|---|---|---|---|
| one contract | bm25 | 78/100 = 78.0% [68.6–85.7] | 35/100 = 35.0% [25.7–45.2] | 39/40 = 97.5% [86.8–99.9] | 67/100 = 67.0% [56.9–76.1] |
| one contract | vector:local | 58/100 = 58.0% [47.7–67.8] | 28/100 = 28.0% [19.5–37.9] | 39/40 = 97.5% [86.8–99.9] | 76/100 = 76.0% [66.4–84.0] |
| one contract | hybrid:local | 73/100 = 73.0% [63.2–81.4] | 35/100 = 35.0% [25.7–45.2] | 39/40 = 97.5% [86.8–99.9] | 74/100 = 74.0% [64.3–82.3] |
| one contract | hybrid-rrf:local | 72/100 = 72.0% [62.1–80.5] | 35/100 = 35.0% [25.7–45.2] | 39/40 = 97.5% [86.8–99.9] | 71/100 = 71.0% [61.1–79.6] |
| one contract | vector:minilm | 72/100 = 72.0% [62.1–80.5] | 35/100 = 35.0% [25.7–45.2] | 39/40 = 97.5% [86.8–99.9] | 66/100 = 66.0% [55.9–75.2] |
| one contract | hybrid:minilm | 80/100 = 80.0% [70.8–87.3] | 33/100 = 33.0% [23.9–43.1] | 38/40 = 95.0% [83.1–99.4] | 70/100 = 70.0% [60.0–78.8] |
| one contract | hybrid-rrf:minilm | 79/100 = 79.0% [69.7–86.5] | 40/100 = 40.0% [30.3–50.3] | 39/40 = 97.5% [86.8–99.9] | 69/100 = 69.0% [59.0–77.9] |
| all 20 contracts | bm25 | 57/100 = 57.0% [46.7–66.9] | 28/100 = 28.0% [19.5–37.9] | 34/40 = 85.0% [70.2–94.3] | 33/100 = 33.0% [23.9–43.1] |
| all 20 contracts | vector:local | 43/100 = 43.0% [33.1–53.3] | 22/100 = 22.0% [14.3–31.4] | 28/40 = 70.0% [53.5–83.4] | 50/100 = 50.0% [39.8–60.2] |
| all 20 contracts | hybrid:local | 47/100 = 47.0% [36.9–57.2] | 28/100 = 28.0% [19.5–37.9] | 27/40 = 67.5% [50.9–81.4] | 41/100 = 41.0% [31.3–51.3] |
| all 20 contracts | hybrid-rrf:local | 59/100 = 59.0% [48.7–68.7] | 29/100 = 29.0% [20.4–38.9] | 28/40 = 70.0% [53.5–83.4] | 38/100 = 38.0% [28.5–48.3] |
| all 20 contracts | vector:minilm | 62/100 = 62.0% [51.7–71.5] | 33/100 = 33.0% [23.9–43.1] | 26/40 = 65.0% [48.3–79.4] | 37/100 = 37.0% [27.6–47.2] |
| all 20 contracts | hybrid:minilm | 65/100 = 65.0% [54.8–74.3] | 32/100 = 32.0% [23.0–42.1] | 28/40 = 70.0% [53.5–83.4] | 30/100 = 30.0% [21.2–40.0] |
| all 20 contracts | hybrid-rrf:minilm | 69/100 = 69.0% [59.0–77.9] | 35/100 = 35.0% [25.7–45.2] | 27/40 = 67.5% [50.9–81.4] | 34/100 = 34.0% [24.8–44.1] |

Chosen: **hybrid:minilm**. Exact McNemar test of its top-5 result against bm25: p = 0.73.
<!-- /DEV -->

## Results per clause type: version 2, final2, one contract

<!-- FINAL2_CLAUSES -->
| Clause type | Right passage in top 5 | Answerable wrongly refused | Absent refused |
|---|---|---|---|
| Agreement Date | 11/11 = 100.0% [71.5–100.0] | 0/11 | – |
| Anti-Assignment | 3/3 = 100.0% [29.2–100.0] | 0/3 | – |
| Audit Rights | 2/2 = 100.0% [15.8–100.0] | 0/2 | – |
| Cap On Liability | 3/4 = 75.0% [19.4–99.4] | 0/4 | 0/1 = 0.0% [0.0–97.5] |
| Change Of Control | 2/2 = 100.0% [15.8–100.0] | 0/2 | 0/1 = 0.0% [0.0–97.5] |
| Competitive Restriction Exception | – | – | 2/2 = 100.0% [15.8–100.0] |
| Covenant Not To Sue | 2/2 = 100.0% [15.8–100.0] | 2/2 | 1/1 = 100.0% [2.5–100.0] |
| Document Name | 10/10 = 100.0% [69.2–100.0] | 1/10 | – |
| Effective Date | 8/8 = 100.0% [63.1–100.0] | 1/8 | 1/1 = 100.0% [2.5–100.0] |
| Exclusivity | 1/2 = 50.0% [1.3–98.7] | 0/2 | – |
| Expiration Date | 5/5 = 100.0% [47.8–100.0] | 0/5 | – |
| Governing Law | 7/7 = 100.0% [59.0–100.0] | 0/7 | – |
| Insurance | 1/1 = 100.0% [2.5–100.0] | 0/1 | 1/1 = 100.0% [2.5–100.0] |
| Ip Ownership Assignment | – | – | 1/1 = 100.0% [2.5–100.0] |
| Irrevocable Or Perpetual License | – | – | 4/4 = 100.0% [39.8–100.0] |
| Joint Ip Ownership | – | – | 2/2 = 100.0% [15.8–100.0] |
| License Grant | 2/2 = 100.0% [15.8–100.0] | 0/2 | – |
| Liquidated Damages | 1/1 = 100.0% [2.5–100.0] | 0/1 | 2/2 = 100.0% [15.8–100.0] |
| Minimum Commitment | 3/3 = 100.0% [29.2–100.0] | 0/3 | 1/1 = 100.0% [2.5–100.0] |
| Most Favored Nation | – | – | 3/3 = 100.0% [29.2–100.0] |
| No-Solicit Of Customers | 1/1 = 100.0% [2.5–100.0] | 0/1 | 1/1 = 100.0% [2.5–100.0] |
| No-Solicit Of Employees | 1/1 = 100.0% [2.5–100.0] | 0/1 | – |
| Non-Compete | 1/1 = 100.0% [2.5–100.0] | 1/1 | – |
| Non-Disparagement | 1/1 = 100.0% [2.5–100.0] | 1/1 | – |
| Non-Transferable License | 1/1 = 100.0% [2.5–100.0] | 0/1 | 2/2 = 100.0% [15.8–100.0] |
| Notice Period To Terminate Renewal | 3/3 = 100.0% [29.2–100.0] | 0/3 | 1/1 = 100.0% [2.5–100.0] |
| Parties | 8/8 = 100.0% [63.1–100.0] | 0/8 | – |
| Post-Termination Services | 4/4 = 100.0% [39.8–100.0] | 0/4 | 2/2 = 100.0% [15.8–100.0] |
| Price Restrictions | 1/1 = 100.0% [2.5–100.0] | 1/1 | – |
| Renewal Term | 4/4 = 100.0% [39.8–100.0] | 0/4 | 3/3 = 100.0% [29.2–100.0] |
| Revenue/Profit Sharing | 2/2 = 100.0% [15.8–100.0] | 1/2 | 0/1 = 0.0% [0.0–97.5] |
| Source Code Escrow | – | – | 4/4 = 100.0% [39.8–100.0] |
| Termination For Convenience | 4/4 = 100.0% [39.8–100.0] | 0/4 | – |
| Third Party Beneficiary | 1/1 = 100.0% [2.5–100.0] | 0/1 | – |
| Uncapped Liability | 4/4 = 100.0% [39.8–100.0] | 0/4 | 1/1 = 100.0% [2.5–100.0] |
| Unlimited/All-You-Can-Eat-License | – | – | 2/2 = 100.0% [15.8–100.0] |
| Volume Restriction | 0/1 = 0.0% [0.0–97.5] | 0/1 | – |
| Warranty Duration | – | – | 3/3 = 100.0% [29.2–100.0] |
<!-- /FINAL2_CLAUSES -->

## 10 worst failures: version 2, final2, one contract

Order: passage missed, absent clause answered, wrong refusal.

<!-- FINAL2_WORST -->
| # | Contract | Clause type | What went wrong | What the lawyers marked |
|---|---|---|---|---|
| 1 | WELLSFARGOMORTGAGEBACKEDSECURITIES2006-6TRUST\_05\_11\_2006- | Cap On Liability | Right passage not in top 5 (rank 10 of 14 chunks) | "Notwithstanding any provision herein or in the ISDA Form to the contrary, the obligations of Counterparty hereunder are limited re…" |
| 2 | GpaqAcquisitionHoldingsInc\_20200123\_S-4A\_EX-10.6\_1195167 | Exclusivity | Right passage not in top 5 (rank 6 of 21 chunks) | "For the avoidance of doubt, PFHOF has the exclusive and sole relationship with the NFL, its 32 Member Clubs, NFL Legends and Gold …" |
| 3 | BNLFINANCIALCORP\_03\_30\_2007-EX-10.8-OUTSOURCING AGREEMENT | Volume Restriction | Right passage not in top 5 (rank 6 of 16 chunks) | "During the term of this Agreement, VIP shall provide BNL such access as necessary to the VIP System to allow BNL to attach one dat…" |
| 4 | GpaqAcquisitionHoldingsInc\_20200123\_S-4A\_EX-10.6\_1195167 | Cap On Liability | Absent, but the app answered (score 0.8545) | nothing (clause absent) |
| 5 | WELLSFARGOMORTGAGEBACKEDSECURITIES2006-6TRUST\_05\_11\_2006- | Revenue/Profit Sharing | Absent, but the app answered (score 0.679) | nothing (clause absent) |
| 6 | GWG HOLDINGS, INC. - ORDERLY MARKETING AGREEMENT | Change Of Control | Absent, but the app answered (score 0.544) | nothing (clause absent) |
| 7 | GpaqAcquisitionHoldingsInc\_20200123\_S-4A\_EX-10.6\_1195167 | Price Restrictions | Passage found at rank 1, but refused (score 0.023) | "To the extent that the Village Media Company and PFHOF work collaboratively on media projects, the EP's services on such projects …" |
| 8 | CUROGROUPHOLDINGSCORP\_05\_04\_2020-EX-10.3-SERVICING AGREEM | Covenant Not To Sue | Passage found at rank 1, but refused (score 0.1228) | "Notwithstanding any prior termination of the Owner or this Agreement, the Servicer shall not at any time with respect to the Owner…" |
| 9 | GAINSCOINC\_01\_21\_2010-EX-10.41-SPONSORSHIP AGREEMENT | Non-Disparagement | Passage found at rank 1, but refused (score 0.2215) | "(iii) disparages the products or services of the Sponsor" |
| 10 | GAINSCOINC\_01\_21\_2010-EX-10.41-SPONSORSHIP AGREEMENT | Non-Compete | Passage found at rank 2, but refused (score 0.2474) | "Subject to payment by the Sponsor of the sponsorship fee provided for herein, during the term of this Agreement Racing shall cause…" |
<!-- /FINAL2_WORST -->

## Version 1 details (final, one contract)

<!-- FINAL_WORST -->
| # | Contract | Clause type | What went wrong | What the lawyers marked |
|---|---|---|---|---|
| 1 | BLUEROCKRESIDENTIALGROWTHREIT,INC\_06\_01\_2016-EX-1.1-AGENC | Governing Law | Right passage not in top 5 (contract has 65 chunks) | "This Agreement shall be governed by, and construed in accordance with, the laws of the State of New York." |
| 2 | BLUEROCKRESIDENTIALGROWTHREIT,INC\_06\_01\_2016-EX-1.1-AGENC | Parties | Right passage not in top 5 (contract has 65 chunks) | "Compass Point Research & Trading, LLC" |
| 3 | ALLIANCEBANCORPINCOFPENNSYLVANIA\_10\_18\_2006-EX-1.2-AGENCY | Document Name | Right passage not in top 5 (contract has 62 chunks) | "AGENCY AGREEMENT" |
| 4 | ALLIANCEBANCORPINCOFPENNSYLVANIA\_10\_18\_2006-EX-1.2-AGENCY | Governing Law | Right passage not in top 5 (contract has 62 chunks) | "This Agreement shall be governed by and construed in accordance with the laws of the State of New York applicable to agreements ma…" |
| 5 | GluMobileInc\_20070319\_S-1A\_EX-10.09\_436630\_EX-10.09\_Co | Effective Date | Right passage not in top 5 (contract has 46 chunks) | "December 16, 2004" |
| 6 | GluMobileInc\_20070319\_S-1A\_EX-10.09\_436630\_EX-10.09\_Co | Volume Restriction | Right passage not in top 5 (contract has 46 chunks) | "Up to: 1 Java Game (2-D or 3-D to be mutually agreed provided that if the parties are unable to reach an agreement, Licensee's dec…" |
| 7 | ParatekPharmaceuticalsInc\_20170505\_10-KA\_EX-10.29\_103238 | Governing Law | Right passage not in top 5 (contract has 45 chunks) | "This Agreement shall be governed by and construed in accordance with the substantive Laws of the [* * *], excluding any rules of c…" |
| 8 | ParatekPharmaceuticalsInc\_20170505\_10-KA\_EX-10.29\_103238 | Parties | Right passage not in top 5 (contract has 45 chunks) | "Paratek Pharmaceuticals, Inc." |
| 9 | GpaqAcquisitionHoldingsInc\_20200123\_S-4A\_EX-10.8\_1195167 | Notice Period To Terminate Renewal | Absent, but the app answered (score 0.788) | nothing (clause absent) |
| 10 | DYNAMEXINC\_06\_06\_1996-EX-10.4-TRANSPORTATION SERVICES AGR | Notice Period To Terminate Renewal | Absent, but the app answered (score 0.7381) | nothing (clause absent) |
<!-- /FINAL_WORST -->

<details><summary>Results per clause type, version 1</summary>

<!-- FINAL_CLAUSES -->
| Clause type | Right passage in top 5 | Answerable wrongly refused | Absent refused |
|---|---|---|---|
| Affiliate License-Licensee | 2/2 = 100.0% [15.8–100.0] | 2/2 | – |
| Affiliate License-Licensor | – | – | 2/2 = 100.0% [15.8–100.0] |
| Agreement Date | 1/4 = 25.0% [0.6–80.6] | 2/4 | – |
| Anti-Assignment | 3/3 = 100.0% [29.2–100.0] | 0/3 | – |
| Audit Rights | 6/6 = 100.0% [54.1–100.0] | 6/6 | – |
| Cap On Liability | 4/4 = 100.0% [39.8–100.0] | 4/4 | 1/1 = 100.0% [2.5–100.0] |
| Change Of Control | 1/1 = 100.0% [2.5–100.0] | 1/1 | 1/1 = 100.0% [2.5–100.0] |
| Competitive Restriction Exception | 2/2 = 100.0% [15.8–100.0] | 2/2 | 1/1 = 100.0% [2.5–100.0] |
| Covenant Not To Sue | 3/3 = 100.0% [29.2–100.0] | 3/3 | – |
| Document Name | 6/9 = 66.7% [29.9–92.5] | 2/9 | – |
| Effective Date | 2/3 = 66.7% [9.4–99.2] | 0/3 | – |
| Exclusivity | 2/2 = 100.0% [15.8–100.0] | 2/2 | – |
| Expiration Date | 5/5 = 100.0% [47.8–100.0] | 2/5 | 1/1 = 100.0% [2.5–100.0] |
| Governing Law | 3/7 = 42.9% [9.9–81.6] | 7/7 | – |
| Insurance | 3/3 = 100.0% [29.2–100.0] | 3/3 | 2/2 = 100.0% [15.8–100.0] |
| Ip Ownership Assignment | 3/4 = 75.0% [19.4–99.4] | 4/4 | 3/3 = 100.0% [29.2–100.0] |
| Irrevocable Or Perpetual License | – | – | 3/3 = 100.0% [29.2–100.0] |
| Joint Ip Ownership | – | – | 1/1 = 100.0% [2.5–100.0] |
| License Grant | 4/5 = 80.0% [28.4–99.5] | 4/5 | – |
| Liquidated Damages | 2/2 = 100.0% [15.8–100.0] | 2/2 | – |
| Most Favored Nation | 1/1 = 100.0% [2.5–100.0] | 1/1 | – |
| No-Solicit Of Customers | 1/1 = 100.0% [2.5–100.0] | 1/1 | 3/3 = 100.0% [29.2–100.0] |
| No-Solicit Of Employees | – | – | 1/1 = 100.0% [2.5–100.0] |
| Non-Compete | 2/2 = 100.0% [15.8–100.0] | 2/2 | 2/2 = 100.0% [15.8–100.0] |
| Non-Disparagement | – | – | 1/1 = 100.0% [2.5–100.0] |
| Non-Transferable License | 2/3 = 66.7% [9.4–99.2] | 3/3 | 1/1 = 100.0% [2.5–100.0] |
| Notice Period To Terminate Renewal | 2/2 = 100.0% [15.8–100.0] | 0/2 | 0/2 = 0.0% [0.0–84.2] |
| Parties | 2/8 = 25.0% [3.2–65.1] | 4/8 | – |
| Post-Termination Services | 2/3 = 66.7% [9.4–99.2] | 3/3 | 2/2 = 100.0% [15.8–100.0] |
| Renewal Term | 1/1 = 100.0% [2.5–100.0] | 1/1 | – |
| Revenue/Profit Sharing | 3/4 = 75.0% [19.4–99.4] | 4/4 | 1/1 = 100.0% [2.5–100.0] |
| Rofr/Rofo/Rofn | 2/2 = 100.0% [15.8–100.0] | 2/2 | 1/1 = 100.0% [2.5–100.0] |
| Source Code Escrow | – | – | 1/1 = 100.0% [2.5–100.0] |
| Termination For Convenience | 2/2 = 100.0% [15.8–100.0] | 2/2 | – |
| Third Party Beneficiary | 1/1 = 100.0% [2.5–100.0] | 1/1 | 3/3 = 100.0% [29.2–100.0] |
| Uncapped Liability | 3/3 = 100.0% [29.2–100.0] | 3/3 | 1/1 = 100.0% [2.5–100.0] |
| Unlimited/All-You-Can-Eat-License | – | – | 2/2 = 100.0% [15.8–100.0] |
| Volume Restriction | 0/1 = 0.0% [0.0–97.5] | 1/1 | 2/2 = 100.0% [15.8–100.0] |
| Warranty Duration | 1/1 = 100.0% [2.5–100.0] | 1/1 | 2/2 = 100.0% [15.8–100.0] |
<!-- /FINAL_CLAUSES -->

</details>

## Run it again

```bash
cd backend && npm ci
node eval/cuad/download.js                                # CUAD, about 18 MB
node eval/cuad/cuad.js                                    # check the selection against the seed
node eval/cuad/run.js final2 --check                      # version 2 on unseen contracts
node eval/cuad/run.js final --check                       # version 1
node eval/cuad/run.js dev --embedders local,minilm --check
node eval/cuad/train-clauses.js                           # retrain the classifier
node eval/cuad/report.js                                  # rebuild the tables above
```

MiniLM is downloaded from huggingface.co on first use. To use version 2 in a workspace, set `retrievalStrategy` to `clause`.
