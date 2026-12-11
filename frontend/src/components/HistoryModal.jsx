import React, { useState, useEffect } from 'react';
import { X, Clock, FileText, ChevronRight, Loader2, Trash2 } from 'lucide-react';

export default function HistoryModal({ isOpen, onClose, onSelectReport }) {
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;

    const loadReports = async () => {
      setLoading(true);
      try {
        const res = await fetch('/api/reports');
        if (res.ok && active) {
          const data = await res.json();
          setReports(data.reports || []);
        }
      } catch (err) {
        console.error('Failed to load past reports', err);
      } finally {
        if (active) setLoading(false);
      }
    };

    loadReports();
    return () => {
      active = false;
    };
  }, [isOpen]);

  const handleSelect = async (reportId) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/reports/${reportId}`);
      if (res.ok) {
        const data = await res.json();
        onSelectReport(data.id, data.report_data);
        onClose();
      }
    } catch (err) {
      console.error('Failed to fetch full report', err);
    } finally {
      setLoading(false);
    }
  };

  const handleDelete = async (e, reportId) => {
    e.stopPropagation();
    try {
      const res = await fetch(`/api/reports/${reportId}`, { method: 'DELETE' });
      if (res.ok) {
        setReports((prev) => prev.filter((r) => r.id !== reportId));
      }
    } catch (err) {
      console.error('Failed to delete report', err);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-zinc-950/40 backdrop-blur-xs">
      <div className="w-full max-w-lg bg-white border border-zinc-200 rounded-xl shadow-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-zinc-200 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-zinc-900">Analysis history</h3>
          <button
            onClick={onClose}
            className="p-1 rounded-md text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {loading ? (
          <div className="py-12 flex flex-col items-center justify-center text-zinc-500 text-xs gap-2">
            <Loader2 className="w-5 h-5 animate-spin text-zinc-400" />
            <span>Loading reports...</span>
          </div>
        ) : reports.length === 0 ? (
          <div className="py-12 text-center text-zinc-500 text-xs">
            No previous analyses found. Upload a log file to get started.
          </div>
        ) : (
          <div className="divide-y divide-zinc-100 max-h-96 overflow-y-auto">
            {reports.map((r) => (
              <div
                key={r.id}
                onClick={() => handleSelect(r.id)}
                className="px-5 py-3.5 hover:bg-zinc-50 transition-colors cursor-pointer flex items-center justify-between gap-4"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <FileText className="w-4 h-4 text-zinc-400 mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-zinc-900 flex items-center gap-2">
                      <span className="truncate font-mono">{r.filename}</span>
                      {r.critical_incidents > 0 && (
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-red-50 text-red-700 border border-red-200">
                          {r.critical_incidents} critical
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2.5 text-[11px] text-zinc-500 mt-1 tabular-nums">
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3 text-zinc-400" />
                        {r.created_at ? r.created_at.slice(0, 16).replace('T', ' ') : ''}
                      </span>
                      <span>•</span>
                      <span>{r.total_logs} logs</span>
                      <span>•</span>
                      <span>{r.total_incidents} incidents</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={(e) => handleDelete(e, r.id)}
                    aria-label="Delete report"
                    className="p-1.5 rounded-md text-zinc-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                  <ChevronRight className="w-4 h-4 text-zinc-400" />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
