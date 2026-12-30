import { Menu, Plus } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  fetchAuthStatus,
  fetchJobs,
  fetchStats,
  logoutSession,
  mintSseTicket,
} from './api';
import { ArchiveView } from './components/ArchiveView';
import { AuthScreen } from './components/AuthScreen';
import { DailyFactoryView } from './components/DailyFactoryView';
import { JobDetailModal } from './components/JobDetailModal';
import { LivePipelineView } from './components/LivePipelineView';
import { NewVideoView } from './components/NewVideoView';
import { OverviewView } from './components/OverviewView';
import { SettingsView } from './components/SettingsView';
import { Sidebar, type NavTab } from './components/Sidebar';
import type { AuthStatus, StorageStats, VideoJobPublic } from './types';

const TAB_TITLES: Record<NavTab, string> = {
  overview: 'Genel Bakış',
  daily: 'Günlük Fabrika',
  new: 'Yeni Video',
  live: 'Canlı Üretim',
  archive: 'Video Arşivi',
  settings: 'Ayarlar',
};

export default function App() {
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [jobs, setJobs] = useState<VideoJobPublic[]>([]);
  const [stats, setStats] = useState<StorageStats | null>(null);
  const [selectedLiveJobId, setSelectedLiveJobId] = useState<string | null>(null);
  const [modalJobId, setModalJobId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const eventSourceRef = useRef<EventSource | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);

  const upsertLocalJob = useCallback((incoming: VideoJobPublic) => {
    setJobs((prev) => {
      const idx = prev.findIndex((j) => j.id === incoming.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = incoming;
        return next;
      }
      return [incoming, ...prev];
    });
  }, []);

  const refreshWorkspace = useCallback(async () => {
    try {
      const [jobList, storageStats] = await Promise.all([fetchJobs(), fetchStats()]);
      setJobs(jobList);
      setStats(storageStats);
      setLoadError(null);
    } catch (err) {
      const status = (err as { status?: number })?.status;
      if (status === 401) {
        setAuthStatus((prev) => (prev ? { ...prev, authenticated: false } : prev));
        return;
      }
      setLoadError(err instanceof Error ? err.message : 'Veriler alınamadı.');
    }
  }, []);

  // Bootstrap auth status on initial load
  useEffect(() => {
    fetchAuthStatus()
      .then((status) => setAuthStatus(status))
      .catch(() =>
        setAuthStatus({ configured: false, envManaged: false, authenticated: false }),
      );
  }, []);

  // Subscribe to live SSE pipeline stream once authenticated
  useEffect(() => {
    if (!authStatus?.authenticated) return;

    let cancelled = false;
    void refreshWorkspace();

    const connectSse = async () => {
      if (cancelled) return;
      try {
        const ticket = await mintSseTicket();
        if (cancelled) return;

        const es = new EventSource(`/api/events?ticket=${encodeURIComponent(ticket)}`);
        eventSourceRef.current = es;

        es.addEventListener('job:update', (ev) => {
          try {
            const payload = JSON.parse((ev as MessageEvent).data) as VideoJobPublic;
            upsertLocalJob(payload);
            if (payload.stage === 'completed' || payload.stage === 'failed') {
              void fetchStats().then(setStats).catch(() => undefined);
            }
          } catch {
            // Ignore malformed SSE packet
          }
        });

        es.addEventListener('job:deleted', (ev) => {
          try {
            const { id } = JSON.parse((ev as MessageEvent).data) as { id: string };
            setJobs((prev) => prev.filter((j) => j.id !== id));
            void fetchStats().then(setStats).catch(() => undefined);
          } catch {
            // Ignore
          }
        });

        es.onerror = () => {
          es.close();
          eventSourceRef.current = null;
          if (!cancelled) {
            reconnectTimerRef.current = window.setTimeout(() => {
              void refreshWorkspace();
              void connectSse();
            }, 3000);
          }
        };
      } catch {
        if (!cancelled) {
          reconnectTimerRef.current = window.setTimeout(() => void connectSse(), 4000);
        }
      }
    };

    void connectSse();

    return () => {
      cancelled = true;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
        eventSourceRef.current = null;
      }
    };
  }, [authStatus?.authenticated, refreshWorkspace, upsertLocalJob]);

  const activeJobCount = useMemo(
    () => jobs.filter((j) => j.stage !== 'completed' && j.stage !== 'failed').length,
    [jobs],
  );

  const modalJob = useMemo(
    () => (modalJobId ? jobs.find((j) => j.id === modalJobId) ?? null : null),
    [jobs, modalJobId],
  );

  async function handleLogout() {
    await logoutSession();
    setJobs([]);
    setStats(null);
    setModalJobId(null);
    setAuthStatus((prev) => (prev ? { ...prev, authenticated: false } : prev));
  }

  function handleJobCreated(job: VideoJobPublic, allCreated?: VideoJobPublic[]) {
    const list = allCreated && allCreated.length > 0 ? allCreated : [job];
    for (let i = list.length - 1; i >= 0; i--) {
      upsertLocalJob(list[i]);
    }
    setSelectedLiveJobId(job.id);
    setActiveTab('live');
    void fetchStats().then(setStats).catch(() => undefined);
  }

  function handleJobUpdated(job: VideoJobPublic) {
    upsertLocalJob(job);
    setSelectedLiveJobId(job.id);
    setActiveTab('live');
  }

  function handleJobDeleted(id: string) {
    setJobs((prev) => prev.filter((j) => j.id !== id));
    if (selectedLiveJobId === id) setSelectedLiveJobId(null);
    void fetchStats().then(setStats).catch(() => undefined);
  }

  if (!authStatus) {
    return (
      <div className="min-h-screen bg-[#090B0E] flex items-center justify-center">
        <span className="font-mono text-xs text-[#6E7788]">KareStüdyo yükleniyor...</span>
      </div>
    );
  }

  if (!authStatus.authenticated) {
    return (
      <AuthScreen
        configured={authStatus.configured}
        envManaged={authStatus.envManaged}
        onAuthenticated={() =>
          setAuthStatus((prev) => ({
            configured: true,
            envManaged: prev?.envManaged ?? false,
            authenticated: true,
          }))
        }
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#090B0E] text-[#F3F5F8] flex">
      <Sidebar
        activeTab={activeTab}
        onSelect={setActiveTab}
        activeJobCount={activeJobCount}
        onLogout={handleLogout}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract: Context title left, single primary action right */}
        <header className="h-16 px-4 sm:px-8 border-b border-[#1F242D] bg-[#090B0E]/95 backdrop-blur sticky top-0 z-30 flex items-center justify-between gap-6 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Menüyü aç"
              className="lg:hidden p-2 -ml-2 text-[#A0A8B8] hover:text-white"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-lg font-semibold text-white tracking-tight truncate whitespace-nowrap">
              {TAB_TITLES[activeTab]}
            </h1>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab('new')}
            className="h-9 px-4 rounded-lg bg-[#FF5C35] hover:bg-[#FF704D] text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Yeni Video Yükle</span>
          </button>
        </header>

        {/* Main Workspace Canvas */}
        <main className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-8 py-8">
          {loadError && (
            <div className="mb-6 rounded-lg bg-[#2B1215] border border-[#5B2127] px-4 py-3 text-xs text-[#FCA5A5]">
              {loadError}
            </div>
          )}

          {activeTab === 'overview' && (
            <OverviewView
              jobs={jobs}
              stats={stats}
              onNavigate={setActiveTab}
              onOpenJob={(job) => {
                if (job.stage !== 'completed' && job.stage !== 'failed') {
                  setSelectedLiveJobId(job.id);
                  setActiveTab('live');
                } else {
                  setModalJobId(job.id);
                }
              }}
            />
          )}

          {activeTab === 'daily' && (
            <DailyFactoryView
              jobs={jobs}
              onBatchCreated={(created) => {
                for (let i = created.length - 1; i >= 0; i--) {
                  upsertLocalJob(created[i]);
                }
                if (created[0]) setSelectedLiveJobId(created[0].id);
                void fetchStats().then(setStats).catch(() => undefined);
              }}
              onOpenJob={(job) => {
                if (job.stage !== 'completed' && job.stage !== 'failed') {
                  setSelectedLiveJobId(job.id);
                  setActiveTab('live');
                } else {
                  setModalJobId(job.id);
                }
              }}
            />
          )}

          {activeTab === 'new' && <NewVideoView onCreated={handleJobCreated} />}

          {activeTab === 'live' && (
            <LivePipelineView
              jobs={jobs}
              selectedJobId={selectedLiveJobId}
              onSelectJob={setSelectedLiveJobId}
              onOpenJob={(job) => setModalJobId(job.id)}
            />
          )}

          {activeTab === 'archive' && (
            <ArchiveView jobs={jobs} onOpenJob={(job) => setModalJobId(job.id)} />
          )}

          {activeTab === 'settings' && (
            <SettingsView authStatus={authStatus} stats={stats} />
          )}
        </main>
      </div>

      {modalJob && (
        <JobDetailModal
          job={modalJob}
          onClose={() => setModalJobId(null)}
          onUpdated={handleJobUpdated}
          onDeleted={handleJobDeleted}
        />
      )}
    </div>
  );
}
