import { History, Layers, PieChart, Settings, TrendingUp } from 'lucide-react';
import type { TabId } from '../state/schema.ts';

interface BottomNavProps {
  activeTab: TabId;
  onSelect: (tab: TabId) => void;
  hasActiveSession: boolean;
}

const ITEMS: Array<{ id: TabId; label: string; Icon: typeof TrendingUp }> = [
  { id: 'invest', label: 'Invest', Icon: TrendingUp },
  { id: 'portfolio', label: 'Portfolio', Icon: PieChart },
  { id: 'holdings', label: 'Holdings', Icon: Layers },
  { id: 'history', label: 'History', Icon: History },
  { id: 'settings', label: 'Settings', Icon: Settings },
];

export function BottomNav({ activeTab, onSelect, hasActiveSession }: BottomNavProps) {
  return (
    <nav
      aria-label="Primary navigation"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200/80 bg-white/95 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95 safe-bottom"
    >
      <div className="mx-auto flex h-[56px] max-w-md items-center px-1">
        {ITEMS.map(({ id, label, Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelect(id)}
              aria-current={active ? 'page' : undefined}
              aria-label={
                id === 'invest' && hasActiveSession ? 'Invest (active session)' : undefined
              }
              className={`relative flex min-h-[48px] min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[11px] font-medium whitespace-nowrap transition active:scale-[0.96] ${
                active
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <span
                className={`relative rounded-full px-3 py-0.5 transition-colors ${
                  active ? 'bg-emerald-700/12 dark:bg-emerald-400/15' : ''
                }`}
              >
                <Icon className="h-5 w-5" strokeWidth={active ? 2.4 : 1.9} />
                {id === 'invest' && hasActiveSession && (
                  <span
                    aria-hidden="true"
                    className="absolute right-2 top-0 h-2.5 w-2.5 rounded-full border-2 border-white bg-emerald-500 dark:border-slate-900"
                  />
                )}
              </span>
              <span>{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
