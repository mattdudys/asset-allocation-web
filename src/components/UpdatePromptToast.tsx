import { RefreshCw } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';

interface UpdatePromptToastProps {
  suppressed: boolean;
  raised?: boolean;
}

export function UpdatePromptToast({ suppressed, raised = false }: UpdatePromptToastProps) {
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  if (!needRefresh || suppressed) return null;

  return (
    <div
      style={{
        bottom: raised
          ? 'calc(var(--bottom-nav-height) + var(--sticky-cta-height) + 0.5rem)'
          : 'calc(var(--bottom-nav-height) + 0.75rem)',
      }}
      className="fixed inset-x-0 z-40 mx-auto max-w-md px-4 animate-toast-in"
    >
      <div className="flex items-center justify-between gap-3 rounded-2xl bg-slate-900 px-4 py-3 text-sm text-white shadow-lg dark:bg-slate-800">
        <span>Update available</span>
        <button
          type="button"
          onClick={() => void updateServiceWorker(true)}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-emerald-500 px-3 text-xs font-semibold text-slate-950"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Reload
        </button>
      </div>
    </div>
  );
}
