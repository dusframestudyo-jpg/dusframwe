import {
  Activity,
  CalendarClock,
  Film,
  LayoutDashboard,
  LogOut,
  PlusSquare,
  Settings,
  X,
} from 'lucide-react';

export type NavTab = 'overview' | 'daily' | 'new' | 'live' | 'archive' | 'settings';

interface SidebarProps {
  activeTab: NavTab;
  onSelect: (tab: NavTab) => void;
  activeJobCount: number;
  onLogout: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'overview', label: 'Genel Bakış', icon: LayoutDashboard },
  { id: 'daily', label: 'Günlük Fabrika', icon: CalendarClock },
  { id: 'new', label: 'Yeni Video', icon: PlusSquare },
  { id: 'live', label: 'Canlı Üretim', icon: Activity },
  { id: 'archive', label: 'Video Arşivi', icon: Film },
  { id: 'settings', label: 'Ayarlar', icon: Settings },
];

export function Sidebar({
  activeTab,
  onSelect,
  activeJobCount,
  onLogout,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const content = (
    <div className="flex flex-col h-full bg-[#0C0F14] border-r border-[#1F242D] w-[248px] select-none">
      <div className="h-16 px-6 flex items-center justify-between border-b border-[#1F242D] shrink-0">
        <button
          type="button"
          onClick={() => {
            onSelect('overview');
            onCloseMobile();
          }}
          className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          KareStüdyo
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Menüyü kapat"
          className="lg:hidden p-1.5 text-[#A0A8B8] hover:text-white"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 px-3 py-5 space-y-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelect(item.id);
                onCloseMobile();
              }}
              className={`w-full h-10 px-3 rounded-lg flex items-center justify-between text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isActive
                  ? 'bg-[#171B22] text-white'
                  : 'text-[#9BA4B5] hover:text-white hover:bg-[#12161D]'
              }`}
            >
              <span className="flex items-center gap-3">
                <Icon
                  className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#FF5C35]' : 'text-[#6E7788]'}`}
                />
                <span>{item.label}</span>
              </span>
              {item.id === 'live' && activeJobCount > 0 && (
                <span className="font-mono text-xs tabular-nums text-[#FF5C35]">
                  {activeJobCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="px-3 py-4 border-t border-[#1F242D]">
        <button
          type="button"
          onClick={onLogout}
          className="w-full h-10 px-3 rounded-lg flex items-center gap-3 text-sm font-medium text-[#9BA4B5] hover:text-white hover:bg-[#151921] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <LogOut className="w-4 h-4 text-[#6E7788]" />
          <span>Çıkış Yap</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block shrink-0 h-screen sticky top-0">{content}</aside>
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{content}</div>
        </div>
      )}
    </>
  );
}
