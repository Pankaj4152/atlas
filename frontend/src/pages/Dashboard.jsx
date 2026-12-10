import React, { useState } from 'react';
import { Download, Plus, ChevronRight, Clock, AlertCircle } from 'lucide-react';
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
} from 'recharts';

const SEVERITY_BADGES = {
  critical: 'bg-red-50 text-red-700 border-red-200',
  high: 'bg-orange-50 text-orange-700 border-orange-200',
  medium: 'bg-amber-50 text-amber-700 border-amber-200',
  low: 'bg-zinc-100 text-zinc-700 border-zinc-200',
};

export default function DashboardPage({ reportId, reportData, onSelectIncident, onNewAnalysis }) {
  const [severityFilter, setSeverityFilter] = useState('all');

  if (!reportData) return null;

  const summary = reportData.summary || {};
  const fileInfo = reportData.file_info || {};
  const incidents = reportData.incidents || [];
  const topTemplates = reportData.top_templates || [];

  const timeline = (reportData.timeline || []).map((t, i) => ({
    ...t,
    label: t.window ? t.window.split(' ')[1]?.slice(0, 5) || `W${i + 1}` : `W${i + 1}`,
  }));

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

      {/* Charts */}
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
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#ffffff',
                    borderColor: '#e4e4e7',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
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
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#ffffff',
                    borderColor: '#e4e4e7',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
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

      {/* Top Drain3 Templates */}
      {topTemplates.length > 0 && (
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
