# Model Evaluation & Benchmark Summary
**Dataset:** `production_server_large.log` (5000 logs, 63 time windows)
**Evaluated At:** 2026-12-11 15:45:41

> **Note:** Ground truth in this script is derived from injected failure intervals in the synthetic `production_server_large.log` dataset; metrics on unseen real-world logs (e.g., HDFS/BGL) depend on independent dataset labels.

## Quantitative Comparison Table (with Confusion Matrix Counts)
| Model                                      |   Precision |   Recall |   F1-Score | False Positive Rate   |   Latency (ms) |   TP |   FP |   FN |   TN |
|:-------------------------------------------|------------:|---------:|-----------:|:----------------------|---------------:|-----:|-----:|-----:|-----:|
| Rule-Based (Baseline)                      |       0.25  |   1      |     0.4    | 37.5%                 |           6.65 |    7 |   21 |    0 |   35 |
| Z-Score (Statistical)                      |       0.875 |   1      |     0.9333 | 1.8%                  |           3.78 |    7 |    1 |    0 |   55 |
| Isolation Forest (All Features)            |       1     |   0.1429 |     0.25   | 0.0%                  |         457.03 |    1 |    0 |    6 |   56 |
| Isolation Forest (No Drain3 Ablation)      |       1     |   0.1429 |     0.25   | 0.0%                  |         864.71 |    1 |    0 |    6 |   56 |
| Hybrid Consensus Ensemble                  |       1     |   1      |     1      | 0.0%                  |         874.87 |    7 |    0 |    0 |   56 |
| Hybrid Weighted Ensemble (0.3/0.3/0.4)     |       1     |   1      |     1      | 0.0%                  |         863.84 |    7 |    0 |    0 |   56 |
| Baseline-Trained Ensemble (Last 60% Split) |       0.8   |   1      |     0.8889 | 2.9%                  |         161.43 |    4 |    1 |    0 |   33 |

## Key Academic Insights
1. **Rule-Based Baseline**: Fast but rigid; suffers from false positives when operational thresholds fluctuate.
2. **Z-Score (Statistical)**: Effective on volume spikes, but blind to subtle multi-variable interactions.
3. **Isolation Forest & Drain3 Ablation**: Compares multivariate detection with and without Drain3-derived template features (`rare_events`, `new_template_count`, `template_entropy`).
4. **Hybrid Consensus vs Weighted Ensemble vs Baseline Split**: Evaluates both retrospective voting and chronological train-on-healthy baseline generalization.
