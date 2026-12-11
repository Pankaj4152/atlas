import React, { useState, useMemo } from 'react';
import { Download, Plus, ChevronRight, Clock, AlertCircle, Search } from 'lucide-react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  BarChart,
  Bar,
  Cell,
  LineChart,
  Line,
  ReferenceLine,
} from 'recharts';

const SEVERITY_BADGES = {
  critical: 'bg-red-50 text-red-700 border-red-200',
  high: 'bg-orange-50 text-orange-700 border-orange-200',
  medium: 'bg-amber-50 text-amber-700 border-amber-200',
  low: 'bg-zinc-100 text-zinc-700 border-zinc-200',
};

const LOG_LEVEL_STYLES = {
  CRITICAL: 'bg-red-50 text-red-700 border-red-200',
  ERROR: 'bg-orange-50 text-orange-700 border-orange-200',
  WARNING: 'bg-amber-50 text-amber-700 border-amber-200',
  INFO: 'bg-blue-50 text-blue-700 border-blue-200',
  DEBUG: 'bg-zinc-100 text-zinc-600 border-zinc-200',
};

const TOOLTIP_STYLE = {
  backgroundColor: '#ffffff',
  borderColor: '#e4e4e7',
  borderRadius: '8px',
  fontSize: '12px',
};

