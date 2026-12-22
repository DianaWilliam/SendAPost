import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { useUiStore } from '../../state/uiStore';

export function ToastContainer() {
  const { t } = useTranslation();
  const toasts = useUiStore((s) => s.toasts);
  const dismissToast = useUiStore((s) => s.dismissToast);

  if (toasts.length === 0) {
    return null;
  }

  return (
    <div className="pointer-events-none fixed right-4 bottom-4 z-50 flex max-w-sm flex-col gap-2">
      {toasts.map((toast) => {
        const borderClass =
          toast.kind === 'error'
            ? 'border-rose-500/40 bg-rose-950/90 text-rose-100'
            : toast.kind === 'success'
              ? 'border-emerald-500/40 bg-emerald-950/90 text-emerald-100'
              : 'border-slate-700 bg-slate-900/95 text-slate-100';

        return (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-xs shadow-xl backdrop-blur ${borderClass}`}
          >
            {toast.kind === 'error' ? (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            ) : toast.kind === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
            ) : (
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
            )}
            <span className="flex-1 leading-relaxed">{toast.message}</span>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              className="rounded p-0.5 text-slate-400 hover:bg-white/10 hover:text-slate-100"
              aria-label={t('common.dismissNotification')}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
