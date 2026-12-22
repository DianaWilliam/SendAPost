import { useEffect, useMemo } from 'react';
import { Keyboard, X } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { useUiStore } from '../../state/uiStore';

interface ShortcutGroup {
  title: string;
  items: Array<{ keys: string[]; description: string }>;
}

const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform ?? '');
const modKey = isMac ? 'Cmd' : 'Ctrl';

export function ShortcutsModal() {
  const { t } = useTranslation();
  const show = useUiStore((s) => s.showShortcutsModal);
  const setShow = useUiStore((s) => s.setShowShortcutsModal);

  const shortcutGroups = useMemo<ShortcutGroup[]>(
    () => [
      {
        title: t('modals.shortcutsGroupNav'),
        items: [
          { keys: [modKey, 'K'], description: t('modals.shortcutCmdPalette') },
          { keys: [modKey, 'P'], description: t('modals.shortcutQuickOpen') },
          { keys: [modKey, 'Shift', 'P'], description: t('modals.shortcutCmdOnly') },
          { keys: [modKey, 'W'], description: t('modals.shortcutCloseTab') },
          { keys: ['Alt', '← / →'], description: t('modals.shortcutCycleTab') },
        ],
      },
      {
        title: t('modals.shortcutsGroupEditor'),
        items: [
          { keys: [modKey, 'Enter'], description: t('modals.shortcutSend') },
          { keys: [modKey, 'S'], description: t('modals.shortcutSave') },
          { keys: [modKey, 'N'], description: t('modals.shortcutNew') },
        ],
      },
      {
        title: t('modals.shortcutsGroupLayout'),
        items: [
          { keys: [modKey, 'B'], description: t('modals.shortcutSidebar') },
          { keys: [modKey, '`'], description: t('modals.shortcutTerminal') },
          { keys: [modKey, '\\'], description: t('modals.shortcutSplit') },
          { keys: [modKey, ','], description: t('modals.shortcutSettings') },
          { keys: [modKey, '/'], description: t('modals.shortcutCheatsheet') },
        ],
      },
    ],
    [t],
  );

  useEffect(() => {
    if (!show) {
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setShow(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [show, setShow]);

  if (!show) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          setShow(false);
        }
      }}
    >
      <div
        role="dialog"
        aria-label={t('modals.shortcutsAria')}
        className="w-full max-w-lg overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Keyboard className="h-4 w-4 text-blue-400" />
            {t('modals.shortcutsTitle')}
          </div>
          <button
            type="button"
            onClick={() => setShow(false)}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            aria-label={t('modals.shortcutsCloseAria')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-4">
          {shortcutGroups.map((group) => (
            <section key={group.title}>
              <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {group.title}
              </h3>
              <div className="divide-y divide-slate-800/80 rounded-lg border border-slate-800 bg-slate-950/60">
                {group.items.map((item) => (
                  <div
                    key={item.description}
                    className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                  >
                    <span className="text-slate-300">{item.description}</span>
                    <div className="flex shrink-0 items-center gap-1">
                      {item.keys.map((key) => (
                        <kbd
                          key={key}
                          className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-200"
                        >
                          {key}
                        </kbd>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