export default function DashboardPage({ reportId, reportData, onSelectIncident, onNewAnalysis }) {
  const [activeTab, setActiveTab] = useState('overview'); // 'overview' | 'explorer' | 'templates'
  const [severityFilter, setSeverityFilter] = useState('all');

  // Log Explorer filters
  const [logSearch, setLogSearch] = useState('');
  const [logLevel, setLogLevel] = useState('ALL');
  const [logComponent, setLogComponent] = useState('ALL');
  const [rareOnly, setRareOnly] = useState(false);

  const summary = reportData?.summary || {};
  const fileInfo = reportData?.file_info || {};
  const parsingQuality = reportData?.parsing_quality || null;
  const llmTelemetry = reportData?.llm_telemetry || null;
  const incidents = reportData?.incidents || [];
  const topTemplates = reportData?.top_templates || [];
  const componentStats = reportData?.component_stats || [];
  const logs = useMemo(() => reportData?.logs || [], [reportData]);

  const timeline = useMemo(
    () =>
      (reportData?.timeline || []).map((t, i) => ({
        ...t,
        label: t.window ? t.window.split(' ')[1]?.slice(0, 5) || `W${i + 1}` : `W${i + 1}`,
      })),
    [reportData]
  );

  const availableComponents = useMemo(() => {
    const set = new Set(logs.map((l) => l.component).filter(Boolean));
    return ['ALL', ...Array.from(set).sort()];
  }, [logs]);

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return logs.filter((l) => {
      if (logLevel !== 'ALL' && l.level !== logLevel) return false;
      if (logComponent !== 'ALL' && l.component !== logComponent) return false;
      if (rareOnly && !l.is_rare) return false;
      if (q) {
        const hay = `${l.message} ${l.component} ${l.event_id}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [logs, logSearch, logLevel, logComponent, rareOnly]);

  if (!reportData) return null;

  const sevDist = summary.severity_distribution || {};
  const chartData = [
    { name: 'CRITICAL', count: sevDist.CRITICAL || 0, color: '#dc2626' },
    { name: 'ERROR', count: sevDist.ERROR || 0, color: '#ea580c' },
    { name: 'WARNING', count: sevDist.WARNING || 0, color: '#d97706' },
    { name: 'INFO', count: sevDist.INFO || 0, color: '#3b82f6' },
  ];

  const filteredIncidents =
    severityFilter === 'all'
      ? incidents
      : incidents.filter((inc) => inc.severity === severityFilter);

  const flaggedWindows = timeline.filter((w) => w.is_anomaly || w.detector_votes > 0);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-zinc-500 font-mono mb-1">
            <span>{reportId}</span>
            <span>•</span>
            <span>{fileInfo.file_size_kb} KB</span>
            <span>•</span>
            <span>{fileInfo.duration_seconds}s</span>
            {fileInfo.analysis_mode && (
              <>
                <span>•</span>
                <span>
                  {fileInfo.analysis_mode}
                  {fileInfo.baseline_id ? ` (${fileInfo.baseline_id})` : ''}
                </span>
              </>
            )}
          </div>
          <h1 className="text-xl font-semibold text-zinc-900 tracking-tight">
            {fileInfo.file_name || 'Analysis Report'}
          </h1>
        </div>

        <div className="flex items-center gap-2.5">
          <a
            href={`/api/reports/${reportId}/pdf`}
            download
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-medium text-zinc-700 bg-white hover:bg-zinc-100 border border-zinc-200 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export PDF</span>
          </a>
          <button
            onClick={onNewAnalysis}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-medium bg-zinc-900 hover:bg-zinc-800 text-white transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New analysis</span>
          </button>
        </div>
      </div>

      {/* View Tabs */}
      <div className="border-b border-zinc-200 flex items-center gap-6 text-xs font-medium">
        <button
          onClick={() => setActiveTab('overview')}
          className={`pb-3 border-b-2 transition-colors cursor-pointer ${
            activeTab === 'overview'
              ? 'border-zinc-900 text-zinc-900'
              : 'border-transparent text-zinc-500 hover:text-zinc-800'
          }`}
        >
          Overview & ML Breakdown
        </button>
        <button
          onClick={() => setActiveTab('explorer')}
          className={`pb-3 border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
            activeTab === 'explorer'
              ? 'border-zinc-900 text-zinc-900'
              : 'border-transparent text-zinc-500 hover:text-zinc-800'
          }`}
        >
          <span>Log Explorer</span>
          <span className="px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-600 font-mono text-[10px] tabular-nums">
            {logs.length}
          </span>
        </button>
        <button
          onClick={() => setActiveTab('templates')}
          className={`pb-3 border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
            activeTab === 'templates'
              ? 'border-zinc-900 text-zinc-900'
              : 'border-transparent text-zinc-500 hover:text-zinc-800'
          }`}
        >
          <span>Drain3 Templates</span>
          <span className="px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-600 font-mono text-[10px] tabular-nums">
            {topTemplates.length}
          </span>
        </button>
      </div>

      {/* TAB 1: OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          {/* KPI Metrics */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-zinc-200 rounded-xl p-4">
              <div className="text-xs font-medium text-zinc-500">Total logs</div>
              <div className="text-2xl font-semibold text-zinc-900 mt-1 tabular-nums">
                {(summary.total_logs || 0).toLocaleString()}
              </div>
              <div className="text-xs text-zinc-400 mt-1 tabular-nums">
                {summary.total_windows || 0} time windows
              </div>
            </div>

            <div className="bg-white border border-zinc-200 rounded-xl p-4">
              <div className="text-xs font-medium text-zinc-500">Flagged windows</div>
              <div className="text-2xl font-semibold text-amber-600 mt-1 tabular-nums">
                {summary.flagged_windows || 0}
              </div>
              <div className="text-xs text-zinc-400 mt-1">ML & statistical outliers</div>
            </div>

            <div className="bg-white border border-zinc-200 rounded-xl p-4">
              <div className="text-xs font-medium text-zinc-500">Critical incidents</div>
              <div className="text-2xl font-semibold text-red-600 mt-1 tabular-nums">
                {summary.critical_incidents || 0}
              </div>
              <div className="text-xs text-zinc-400 mt-1">Immediate attention</div>
            </div>

            <div className="bg-white border border-zinc-200 rounded-xl p-4">
              <div className="text-xs font-medium text-zinc-500">Total incidents</div>
              <div className="text-2xl font-semibold text-zinc-900 mt-1 tabular-nums">
                {summary.total_incidents || 0}
              </div>
              <div className="text-xs text-zinc-400 mt-1">Diagnosed by pipeline</div>
            </div>
          </div>

          {(parsingQuality || llmTelemetry) && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
              {parsingQuality && (
                <div className="bg-white border border-zinc-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-zinc-600">
                    <span className="font-medium text-zinc-900">Parsing quality:</span>
                    <span className="tabular-nums">
                      <strong className="text-zinc-900 font-semibold">{parsingQuality.parse_success_rate}%</strong> parsed
                      ({parsingQuality.unrecognized_records} unrecognized)
                    </span>
                  </div>
                  <div className="text-zinc-500 font-mono text-[11px] tabular-nums">
                    Format: <strong className="text-zinc-800">{parsingQuality.detected_format}</strong> · Missing TS: {parsingQuality.missing_timestamps} · Unknown lvl: {parsingQuality.unknown_severity}
                  </div>
                </div>
              )}

              {llmTelemetry && (
                <div className="bg-white border border-zinc-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-zinc-600">
                    <span className="font-medium text-zinc-900">LLM efficiency & privacy:</span>
                    <span className="tabular-nums">
                      <strong className="text-emerald-700 font-semibold">{llmTelemetry.tokens_saved_pct}%</strong> est. saved
                      ({llmTelemetry.estimated_llm_tokens.toLocaleString()} / {llmTelemetry.estimated_raw_tokens.toLocaleString()})
                    </span>
                  </div>
                  <div className="text-zinc-500 tabular-nums font-mono text-[11px]">
                    PII redacted: <strong className="text-zinc-900">{llmTelemetry.pii_redacted_count}</strong>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Primary Charts: Volume Timeline & Severity Distribution */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 bg-white border border-zinc-200 rounded-xl p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-medium text-zinc-900">Log volume & errors over time</h2>
                <div className="flex items-center gap-4 text-xs text-zinc-500">
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-zinc-400 inline-block" />
                    Total logs
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-red-600 inline-block" />
                    Errors
                  </span>
                </div>
              </div>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={timeline} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f4f4f5" vertical={false} />
                    <XAxis dataKey="label" stroke="#a1a1aa" fontSize={11} tickLine={false} axisLine={false} />
                    <YAxis stroke="#a1a1aa" fontSize={11} tickLine={false} axisLine={false} />
                    <Tooltip contentStyle={TOOLTIP_STYLE} />
                    <Area
                      type="monotone"
                      dataKey="total_logs"
                      stroke="#71717a"
                      strokeWidth={1.5}
                      fill="#f4f4f5"
                      name="Total logs"
                    />
                    <Area
                      type="monotone"
                      dataKey="errors"
                      stroke="#dc2626"
                      strokeWidth={1.5}
                      fill="#fee2e2"
                      fillOpacity={0.6}
                      name="Errors"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white border border-zinc-200 rounded-xl p-5">
              <h2 className="text-sm font-medium text-zinc-900 mb-4">Severity distribution</h2>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f4f4f5" vertical={false} />
                    <XAxis dataKey="name" stroke="#a1a1aa" fontSize={10} tickLine={false} axisLine={false} />
                    <YAxis stroke="#a1a1aa" fontSize={11} tickLine={false} axisLine={false} />
                    <Tooltip contentStyle={TOOLTIP_STYLE} />
                    <Bar dataKey="count" radius={[4, 4, 0, 0]} name="Count">
                      {chartData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Secondary Charts: Component Error Breakdown & ML Anomaly Scores */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Component Breakdown */}
            <div className="bg-white border border-zinc-200 rounded-xl p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-medium text-zinc-900">Errors by service / component</h2>
                <div className="flex items-center gap-3 text-xs text-zinc-500">
                  <span className="flex items-center gap-1">
                    <span className="w-2 h-2 rounded-xs bg-red-600 inline-block" /> Critical
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-2 h-2 rounded-xs bg-orange-600 inline-block" /> Error
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-2 h-2 rounded-xs bg-amber-500 inline-block" /> Warn
                  </span>
                </div>
              </div>
              {componentStats.length === 0 ? (
                <div className="h-52 flex items-center justify-center text-xs text-zinc-400">
                  No component metadata available.
                </div>
              ) : (
                <div className="h-52 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={componentStats}
                      layout="vertical"
                      margin={{ top: 0, right: 12, left: 10, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#f4f4f5" horizontal={false} />
                      <XAxis type="number" stroke="#a1a1aa" fontSize={11} tickLine={false} axisLine={false} />
                      <YAxis
                        type="category"
                        dataKey="component"
                        stroke="#52525b"
                        fontSize={11}
                        width={95}
                        tickLine={false}
                        axisLine={false}
                      />
                      <Tooltip contentStyle={TOOLTIP_STYLE} />
                      <Bar dataKey="critical" stackId="a" fill="#dc2626" name="Critical" />
                      <Bar dataKey="error" stackId="a" fill="#ea580c" name="Error" />
                      <Bar dataKey="warning" stackId="a" fill="#f59e0b" radius={[0, 4, 4, 0]} name="Warning" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            {/* ML Anomaly Scores (Z-Score & Isolation Forest) */}
            <div className="bg-white border border-zinc-200 rounded-xl p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-medium text-zinc-900">ML anomaly scores per window</h2>
                <div className="flex items-center gap-3 text-xs text-zinc-500">
                  <span className="flex items-center gap-1">
                    <span className="w-2.5 h-0.5 bg-indigo-600 inline-block" /> Max Z-Score
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-2.5 h-0.5 bg-rose-600 inline-block" /> IF Score
                  </span>
                </div>
              </div>
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={timeline} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f4f4f5" vertical={false} />
                    <XAxis dataKey="label" stroke="#a1a1aa" fontSize={11} tickLine={false} axisLine={false} />
                    <YAxis stroke="#a1a1aa" fontSize={11} tickLine={false} axisLine={false} />
                    <Tooltip contentStyle={TOOLTIP_STYLE} />
                    <ReferenceLine y={0} stroke="#e4e4e7" />
                    <Line
                      type="monotone"
                      dataKey="max_zscore"
                      stroke="#4f46e5"
                      strokeWidth={1.75}
                      dot={false}
                      name="Max Z-Score"
                    />
                    <Line
                      type="monotone"
                      dataKey="iforest_score"
                      stroke="#e11d48"
                      strokeWidth={1.75}
                      dot={false}
                      name="Isolation Forest Score"
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Detector Consensus Matrix (Flagged Windows) */}
          {flaggedWindows.length > 0 && (
            <div className="bg-white border border-zinc-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-zinc-200 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-medium text-zinc-900">Detector consensus matrix</h2>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    Per-window agreement across Rule-Based, Z-Score, and Isolation Forest models.
                  </p>
                </div>
                <span className="text-xs text-zinc-500 font-mono tabular-nums">
                  {flaggedWindows.length} windows
                </span>
              </div>
              <div className="overflow-x-auto max-h-64">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 bg-zinc-50 border-b border-zinc-200 text-[11px] font-medium text-zinc-500 uppercase tracking-wider">
                    <tr>
                      <th className="py-2.5 px-4">Window</th>
                      <th className="py-2.5 px-3 text-right">Logs</th>
                      <th className="py-2.5 px-3 text-right">Errors</th>
                      <th className="py-2.5 px-3 text-center">Rule</th>
                      <th className="py-2.5 px-3 text-center">Z-Score</th>
                      <th className="py-2.5 px-3 text-center">IsoForest</th>
                      <th className="py-2.5 px-3 text-right">Max Z</th>
                      <th className="py-2.5 px-3 text-right">IF Score</th>
                      <th className="py-2.5 px-4">Verdict</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 text-xs font-mono">
                    {flaggedWindows.map((w, idx) => (
                      <tr key={idx} className="hover:bg-zinc-50/70">
                        <td className="py-2 px-4 text-zinc-700 whitespace-nowrap">{w.window}</td>
                        <td className="py-2 px-3 text-right tabular-nums text-zinc-600">{w.total_logs}</td>
                        <td className="py-2 px-3 text-right tabular-nums text-red-600">
                          {w.errors + w.criticals}
                        </td>
                        <td className="py-2 px-3 text-center">
                          <span className={w.rule_anomaly ? 'text-red-600 font-semibold' : 'text-zinc-300'}>
                            {w.rule_anomaly ? 'FLAG' : '—'}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-center">
                          <span className={w.zscore_anomaly ? 'text-indigo-600 font-semibold' : 'text-zinc-300'}>
                            {w.zscore_anomaly ? 'FLAG' : '—'}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-center">
                          <span className={w.iforest_anomaly ? 'text-rose-600 font-semibold' : 'text-zinc-300'}>
                            {w.iforest_anomaly ? 'FLAG' : '—'}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-right tabular-nums text-zinc-700">
                          {Number(w.max_zscore || 0).toFixed(2)}
                        </td>
                        <td className="py-2 px-3 text-right tabular-nums text-zinc-700">
                          {Number(w.iforest_score || 0).toFixed(3)}
                        </td>
                        <td className="py-2 px-4 font-sans">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-medium uppercase border ${
                              SEVERITY_BADGES[(w.severity || 'low').toLowerCase()] || SEVERITY_BADGES.low
                            }`}
                          >
                            {w.severity} ({w.detector_votes}/3)
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Detected Incidents */}
          <div className="bg-white border border-zinc-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-medium text-zinc-900">Detected incidents</h2>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Click an incident to inspect ML triggers, root-cause diagnosis, and raw logs.
                </p>
              </div>

              <div className="flex items-center gap-1 bg-zinc-100 p-0.5 rounded-lg self-start sm:self-auto">
                {['all', 'critical', 'high', 'medium'].map((sev) => (
                  <button
                    key={sev}
                    onClick={() => setSeverityFilter(sev)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium capitalize transition-colors cursor-pointer ${
                      severityFilter === sev
                        ? 'bg-white text-zinc-900 shadow-2xs'
                        : 'text-zinc-500 hover:text-zinc-800'
                    }`}
                  >
                    {sev}
                  </button>
                ))}
              </div>
            </div>

            {filteredIncidents.length === 0 ? (
              <div className="p-10 text-center text-xs text-zinc-500 flex flex-col items-center gap-2">
                <AlertCircle className="w-5 h-5 text-zinc-400" />
                <span>No incidents match the selected filter.</span>
              </div>
            ) : (
              <div className="divide-y divide-zinc-100">
                {filteredIncidents.map((inc, idx) => {
                  const badgeStyle = SEVERITY_BADGES[inc.severity] || SEVERITY_BADGES.low;
                  return (
                    <div
                      key={inc.incident_id || idx}
                      onClick={() => onSelectIncident(inc)}
                      className="px-5 py-4 hover:bg-zinc-50 transition-colors cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-medium uppercase border ${badgeStyle}`}
                          >
                            {inc.severity}
                          </span>
                          <span className="font-mono text-xs text-zinc-400">{inc.incident_id}</span>
                          <span className="text-sm font-medium text-zinc-900 truncate">
                            {inc.title}
                          </span>
                        </div>
                        <p className="text-xs text-zinc-500 line-clamp-1">
                          {inc.probable_root_cause}
                        </p>
                      </div>

                      <div className="flex items-center gap-5 text-xs text-zinc-500 shrink-0">
                        <span className="flex items-center gap-1.5 font-mono">
                          <Clock className="w-3.5 h-3.5 text-zinc-400" />
                          {inc.time_window}
                        </span>
                        <span className="tabular-nums">
                          {inc.metrics?.error_count || 0} err / {inc.metrics?.critical_count || 0} crit
                        </span>
                        <ChevronRight className="w-4 h-4 text-zinc-400" />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: INTERACTIVE LOG EXPLORER */}
      {activeTab === 'explorer' && (
        <div className="bg-white border border-zinc-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-zinc-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            {/* Search Box */}
            <div className="relative flex-1 max-w-md">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                placeholder="Search logs by message, service, or event ID..."
                className="w-full pl-8 pr-3 py-1.5 text-xs bg-zinc-50 border border-zinc-200 rounded-md text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-400"
              />
            </div>

            {/* Filters */}
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-1 bg-zinc-100 p-0.5 rounded-lg">
                {['ALL', 'CRITICAL', 'ERROR', 'WARNING', 'INFO'].map((lvl) => (
                  <button
                    key={lvl}
                    onClick={() => setLogLevel(lvl)}
                    className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                      logLevel === lvl
                        ? 'bg-white text-zinc-900 shadow-2xs'
                        : 'text-zinc-500 hover:text-zinc-800'
                    }`}
                  >
                    {lvl}
                  </button>
                ))}
              </div>

              <select
                value={logComponent}
                onChange={(e) => setLogComponent(e.target.value)}
                className="text-xs bg-zinc-50 border border-zinc-200 rounded-md px-2.5 py-1.5 text-zinc-700 focus:outline-none focus:border-zinc-400"
              >
                {availableComponents.map((comp) => (
                  <option key={comp} value={comp}>
                    {comp === 'ALL' ? 'All services' : comp}
                  </option>
                ))}
              </select>

              <label className="inline-flex items-center gap-1.5 text-xs text-zinc-600 cursor-pointer select-none px-2">
                <input
                  type="checkbox"
                  checked={rareOnly}
                  onChange={(e) => setRareOnly(e.target.checked)}
                  className="rounded border-zinc-300 text-zinc-900 focus:ring-0"
                />
                <span>Rare only</span>
              </label>
            </div>
          </div>

          <div className="px-4 py-2 bg-zinc-50/70 border-b border-zinc-200 text-[11px] text-zinc-500 flex items-center justify-between">
            <span className="tabular-nums">
              Showing {filteredLogs.length} of {logs.length} indexed logs
              {summary.total_logs > logs.length && ` (prioritized from ${summary.total_logs.toLocaleString()} total)`}
            </span>
          </div>

          {filteredLogs.length === 0 ? (
            <div className="p-12 text-center text-xs text-zinc-500">
              No log entries match your current filters.
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[540px]">
              <table className="w-full text-left border-collapse">
                <thead className="sticky top-0 bg-zinc-50 border-b border-zinc-200 text-[11px] font-medium text-zinc-500 uppercase tracking-wider">
                  <tr>
                    <th className="py-2.5 px-4 w-40">Timestamp</th>
                    <th className="py-2.5 px-3 w-24">Level</th>
                    <th className="py-2.5 px-3 w-32">Service</th>
                    <th className="py-2.5 px-3 w-24">Event</th>
                    <th className="py-2.5 px-4">Message</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 text-xs font-mono">
                  {filteredLogs.map((log, i) => (
                    <tr key={i} className="hover:bg-zinc-50/80">
                      <td className="py-2 px-4 text-zinc-500 whitespace-nowrap">{log.timestamp}</td>
                      <td className="py-2 px-3 font-sans">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-medium border ${
                            LOG_LEVEL_STYLES[log.level] || LOG_LEVEL_STYLES.INFO
                          }`}
                        >
                          {log.level}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-zinc-700 whitespace-nowrap">{log.component}</td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        <span className="text-zinc-500">{log.event_id}</span>
                        {log.is_rare && (
                          <span className="ml-1.5 px-1 py-0.2 rounded bg-amber-50 text-amber-700 border border-amber-200 font-sans text-[9px] font-semibold uppercase">
                            RARE
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-4 text-zinc-800 break-all">{log.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: DRAIN3 TEMPLATES */}
      {activeTab === 'templates' && (
        <div className="bg-white border border-zinc-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-zinc-200">
            <h2 className="text-sm font-medium text-zinc-900">Top mined log templates (Drain3)</h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              Recurring structural patterns extracted from raw log messages.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50/60 text-[11px] font-medium text-zinc-500 uppercase tracking-wider">
                  <th className="py-2.5 px-5 w-24">Event ID</th>
                  <th className="py-2.5 px-5">Template</th>
                  <th className="py-2.5 px-5 text-right w-28">Count</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 text-xs">
                {topTemplates.map((tpl) => (
                  <tr key={tpl.event_id} className="hover:bg-zinc-50/70">
                    <td className="py-2.5 px-5 font-mono text-zinc-500">{tpl.event_id}</td>
                    <td className="py-2.5 px-5 font-mono text-zinc-800 break-all">{tpl.template}</td>
                    <td className="py-2.5 px-5 text-right font-mono tabular-nums text-zinc-700">
                      {tpl.count}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
