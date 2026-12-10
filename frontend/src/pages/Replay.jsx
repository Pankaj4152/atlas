import React, { useState, useEffect, useRef } from 'react';
import { Play, Pause, RotateCcw, StepForward, Upload, AlertTriangle, CheckCircle2, Loader2 } from 'lucide-react';

const LEVEL_STYLES = {
  CRITICAL: 'text-red-400 font-semibold',
  ERROR: 'text-orange-400',
  WARNING: 'text-amber-300',
  INFO: 'text-zinc-300',
  DEBUG: 'text-zinc-500',
};

const SPEEDS = [
  { label: '1×', ms: 800 },
  { label: '2×', ms: 400 },
  { label: '5×', ms: 160 },
  { label: '10×', ms: 70 },
];

export default function ReplayPage() {
  const [events, setEvents] = useState([]);
  const [filename, setFilename] = useState('');
  const [cursor, setCursor] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speedMs, setSpeedMs] = useState(160);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const feedRef = useRef(null);

  useEffect(() => {
    if (!isPlaying || cursor >= events.length) return;

    const timer = setInterval(() => {
      setCursor((prev) => {
        if (prev + 1 >= events.length) {
          setIsPlaying(false);
          return events.length;
        }
        return prev + 1;
      });
    }, speedMs);

    return () => clearInterval(timer);
  }, [isPlaying, cursor, events.length, speedMs]);

  useEffect(() => {
    if (feedRef.current) {
      feedRef.current.scrollTop = feedRef.current.scrollHeight;
    }
  }, [cursor]);

  const loadFileForReplay = async (fileObj) => {
    setLoading(true);
    setError(null);
    setIsPlaying(false);
    setCursor(0);

    try {
      const formData = new FormData();
      formData.append('file', fileObj);

      const uploadRes = await fetch('/api/upload', { method: 'POST', body: formData });
      if (!uploadRes.ok) throw new Error('Failed to upload file for replay.');
      const uploadData = await uploadRes.json();

      const replayRes = await fetch(`/api/replay/${uploadData.file.file_id}`);
      if (!replayRes.ok) throw new Error('Failed to parse replay events.');
      const replayData = await replayRes.json();

      setFilename(replayData.filename);
      setEvents(replayData.events || []);
      setCursor(0);
      setIsPlaying(true);
    } catch (err) {
      setError(err.message || 'Replay initialization failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleLoadSample = () => {
    const sampleText = `2026-11-18 10:00:01 INFO [system] Server process started with PID 4120
2026-11-18 10:00:02 INFO [db] Database connection pool initialized with 20 connections
2026-11-18 10:00:05 INFO [auth] User 1029 authenticated successfully from 192.168.1.10
2026-11-18 10:00:10 INFO [api] GET /api/v1/health 200 OK (latency 5ms)
2026-11-18 10:00:25 INFO [api] POST /api/v1/orders 201 Created (latency 42ms)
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

    const blob = new Blob([sampleText], { type: 'text/plain' });
    const fileObj = new File([blob], 'sample_server.log', { type: 'text/plain' });
    loadFileForReplay(fileObj);
  };

  const visibleEvents = events.slice(0, cursor);
  const errorCount = visibleEvents.filter((e) => e.level === 'ERROR').length;
  const criticalCount = visibleEvents.filter((e) => e.level === 'CRITICAL').length;
  const rareCount = visibleEvents.filter((e) => e.is_rare).length;

  // Sliding window anomaly check on last 10 events
  const recentWindow = visibleEvents.slice(-10);
  const recentErrors = recentWindow.filter((e) => e.level === 'ERROR' || e.level === 'CRITICAL').length;
  const recentCriticals = recentWindow.filter((e) => e.level === 'CRITICAL').length;
  const isAnomalyActive = recentCriticals > 0 || recentErrors >= 4;

  const progressPct = events.length > 0 ? Math.round((cursor / events.length) * 100) : 0;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-zinc-900 tracking-tight">Log Replay</h1>
          <p className="text-xs text-zinc-500 mt-1">
            Stream an existing log file chronologically to simulate live monitoring and real-time anomaly detection.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={handleLoadSample}
            disabled={loading}
            className="px-3.5 py-2 rounded-md text-xs font-medium text-zinc-700 bg-white hover:bg-zinc-100 border border-zinc-200 transition-colors cursor-pointer disabled:opacity-50"
          >
            Load sample stream
          </button>

          <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-medium bg-zinc-900 hover:bg-zinc-800 text-white transition-colors cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            <span>Upload log</span>
            <input
              type="file"
              className="hidden"
              accept=".log,.txt,.csv"
              onChange={(e) => {
                if (e.target.files?.[0]) loadFileForReplay(e.target.files[0]);
              }}
            />
          </label>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs">
          {error}
        </div>
      )}

      {/* Playback Controls & Live Status */}
      <div className="bg-white border border-zinc-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setIsPlaying((p) => !p)}
              disabled={events.length === 0 || loading}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-medium bg-zinc-900 hover:bg-zinc-800 text-white transition-colors cursor-pointer disabled:bg-zinc-200 disabled:text-zinc-400"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{isPlaying ? 'Pause' : 'Play'}</span>
            </button>

            <button
              onClick={() => {
                setIsPlaying(false);
                setCursor((c) => Math.min(c + 1, events.length));
              }}
              disabled={events.length === 0 || cursor >= events.length}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-medium text-zinc-700 bg-zinc-100 hover:bg-zinc-200 transition-colors cursor-pointer disabled:opacity-40"
            >
              <StepForward className="w-3.5 h-3.5" />
              <span>Advance</span>
            </button>

            <button
              onClick={() => {
                setIsPlaying(false);
                setCursor(0);
              }}
              disabled={events.length === 0}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-medium text-zinc-700 bg-zinc-100 hover:bg-zinc-200 transition-colors cursor-pointer disabled:opacity-40"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>

            <div className="flex items-center gap-1 bg-zinc-100 p-0.5 rounded-md ml-2">
              {SPEEDS.map((s) => (
                <button
                  key={s.label}
                  onClick={() => setSpeedMs(s.ms)}
                  className={`px-2 py-1 rounded text-[11px] font-mono transition-colors cursor-pointer ${
                    speedMs === s.ms ? 'bg-white text-zinc-900 shadow-2xs' : 'text-zinc-500 hover:text-zinc-800'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs text-zinc-500 font-mono tabular-nums">
            {filename && <span className="text-zinc-800 font-medium">{filename}</span>}
            <span>
              {cursor} / {events.length} events ({progressPct}%)
            </span>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="w-full h-1.5 bg-zinc-100 rounded-full overflow-hidden">
          <div
            className="h-full bg-zinc-900 transition-all duration-150"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Live Metrics & Anomaly Status */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2">
          <div className="flex items-center gap-6 text-xs">
            <div>
              <span className="text-zinc-500">Errors: </span>
              <span className="font-mono font-semibold text-orange-600 tabular-nums">{errorCount}</span>
            </div>
            <div>
              <span className="text-zinc-500">Critical: </span>
              <span className="font-mono font-semibold text-red-600 tabular-nums">{criticalCount}</span>
            </div>
            <div>
              <span className="text-zinc-500">Rare templates: </span>
              <span className="font-mono font-semibold text-amber-600 tabular-nums">{rareCount}</span>
            </div>
          </div>

          {events.length > 0 && (
            <div
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium border ${
                isAnomalyActive
                  ? 'bg-red-50 text-red-700 border-red-200'
                  : 'bg-emerald-50 text-emerald-700 border-emerald-200'
              }`}
            >
              {isAnomalyActive ? (
                <>
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Anomaly detected in sliding window ({recentErrors} errors/crit)</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>No significant anomalies detected</span>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Live Terminal Stream */}
      <div className="bg-zinc-950 border border-zinc-800 rounded-xl overflow-hidden">
        <div className="px-4 py-2.5 border-b border-zinc-800 flex items-center justify-between text-xs text-zinc-400">
          <span className="font-mono">Live event stream</span>
          {loading && (
            <span className="inline-flex items-center gap-1.5">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading...
            </span>
          )}
        </div>

        <div
          ref={feedRef}
          className="p-4 font-mono text-xs h-[420px] overflow-y-auto space-y-1.5"
        >
          {visibleEvents.length === 0 ? (
            <div className="h-full flex items-center justify-center text-zinc-500">
              Click &ldquo;Load sample stream&rdquo; or upload a log file to start replaying.
            </div>
          ) : (
            visibleEvents.map((ev, idx) => (
              <div key={idx} className="flex items-start gap-2.5 leading-relaxed">
                <span className="text-zinc-500 shrink-0">{ev.timestamp}</span>
                <span className={`w-16 shrink-0 ${LEVEL_STYLES[ev.level] || 'text-zinc-300'}`}>
                  [{ev.level}]
                </span>
                <span className="text-zinc-400 shrink-0">[{ev.component}]</span>
                <span className="text-zinc-200 break-all">{ev.message}</span>
                {ev.is_rare && (
                  <span className="ml-auto shrink-0 px-1.5 py-0.2 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20 text-[10px]">
                    RARE
                  </span>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
