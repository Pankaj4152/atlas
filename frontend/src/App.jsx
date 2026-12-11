import React, { useState } from 'react';
import UploadPage from './pages/Upload';
import DashboardPage from './pages/Dashboard';
import ReportPage from './pages/Report';
import ReplayPage from './pages/Replay';
import ComparePage from './pages/Compare';
import BenchmarksPage from './pages/Benchmarks';
import HistoryModal from './components/HistoryModal';
import { History, Terminal, Play, GitCompare, BarChart3 } from 'lucide-react';

export default function App() {
  const [currentView, setCurrentView] = useState('upload'); // 'upload' | 'dashboard' | 'report'
  const [reportId, setReportId] = useState(null);
  const [reportData, setReportData] = useState(null);
  const [selectedIncident, setSelectedIncident] = useState(null);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);

  const handleAnalysisComplete = (id, data) => {
    setReportId(id);
    setReportData(data);
    setSelectedIncident(null);
    setCurrentView('dashboard');
  };

  const handleSelectIncident = (incident) => {
    setSelectedIncident(incident);
    setCurrentView('report');
  };

  const handleSelectFromHistory = (id, data) => {
    setReportId(id);
    setReportData(data);
    setSelectedIncident(null);
    setCurrentView('dashboard');
  };

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900 flex flex-col">
      {/* Compact Top Navigation */}
      <header className="h-14 border-b border-zinc-200 bg-white sticky top-0 z-40">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-full flex items-center justify-between">
          <div className="flex items-center gap-6">
            <button
              onClick={() => setCurrentView('upload')}
              className="flex items-center gap-2.5 text-left cursor-pointer group"
            >
              <div className="w-7 h-7 rounded-md bg-zinc-900 text-white flex items-center justify-center group-hover:bg-zinc-700 transition-colors">
                <Terminal className="w-4 h-4" />
              </div>
              <span className="font-semibold text-sm tracking-tight text-zinc-900">
                Atlas
              </span>
              <span className="text-xs text-zinc-400 font-normal hidden sm:inline">
                / Log Anomaly Analyzer
              </span>
            </button>

            {reportData && (
              <nav className="hidden md:flex items-center gap-1 text-xs">
                <button
                  onClick={() => setCurrentView('upload')}
                  className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                    currentView === 'upload'
                      ? 'bg-zinc-100 text-zinc-900 font-medium'
                      : 'text-zinc-500 hover:text-zinc-900'
                  }`}
                >
                  Upload
                </button>
                <span className="text-zinc-300">/</span>
                <button
                  onClick={() => setCurrentView('dashboard')}
                  className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                    currentView === 'dashboard'
                      ? 'bg-zinc-100 text-zinc-900 font-medium'
                      : 'text-zinc-500 hover:text-zinc-900'
                  }`}
                >
                  Dashboard
                </button>
                {selectedIncident && (
                  <>
                    <span className="text-zinc-300">/</span>
                    <button
                      onClick={() => setCurrentView('report')}
                      className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                        currentView === 'report'
                          ? 'bg-zinc-100 text-zinc-900 font-medium'
                          : 'text-zinc-500 hover:text-zinc-900'
                      }`}
                    >
                      {selectedIncident.incident_id}
                    </button>
                  </>
                )}
              </nav>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setCurrentView('compare')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                currentView === 'compare'
                  ? 'bg-zinc-900 text-white border-zinc-900'
                  : 'text-zinc-700 bg-white hover:bg-zinc-100 border-zinc-200'
              }`}
            >
              <GitCompare className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Compare</span>
            </button>

            <button
              onClick={() => setCurrentView('benchmarks')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                currentView === 'benchmarks'
                  ? 'bg-zinc-900 text-white border-zinc-900'
                  : 'text-zinc-700 bg-white hover:bg-zinc-100 border-zinc-200'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Benchmarks</span>
            </button>

            <button
              onClick={() => setCurrentView('replay')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                currentView === 'replay'
                  ? 'bg-zinc-900 text-white border-zinc-900'
                  : 'text-zinc-700 bg-white hover:bg-zinc-100 border-zinc-200'
              }`}
            >
              <Play className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Replay</span>
            </button>

            <button
              onClick={() => setIsHistoryOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-zinc-700 bg-white hover:bg-zinc-100 border border-zinc-200 transition-colors cursor-pointer"
            >
              <History className="w-3.5 h-3.5 text-zinc-500" />
              <span className="hidden sm:inline">History</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1">
        {currentView === 'upload' && (
          <UploadPage onAnalysisComplete={handleAnalysisComplete} />
        )}

        {currentView === 'dashboard' && (
          <DashboardPage
            reportId={reportId}
            reportData={reportData}
            onSelectIncident={handleSelectIncident}
            onNewAnalysis={() => setCurrentView('upload')}
          />
        )}

        {currentView === 'report' && (
          <ReportPage
            incident={selectedIncident}
            reportId={reportId}
            onBack={() => setCurrentView('dashboard')}
          />
        )}

        {currentView === 'replay' && <ReplayPage />}

        {currentView === 'compare' && <ComparePage />}

        {currentView === 'benchmarks' && <BenchmarksPage />}
      </main>

      <HistoryModal
        isOpen={isHistoryOpen}
        onClose={() => setIsHistoryOpen(false)}
        onSelectReport={handleSelectFromHistory}
      />
    </div>
  );
}
