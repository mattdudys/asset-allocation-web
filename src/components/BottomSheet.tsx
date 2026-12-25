import { useRef, type FormEvent, type ReactNode } from 'react';
import { useModalBehavior } from './useModalBehavior.ts';

interface BottomSheetProps {
  labelledBy: string;
  onClose: () => void;
  children: ReactNode;
  as?: 'div' | 'form';
  onSubmit?: (e: FormEvent<HTMLFormElement>) => void;
  showHandle?: boolean;
  panelClassName?: string;
}

const DEFAULT_PANEL_CLASS =
  'overflow-y-auto bg-white px-5 pt-3 dark:bg-slate-900 safe-bottom-sheet';

export function BottomSheet({
  labelledBy,
  onClose,
  children,
  as = 'div',
  onSubmit,
  showHandle = true,
  panelClassName = DEFAULT_PANEL_CLASS,
}: BottomSheetProps) {
  const divRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  useModalBehavior(as === 'form' ? formRef : divRef, onClose);

  const sharedClassName = `max-h-[85dvh] w-full max-w-md overscroll-contain rounded-t-3xl shadow-2xl outline-none animate-sheet-in ${panelClassName}`;
  const handle = showHandle ? (
    <div
      aria-hidden="true"
      className="mx-auto mb-3 h-1 w-10 shrink-0 rounded-full bg-slate-300 dark:bg-slate-700"
    />
  ) : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 backdrop-blur-[2px] animate-backdrop-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby={labelledBy}
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      {as === 'form' ? (
        <form
          ref={formRef}
          tabIndex={-1}
          onSubmit={onSubmit}
          onClick={(e) => e.stopPropagation()}
          className={sharedClassName}
        >
          {handle}
          {children}
        </form>
      ) : (
        <div
          ref={divRef}
          tabIndex={-1}
          onClick={(e) => e.stopPropagation()}
          className={sharedClassName}
        >
          {handle}
          {children}
        </div>
      )}
    </div>
  );
}
