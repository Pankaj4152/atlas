import React, { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts';

export default function BenchmarksPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetch('/api/benchmarks')
      .then((res) => (res.ok ? res.json() : { dataset: '', metrics: [] }))
      .then((json) => {
        if (active) setData(json);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const metrics = data?.metrics || [];

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-zinc-900 tracking-tight">Model Evaluation Benchmarks</h1>
        <p className="text-xs text-zinc-500 mt-1">
          Quantitative comparison of Rule-Based, Z-Score, Isolation Forest (with Drain3 ablation), and Ensemble detectors
          {data?.dataset ? ` on ${data.dataset}` : ''}.
        </p>
      </div>

      {loading ? (
        <div className="py-16 flex items-center justify-center text-xs text-zinc-500 gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading benchmark metrics...
        </div>
      ) : metrics.length === 0 ? (
        <div className="bg-white border border-zinc-200 rounded-xl p-10 text-center text-xs text-zinc-500">
          No benchmark metrics found. Run <code className="font-mono">python -m notebooks.evaluate_models</code> to generate them.
        </div>
      ) : (
        <>
          <div className="bg-white border border-zinc-200 rounded-xl p-5">
            <h2 className="text-sm font-medium text-zinc-900 mb-4">Precision, Recall, and F1-Score by Detector</h2>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={metrics} margin={{ top: 5, right: 10, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f4f4f5" vertical={false} />
                  <XAxis dataKey="Model" stroke="#71717a" fontSize={10} tickLine={false} axisLine={false} />
                  <YAxis domain={[0, 1]} stroke="#a1a1aa" fontSize={11} tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={{ backgroundColor: '#fff', borderColor: '#e4e4e7', borderRadius: '8px', fontSize: '12px' }} />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="Precision" fill="#3b82f6" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="Recall" fill="#10b981" radius={[3, 3, 0, 0]} />
                  <Bar dataKey="F1-Score" fill="#18181b" radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-white border border-zinc-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-200">
              <h2 className="text-sm font-medium text-zinc-900">Confusion Matrix & Latency Breakdown</h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-zinc-200 bg-zinc-50/70 text-[11px] font-medium text-zinc-500 uppercase tracking-wider">
                    <th className="py-2.5 px-4">Model</th>
                    <th className="py-2.5 px-3 text-right">Precision</th>
                    <th className="py-2.5 px-3 text-right">Recall</th>
                    <th className="py-2.5 px-3 text-right">F1-Score</th>
                    <th className="py-2.5 px-3 text-right">FPR</th>
                    <th className="py-2.5 px-3 text-right">TP</th>
                    <th className="py-2.5 px-3 text-right">FP</th>
                    <th className="py-2.5 px-3 text-right">FN</th>
                    <th className="py-2.5 px-3 text-right">TN</th>
                    <th className="py-2.5 px-4 text-right">Latency (ms)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 text-xs font-mono tabular-nums">
                  {metrics.map((row, i) => (
                    <tr key={i} className="hover:bg-zinc-50/80">
                      <td className="py-2.5 px-4 font-sans font-medium text-zinc-900">{row.Model}</td>
                      <td className="py-2.5 px-3 text-right">{row.Precision}</td>
                      <td className="py-2.5 px-3 text-right">{row.Recall}</td>
                      <td className="py-2.5 px-3 text-right font-semibold text-zinc-900">{row['F1-Score']}</td>
                      <td className="py-2.5 px-3 text-right">{row['False Positive Rate']}</td>
                      <td className="py-2.5 px-3 text-right text-emerald-700">{row.TP}</td>
                      <td className="py-2.5 px-3 text-right text-red-600">{row.FP}</td>
                      <td className="py-2.5 px-3 text-right text-amber-600">{row.FN}</td>
                      <td className="py-2.5 px-3 text-right text-zinc-500">{row.TN}</td>
                      <td className="py-2.5 px-4 text-right text-zinc-600">{row['Latency (ms)']}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
