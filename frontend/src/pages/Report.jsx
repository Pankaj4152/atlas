import React, { useState } from 'react';
import { ArrowLeft, Clock, Download, CheckCircle2, Send, Loader2 } from 'lucide-react';

const SEVERITY_BADGES = {
  critical: 'bg-red-50 text-red-700 border-red-200',
  high: 'bg-orange-50 text-orange-700 border-orange-200',
  medium: 'bg-amber-50 text-amber-700 border-amber-200',
  low: 'bg-zinc-100 text-zinc-700 border-zinc-200',
};

const QUICK_PROMPTS = [
  'How do I fix this?',
  'Why did this happen?',
  'What triggered the ML alert?',
];

export default function ReportPage({ incident, reportId, onBack }) {
  const [question, setQuestion] = useState('');
  const [messages, setMessages] = useState([]);
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState(null);

  if (!incident) return null;

  const badgeStyle = SEVERITY_BADGES[incident.severity] || SEVERITY_BADGES.low;

  const submitQuestion = async (qText) => {
    const trimmed = qText.trim();
    if (!trimmed || asking || !reportId) return;

    setAsking(true);
    setAskError(null);
    setQuestion('');
    setMessages((prev) => [...prev, { role: 'user', text: trimmed }]);

    try {
      const res = await fetch(
        `/api/reports/${reportId}/incidents/${incident.incident_id}/ask`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ question: trimmed }),
        }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || 'Failed to get AI response.');
      }
      const data = await res.json();
      setMessages((prev) => [...prev, { role: 'assistant', text: data.answer }]);
    } catch (err) {
      setAskError(err.message || 'Unable to reach AI assistant.');
    } finally {
      setAsking(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Top Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-900 transition-colors self-start cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to dashboard</span>
        </button>

        {reportId && (
          <a
            href={`/api/reports/${reportId}/pdf`}
            download
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-medium text-zinc-700 bg-white hover:bg-zinc-100 border border-zinc-200 transition-colors self-start sm:self-auto"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export PDF</span>
          </a>
        )}
      </div>

      {/* Incident Header Card */}
      <div className="bg-white border border-zinc-200 rounded-xl p-6">
        <div className="flex items-center gap-2.5 flex-wrap mb-2">
          <span
            className={`px-2 py-0.5 rounded text-[11px] font-medium uppercase border ${badgeStyle}`}
          >
            {incident.severity}
          </span>
          <span className="font-mono text-xs text-zinc-500">{incident.incident_id}</span>
          <span className="text-zinc-300">•</span>
          <span className="text-xs text-zinc-500 capitalize">
            Confidence: <strong className="font-medium text-zinc-800">{incident.confidence}</strong>
          </span>
          {incident.diagnosis_source && (
            <>
              <span className="text-zinc-300">•</span>
              <span
                title={incident.fallback_reason || undefined}
                className="px-2 py-0.5 rounded text-[11px] font-mono bg-zinc-100 text-zinc-700 border border-zinc-200"
              >
                Source: {incident.diagnosis_source}
              </span>
            </>
          )}
        </div>

        <h1 className="text-xl sm:text-2xl font-semibold text-zinc-900 tracking-tight">
          {incident.title}
        </h1>

        <div className="flex items-center gap-1.5 text-xs text-zinc-500 font-mono mt-2 flex-wrap">
          <Clock className="w-3.5 h-3.5 text-zinc-400" />
          <span>{incident.time_window}</span>
          {incident.window_count > 1 && (
            <span className="text-zinc-400">({incident.window_count} correlated windows)</span>
          )}
          {incident.affected_services && incident.affected_services.length > 0 && (
            <>
              <span className="text-zinc-300">•</span>
              <span>Services: {incident.affected_services.join(', ')}</span>
            </>
          )}
        </div>

        {/* Metrics Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-6 pt-5 border-t border-zinc-100">
          <div>
            <div className="text-xs text-zinc-500">Window logs</div>
            <div className="text-lg font-semibold text-zinc-900 tabular-nums mt-0.5">
              {incident.metrics?.total_logs || 0}
            </div>
          </div>
          <div>
            <div className="text-xs text-zinc-500">Errors</div>
            <div className="text-lg font-semibold text-red-600 tabular-nums mt-0.5">
              {incident.metrics?.error_count || 0}
            </div>
          </div>
          <div>
            <div className="text-xs text-zinc-500">Critical</div>
            <div className="text-lg font-semibold text-red-700 tabular-nums mt-0.5">
              {incident.metrics?.critical_count || 0}
            </div>
          </div>
          <div>
            <div className="text-xs text-zinc-500">Warnings</div>
            <div className="text-lg font-semibold text-amber-600 tabular-nums mt-0.5">
              {incident.metrics?.warning_count || 0}
            </div>
          </div>
        </div>
      </div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 cols: Root Cause, Actions & Ask AI */}
        <div className="lg:col-span-2 space-y-6">
          <div className="bg-white border border-zinc-200 rounded-xl p-6 space-y-4">
            <h2 className="text-sm font-medium text-zinc-900">Root-cause analysis</h2>
            <div>
              <div className="text-xs font-medium text-zinc-500 mb-1">Probable root cause</div>
              <p className="text-sm text-zinc-900 leading-relaxed">
                {incident.probable_root_cause}
              </p>
            </div>
            <div className="pt-3 border-t border-zinc-100">
              <div className="text-xs font-medium text-zinc-500 mb-1">Explanation</div>
              <p className="text-xs text-zinc-600 leading-relaxed">{incident.explanation}</p>
            </div>
            {incident.observed_symptoms && incident.observed_symptoms.length > 0 && (
              <div className="pt-3 border-t border-zinc-100">
                <div className="text-xs font-medium text-zinc-500 mb-1.5">Observed symptoms</div>
                <ul className="list-disc list-inside space-y-1 text-xs text-zinc-700">
                  {incident.observed_symptoms.map((sym, i) => (
                    <li key={i}>{sym}</li>
                  ))}
                </ul>
              </div>
            )}
            {incident.supporting_evidence_ids && incident.supporting_evidence_ids.length > 0 && (
              <div className="pt-3 border-t border-zinc-100 flex items-center gap-1.5 flex-wrap">
                <span className="text-xs font-medium text-zinc-500 mr-1">Evidence IDs:</span>
                {incident.supporting_evidence_ids.map((eid) => (
                  <span
                    key={eid}
                    className="px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-700 font-mono text-[11px]"
                  >
                    {eid}
                  </span>
                ))}
              </div>
            )}
            {incident.missing_information && incident.missing_information.length > 0 && (
              <div className="pt-3 border-t border-zinc-100 text-xs text-amber-700">
                <span className="font-medium">Missing telemetry:</span>{' '}
                {incident.missing_information.join('; ')}
              </div>
            )}
          </div>

          {incident.recommended_actions && incident.recommended_actions.length > 0 && (
            <div className="bg-white border border-zinc-200 rounded-xl p-6">
              <h2 className="text-sm font-medium text-zinc-900 mb-4">Recommended actions</h2>
              <ul className="space-y-2.5">
                {incident.recommended_actions.map((act, i) => (
                  <li
                    key={i}
                    className="flex items-start gap-2.5 text-xs text-zinc-700 leading-relaxed"
                  >
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <span>{act}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Interactive Ask AI Follow-up */}
          {reportId && (
            <div className="bg-white border border-zinc-200 rounded-xl p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <h2 className="text-sm font-medium text-zinc-900">Ask AI about this incident</h2>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_PROMPTS.map((qp) => (
                    <button
                      key={qp}
                      type="button"
                      onClick={() => submitQuestion(qp)}
                      disabled={asking}
                      className="px-2.5 py-1 rounded-md text-[11px] text-zinc-600 bg-zinc-100 hover:bg-zinc-200 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {qp}
                    </button>
                  ))}
                </div>
              </div>

              {messages.length > 0 && (
                <div className="space-y-3 max-h-72 overflow-y-auto pt-1">
                  {messages.map((m, idx) => (
                    <div
                      key={idx}
                      className={`p-3 rounded-lg text-xs leading-relaxed whitespace-pre-line ${
                        m.role === 'user'
                          ? 'bg-zinc-900 text-white ml-8'
                          : 'bg-zinc-50 border border-zinc-200 text-zinc-800 mr-8'
                      }`}
                    >
                      {m.text}
                    </div>
                  ))}
                </div>
              )}

              {askError && (
                <div className="text-xs text-red-600">{askError}</div>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  submitQuestion(question);
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Ask a follow-up question (e.g. How do I prevent this?)"
                  disabled={asking}
                  className="flex-1 px-3 py-2 text-xs bg-zinc-50 border border-zinc-200 rounded-md text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-400"
                />
                <button
                  type="submit"
                  disabled={!question.trim() || asking}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-medium bg-zinc-900 hover:bg-zinc-800 text-white transition-colors cursor-pointer disabled:bg-zinc-200 disabled:text-zinc-400"
                >
                  {asking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  <span>Ask</span>
                </button>
              </form>
            </div>
          )}
        </div>

        {/* Right col: Detection Triggers & Raw Logs */}
        <div className="space-y-6">
          <div className="bg-white border border-zinc-200 rounded-xl p-5">
            <h2 className="text-sm font-medium text-zinc-900 mb-2">Detection triggers</h2>
            <p className="font-mono text-xs text-zinc-600 leading-relaxed break-words">
              {incident.detector_triggers || 'Ensemble consensus trigger'}
            </p>
          </div>

          {incident.sample_logs && incident.sample_logs.length > 0 && (
            <div className="bg-white border border-zinc-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-zinc-200">
                <h2 className="text-sm font-medium text-zinc-900">Sample log lines</h2>
              </div>
              <div className="bg-zinc-950 text-zinc-200 p-4 font-mono text-[11px] max-h-80 overflow-y-auto space-y-1.5">
                {incident.sample_logs.map((log, i) => (
                  <div key={i} className="leading-relaxed break-all text-zinc-300">
                    <span className="text-zinc-600 select-none mr-2">{i + 1}</span>
                    {log}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
