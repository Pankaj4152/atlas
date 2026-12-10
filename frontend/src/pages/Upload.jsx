import React, { useState } from 'react';
import { Upload, FileText, ArrowRight, Loader2, AlertCircle, X } from 'lucide-react';

const WINDOW_OPTIONS = [
  { value: '30s', label: '30 seconds' },
  { value: '1min', label: '1 minute' },
  { value: '5min', label: '5 minutes' },
];

export default function UploadPage({ onAnalysisComplete }) {
  const [file, setFile] = useState(null);
  const [windowSize, setWindowSize] = useState('1min');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [error, setError] = useState(null);
  const [dragOver, setDragOver] = useState(false);

  const handleDrop = (e) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      setFile(e.dataTransfer.files[0]);
      setError(null);
    }
  };

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files[0]) {
      setFile(e.target.files[0]);
      setError(null);
    }
  };

  const uploadAndAnalyze = async (targetFile) => {
    setIsAnalyzing(true);
    setError(null);

    try {
      const formData = new FormData();
      formData.append('file', targetFile);

      const uploadRes = await fetch('/api/upload', {
        method: 'POST',
        body: formData,
      });

      if (!uploadRes.ok) {
        const errBody = await uploadRes.json().catch(() => ({}));
        throw new Error(errBody.detail || 'Failed to upload log file.');
      }

      const uploadData = await uploadRes.json();
      const fileId = uploadData.file.file_id;

      const analyzeRes = await fetch(
        `/api/analyze/${fileId}?window_size=${encodeURIComponent(windowSize)}`,
        { method: 'POST' }
      );

      if (!analyzeRes.ok) {
        const errBody = await analyzeRes.json().catch(() => ({}));
        throw new Error(errBody.detail || 'Analysis pipeline failed.');
      }

      const resultData = await analyzeRes.json();
      onAnalysisComplete(resultData.report_id, resultData.report);
    } catch (err) {
      setError(err.message || 'An unexpected error occurred.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleAnalyze = () => {
    if (!file) return;
    uploadAndAnalyze(file);
  };

  const handleLoadSample = () => {
    const sampleText = `2026-11-18 10:00:01 INFO [system] Server process started with PID 4120
2026-11-18 10:00:02 INFO [db] Database connection pool initialized with 20 connections
2026-11-18 10:00:05 INFO [auth] User 1029 authenticated successfully from 192.168.1.10
2026-11-18 10:01:10 WARN [system] Memory usage reached 78% of threshold
2026-11-18 10:01:35 WARN [db] Query slow: SELECT * FROM transactions executed in 1240ms
2026-11-18 10:02:15 INFO [auth] User 1032 authenticated successfully from 192.168.1.33
2026-11-18 10:03:01 WARN [db] High latency on db connection checkout: 2300ms
2026-11-18 10:03:02 ERROR [db] Connection pool exhausted: active=20, max=20, pending=15
2026-11-18 10:03:03 ERROR [api] Connection timeout to database server 10.0.0.5:5432 after 5000ms
2026-11-18 10:03:04 ERROR [api] Failed to process request POST /api/v1/orders: 500 Internal Server Error
2026-11-18 10:03:07 ERROR [db] Database connection refused: host 10.0.0.5 unavailable
2026-11-18 10:03:10 CRITICAL [system] Service worker thread #3 crashed: unhandled DBConnectionError
2026-11-18 10:03:15 CRITICAL [system] Service worker thread #4 crashed: unhandled DBConnectionError
2026-11-18 10:03:20 CRITICAL [system] Out of active workers: 0 of 4 workers responding
2026-11-18 10:04:05 INFO [system] Spawned 4 replacement worker threads
2026-11-18 10:04:10 INFO [db] Database connection re-established with host 10.0.0.5`;

    const sampleBlob = new Blob([sampleText], { type: 'text/plain' });
    const sampleFileObj = new File([sampleBlob], 'sample_server.log', { type: 'text/plain' });
    setFile(sampleFileObj);
    uploadAndAnalyze(sampleFileObj);
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12 sm:py-16">
      <div className="mb-8">
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-900">
          Analyze server logs
        </h1>
        <p className="text-sm text-zinc-500 mt-1.5">
          Upload a log file to mine templates with Drain3, detect anomalies with an ML ensemble, and generate root-cause diagnostics.
        </p>
      </div>

      {/* Main Upload Card */}
      <div className="bg-white border border-zinc-200 rounded-xl p-6 shadow-xs">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleDrop}
          className={`border border-dashed rounded-lg p-8 text-center transition-colors ${
            dragOver
              ? 'border-zinc-900 bg-zinc-50'
              : 'border-zinc-300 hover:border-zinc-400 bg-zinc-50/40'
          }`}
        >
          <div className="w-10 h-10 rounded-lg bg-white border border-zinc-200 flex items-center justify-center mx-auto mb-3 text-zinc-600 shadow-2xs">
            <Upload className="w-4 h-4" />
          </div>

          <p className="text-sm font-medium text-zinc-900">
            Drop a log file here, or{' '}
            <label className="underline underline-offset-4 hover:text-zinc-600 cursor-pointer">
              browse
              <input
                type="file"
                className="hidden"
                accept=".log,.txt,.csv"
                onChange={handleFileChange}
              />
            </label>
          </p>
          <p className="text-xs text-zinc-500 mt-1">
            Supports .log, .txt, and .csv (standard server logs, HDFS, BGL, syslog)
          </p>

          {file && (
            <div className="mt-5 inline-flex items-center gap-2.5 px-3 py-1.5 rounded-md bg-white border border-zinc-200 text-xs text-zinc-800 shadow-2xs">
              <FileText className="w-3.5 h-3.5 text-zinc-500" />
              <span className="font-medium font-mono">{file.name}</span>
              <span className="text-zinc-400 tabular-nums">
                {(file.size / 1024).toFixed(1)} KB
              </span>
              <button
                type="button"
                onClick={() => setFile(null)}
                className="text-zinc-400 hover:text-zinc-700 ml-1 cursor-pointer"
                aria-label="Remove file"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {error && (
          <div className="mt-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 flex items-center gap-2.5 text-xs">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Controls Footer */}
        <div className="mt-5 pt-5 border-t border-zinc-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <label htmlFor="window-size" className="text-xs font-medium text-zinc-600">
              Time window
            </label>
            <select
              id="window-size"
              value={windowSize}
              onChange={(e) => setWindowSize(e.target.value)}
              disabled={isAnalyzing}
              className="text-xs bg-zinc-50 border border-zinc-200 rounded-md px-2.5 py-1.5 text-zinc-800 focus:outline-none focus:border-zinc-400"
            >
              {WINDOW_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleLoadSample}
              disabled={isAnalyzing}
              className="px-3.5 py-2 rounded-md text-xs font-medium text-zinc-700 hover:bg-zinc-100 border border-zinc-200 transition-colors cursor-pointer disabled:opacity-50"
            >
              Run sample log
            </button>

            <button
              type="button"
              onClick={handleAnalyze}
              disabled={!file || isAnalyzing}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-md text-xs font-medium bg-zinc-900 hover:bg-zinc-800 text-white transition-colors cursor-pointer disabled:bg-zinc-200 disabled:text-zinc-400 disabled:cursor-not-allowed"
            >
              {isAnalyzing ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Analyzing...</span>
                </>
              ) : (
                <>
                  <span>Analyze</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Minimal Pipeline Reference */}
      <div className="mt-8 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
        <div className="p-4 rounded-lg border border-zinc-200/80 bg-white">
          <div className="font-mono text-zinc-400 mb-1">01 / Parse & Mine</div>
          <div className="font-medium text-zinc-900">Drain3 Clustering</div>
          <p className="text-zinc-500 mt-1 leading-relaxed">
            Normalizes timestamps and extracts recurring log templates with dynamic token masking.
          </p>
        </div>

        <div className="p-4 rounded-lg border border-zinc-200/80 bg-white">
          <div className="font-mono text-zinc-400 mb-1">02 / Detect</div>
          <div className="font-medium text-zinc-900">Ensemble Scoring</div>
          <p className="text-zinc-500 mt-1 leading-relaxed">
            Combines Rule thresholds, Z-Score spikes, and Isolation Forest outlier detection.
          </p>
        </div>

        <div className="p-4 rounded-lg border border-zinc-200/80 bg-white">
          <div className="font-mono text-zinc-400 mb-1">03 / Diagnose</div>
          <div className="font-medium text-zinc-900">LLM Root Cause</div>
          <p className="text-zinc-500 mt-1 leading-relaxed">
            Summarizes flagged windows with probable failure causes and remediation steps.
          </p>
        </div>
      </div>
    </div>
  );
}
