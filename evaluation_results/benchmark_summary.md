# Model Evaluation & Benchmark Summary
**Synthetic Dataset:** `production_server_large.log` (5000 logs, 63 time windows) using independent manifest `production_server_ground_truth.json`
**Real-World Dataset:** `BGL_2k.log` (2,000 logs) using independent per-line BGL alert tags
**Evaluated At:** 2026-12-11 16:25:23

## Quantitative Comparison Table (Independent Ground Truth & Confusion Counts)
| Model                                       |   Precision |   Recall |   F1-Score | False Positive Rate   |   Latency (ms) |   TP |   FP |   FN |   TN |
|:--------------------------------------------|------------:|---------:|-----------:|:----------------------|---------------:|-----:|-----:|-----:|-----:|
| Rule-Based (Baseline)                       |      0.25   |   0.7    |     0.3684 | 39.6%                 |           5.08 |    7 |   21 |    3 |   32 |
| Z-Score (Statistical)                       |      1      |   0.7    |     0.8235 | 0.0%                  |           2.88 |    7 |    0 |    3 |   53 |
| Isolation Forest (All Features)             |      1      |   0.1    |     0.1818 | 0.0%                  |         201.56 |    1 |    0 |    9 |   53 |
| Isolation Forest (No Drain3 Ablation)       |      1      |   0.1    |     0.1818 | 0.0%                  |         225.43 |    1 |    0 |    9 |   53 |
| Consensus Ensemble (2-of-3 / Crit)          |      1      |   0.7    |     0.8235 | 0.0%                  |         313.72 |    7 |    0 |    3 |   53 |
| Weighted Ensemble (0.25/0.25/0.50 >= 0.70)  |      1      |   0.4    |     0.5714 | 0.0%                  |         348.55 |    4 |    0 |    6 |   53 |
| Zero-Leakage Baseline Ensemble (Test Split) |      1      |   0.5714 |     0.7273 | 0.0%                  |         387.05 |    4 |    0 |    3 |   32 |
| Hybrid Consensus on Real BGL_2k.log         |      0.4325 |   1      |     0.6039 | 13.1%                 |        1889.52 |  125 |  164 |    0 | 1091 |

## Methodology Notes
1. **Independent Labels (No Rule Leakage)**: Synthetic ground truth comes from the generator's injected failure manifest (`auth_bruteforce`, `memory_gc_strain`, `db_pool_exhaustion`), not from detector rules. BGL labels come directly from LogHub's `-` vs alert tag prefix.
2. **Zero-Leakage Baseline Split**: `LogTemplateExtractor` and `EnsembleDetector` are fitted strictly on healthy raw logs from the first 24 minutes before transforming and scoring the unseen test split.
3. **Weighted vs Consensus**: Weighting `0.25/0.25/0.50` (`threshold=0.70`) requires Isolation Forest agreement when no `CRITICAL` log is present, trading sensitivity on pure error-count spikes for multivariate confirmation.
