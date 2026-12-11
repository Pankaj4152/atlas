import React, { useState } from 'react';
import { Upload, ArrowRight, Loader2, AlertCircle, GitCompare } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts';

const RISK_STYLES = {
  high: 'bg-red-50 text-red-700 border-red-200',
  medium: 'bg-amber-50 text-amber-700 border-amber-200',
  low: 'bg-emerald-50 text-emerald-700 border-emerald-200',
};

export default function ComparePage() {
  const [beforeFile, setBeforeFile] = useState(null);
  const [afterFile, setAfterFile] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);

  const uploadOne = async (fileObj) => {
    const fd = new FormData();
    fd.append('file', fileObj);
    const res = await fetch('/api/upload', { method: 'POST', body: fd });
    if (!res.ok) throw new Error(`Failed to upload ${fileObj.name}`);
    const data = await res.json();
    return data.file.file_id;
  };

  const runCompare = async (bFile, aFile) => {
    setLoading(true);
    setError(null);
    try {
      const [bId, aId] = await Promise.all([uploadOne(bFile), uploadOne(aFile)]);
      const res = await fetch('/api/compare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ before_file_id: bId, after_file_id: aId, window_size: '1min' }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Comparison failed.');
      }
      setResult(await res.json());
    } catch (err) {
      setError(err.message || 'Unable to compare log files.');
    } finally {
      setLoading(false);
    }
  };

  const handleLoadSampleCompare = () => {
    const beforeTxt = `2026-11-18 10:00:01 INFO [api] GET /health 200 OK (latency=5ms)
2026-11-18 10:00:10 INFO [auth] User 101 authenticated
2026-11-18 10:01:05 INFO [api] POST /orders 201 Created (latency=24ms)
2026-11-18 10:01:20 INFO [db] Query completed in 18ms
2026-11-18 10:02:10 INFO [api] GET /items 200 OK (latency=12ms)
2026-11-18 10:02:30 WARN [db] Query slow in 850ms`;

    const afterTxt = `2026-11-18 11:00:01 INFO [api] GET /health 200 OK (latency=9ms)
2026-11-18 11:00:15 WARN [db] High latency on db connection checkout: 2100ms
2026-11-18 11:01:02 ERROR [db] Connection pool exhausted: active=20, max=20, pending=12
2026-11-18 11:01:05 ERROR [api] Upstream timeout HTTP 504 after 5000ms
2026-11-18 11:01:08 CRITICAL [worker] Consumer thread crashed: DBConnectionError
2026-11-18 11:02:04 ERROR [api] Failed request POST /orders HTTP 500`;

    const fBefore = new File([new Blob([beforeTxt], { type: 'text/plain' })], 'v1.0_before.log', { type: 'text/plain' });
    const fAfter = new File([new Blob([afterTxt], { type: 'text/plain' })], 'v1.1_after.log', { type: 'text/plain' });
    setBeforeFile(fBefore);
    setAfterFile(fAfter);
    runCompare(fBefore, fAfter);
  };

  const chartData = result
    ? [
        { metric: 'Error Rate (%)', Before: result.before.error_rate_pct, After: result.after.error_rate_pct },
        { metric: 'Warning Rate (%)', Before: result.before.warning_rate_pct, After: result.after.warning_rate_pct },
        { metric: 'Flagged Windows', Before: result.before.flagged_windows, After: result.after.flagged_windows },
        { metric: 'Incidents', Before: result.before.total_incidents, After: result.after.total_incidents },
      ]
    : [];

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-zinc-900 tracking-tight">Before / After Comparison</h1>
          <p className="text-xs text-zinc-500 mt-1">
            Compare pre-deployment and post-deployment logs to detect error-rate regressions and new unseen templates.
          </p>
        </div>

        <button
          onClick={handleLoadSampleCompare}
          disabled={loading}
          className="px-3.5 py-2 rounded-md text-xs font-medium text-zinc-700 bg-white hover:bg-zinc-100 border border-zinc-200 transition-colors cursor-pointer self-start sm:self-auto"
        >
          Run sample v1.0 vs v1.1
        </button>
      </div>

      {/* Upload Selectors */}
      <div className="bg-white border border-zinc-200 rounded-xl p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
        <label className="border border-dashed border-zinc-300 rounded-lg p-4 hover:border-zinc-400 cursor-pointer flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-medium text-zinc-500">Before (Baseline / v1.0)</div>
            <div className="text-xs font-mono text-zinc-900 mt-1 truncate">
              {beforeFile ? beforeFile.name : 'Select baseline log file (.log, .txt, .csv)'}
            </div>
          </div>
          <Upload className="w-4 h-4 text-zinc-400 shrink-0" />
          <input
            type="file"
            className="hidden"
            accept=".log,.txt,.csv"
            onChange={(e) => e.target.files?.[0] && setBeforeFile(e.target.files[0])}
          />
        </label>

        <label className="border border-dashed border-zinc-300 rounded-lg p-4 hover:border-zinc-400 cursor-pointer flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-medium text-zinc-500">After (Post-Deployment / v1.1)</div>
            <div className="text-xs font-mono text-zinc-900 mt-1 truncate">
              {afterFile ? afterFile.name : 'Select post-deployment log file (.log, .txt, .csv)'}
            </div>
          </div>
          <Upload className="w-4 h-4 text-zinc-400 shrink-0" />
          <input
            type="file"
            className="hidden"
            accept=".log,.txt,.csv"
            onChange={(e) => e.target.files?.[0] && setAfterFile(e.target.files[0])}
          />
        </label>

        <div className="md:col-span-2 flex items-center justify-end">
          <button
            onClick={() => beforeFile && afterFile && runCompare(beforeFile, afterFile)}
            disabled={!beforeFile || !afterFile || loading}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-md text-xs font-medium bg-zinc-900 hover:bg-zinc-800 text-white transition-colors cursor-pointer disabled:bg-zinc-200 disabled:text-zinc-400"
          >
            {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <GitCompare className="w-3.5 h-3.5" />}
            <span>{loading ? 'Comparing...' : 'Compare logs'}</span>
            {!loading && <ArrowRight className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4" />
          <span>{error}</span>
        </div>
      )}

      {result && (
        <div className="space-y-6">
          {/* Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-zinc-200 rounded-xl p-4">
              <div className="text-xs text-zinc-500">Regression risk</div>
              <div className="mt-1.5">
                <span
                  className={`px-2 py-0.5 rounded text-xs font-medium uppercase border ${
                    RISK_STYLES[result.regression_risk] || RISK_STYLES.low
                  }`}
                >
                  {result.regression_risk}
                </span>
              </div>
            </div>

            <div className="bg-white border border-zinc-200 rounded-xl p-4">
              <div className="text-xs text-zinc-500">Error rate shift</div>
              <div className="text-xl font-semibold text-zinc-900 mt-1 tabular-nums">
                {result.before.error_rate_pct}% → {result.after.error_rate_pct}%
              </div>
              <div className="text-xs text-zinc-400 mt-0.5 tabular-nums">
                Delta: {result.delta.error_rate_pct >= 0 ? `+${result.delta.error_rate_pct}` : result.delta.error_rate_pct}%
              </div>
            </div>

            <div className="bg-white border border-zinc-200 rounded-xl p-4">
              <div className="text-xs text-zinc-500">New error templates</div>
              <div className="text-xl font-semibold text-zinc-900 mt-1 tabular-nums">
                {result.delta.new_templates_count}
              </div>
              <div className="text-xs text-zinc-400 mt-0.5">Unseen in baseline</div>
            </div>

            <div className="bg-white border border-zinc-200 rounded-xl p-4">
              <div className="text-xs text-zinc-500">Most affected service</div>
              <div className="text-xl font-semibold text-zinc-900 mt-1 font-mono truncate">
                {result.delta.most_affected_service}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Chart */}
            <div className="bg-white border border-zinc-200 rounded-xl p-5">
              <h2 className="text-sm font-medium text-zinc-900 mb-4">Normalized metrics comparison</h2>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f4f4f5" vertical={false} />
                    <XAxis dataKey="metric" stroke="#a1a1aa" fontSize={11} tickLine={false} axisLine={false} />
                    <YAxis stroke="#a1a1aa" fontSize={11} tickLine={false} axisLine={false} />
                    <Tooltip contentStyle={{ backgroundColor: '#fff', borderColor: '#e4e4e7', borderRadius: '8px', fontSize: '12px' }} />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar dataKey="Before" fill="#a1a1aa" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="After" fill="#dc2626" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Findings */}
            <div className="bg-white border border-zinc-200 rounded-xl p-5 space-y-3">
              <h2 className="text-sm font-medium text-zinc-900">Regression findings</h2>
              <ul className="space-y-2 text-xs text-zinc-700 list-disc list-inside">
                {result.findings.map((f, i) => (
                  <li key={i}>{f}</li>
                ))}
              </ul>

              {result.new_templates && result.new_templates.length > 0 && (
                <div className="pt-3 border-t border-zinc-100">
                  <div className="text-xs font-medium text-zinc-500 mb-2">New templates in post-deployment log</div>
                  <div className="space-y-1.5 max-h-40 overflow-y-auto font-mono text-[11px]">
                    {result.new_templates.map((t, i) => (
                      <div key={i} className="p-2 rounded bg-zinc-50 border border-zinc-200 flex justify-between gap-2">
                        <span className="text-zinc-800 break-all">{t.template}</span>
                        <span className="text-zinc-500 shrink-0 tabular-nums">{t.count}×</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
