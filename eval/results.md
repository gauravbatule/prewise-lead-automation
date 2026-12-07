# Evaluation results

The 35 synthetic inputs use fixed labels for score, route and seven extraction fields. The intake-only safety cases are graded on the audited fallback fields. Duplicates and repeat events count as submissions. The timeout and identity assertions are reported in JSON.

**Offline measurements.** These compare two rule-based extraction baselines using the same downstream workflow. They provide no evidence about live LLM prompt quality. Run with an OpenAI key for a measured prompt comparison.

| Variant | Score accuracy | Hot recall | Routing | Field accuracy | Dedup and replay | p50 / p95 ms | USD / lead |
|---|---:|---:|---:|---:|---:|---:|---:|
| v1 | 91.4% | 81.8% | 94.3% | 97.1% | 100.0% | 0.53 / 2.04 | 0.000000 |
| v2 | 100.0% | 100.0% | 100.0% | 100.0% | 100.0% | 0.39 / 0.78 | 0.000000 |

The offline v2 baseline recognizes additional typo, Hinglish and Marathi evidence. Retain v2 for the offline demo. A live prompt selection requires live results. Hot recall is protected by accepting multiple combinations of strong signals and routing genuinely uncertain cases to clarification or human review. The labels drove baseline development, so a fresh holdout set is needed before production.

## v1

Rows are expected classes. Columns are predicted classes.

| Expected | Hot | Warm | Cold | Precision | Recall |
|---|---:|---:|---:|---:|---:|
| Hot | 9 | 0 | 2 | 100.0% | 81.8% |
| Warm | 0 | 8 | 1 | 100.0% | 88.9% |
| Cold | 0 | 0 | 15 | 83.3% | 100.0% |

### Errors and differences

- n1 expected Hot/book and observed Cold/clarify. Field mismatches include need, timeline, decisionMaker.
- n3 expected Hot/book and observed Cold/clarify. Field mismatches include need, timeline, decisionMaker.
- n4 expected Warm/clarify and observed Cold/clarify. Field mismatches include need.

## v2

Rows are expected classes. Columns are predicted classes.

| Expected | Hot | Warm | Cold | Precision | Recall |
|---|---:|---:|---:|---:|---:|
| Hot | 11 | 0 | 0 | 100.0% | 100.0% |
| Warm | 0 | 9 | 0 | 100.0% | 100.0% |
| Cold | 0 | 0 | 15 | 100.0% | 100.0% |

### Errors and differences

The harness observed zero mismatches.
