import { AlertTriangle, X } from 'lucide-react';

interface StorageBannerProps {
  message: string;
  onDismiss: () => void;
}

export function StorageBanner({ message, onDismiss }: StorageBannerProps) {
  return (
    <div
      role="alert"
      className="mb-3 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200"
    >
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <span className="flex-1">{message}</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notice"
        className="-m-2 flex h-11 w-11 items-center justify-center rounded-lg hover:bg-amber-200/50 dark:hover:bg-amber-900/50"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
