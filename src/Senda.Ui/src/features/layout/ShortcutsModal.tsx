import { useEffect } from 'react';
import { Keyboard, X } from 'lucide-react';
import { useUiStore } from '../../state/uiStore';

interface ShortcutGroup {
  title: string;
  items: Array<{ keys: string[]; description: string }>;
}

const isMac =
  typeof navigator !== 'undefined' && /mac/i.test(navigator.platform ?? '');
const modKey = isMac ? 'Cmd' : 'Ctrl';

const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: 'Navigation',
    items: [
      { keys: [modKey, 'K'], description: 'Open Command Palette (Requests, Envs, Commands)' },
      { keys: [modKey, 'P'], description: 'Quick Open (same as Command Palette)' },
      { keys: [modKey, 'Shift', 'P'], description: 'Command Palette filtered to commands (>)' },
      { keys: [modKey, 'W'], description: 'Close active tab (or Alt+W)' },
      { keys: ['Alt', '← / →'], description: 'Switch to previous / next tab' },
    ],
  },
  {
    title: 'Editor',
    items: [
      { keys: [modKey, 'Enter'], description: 'Send active request (works inside body editor)' },
      { keys: [modKey, 'S'], description: 'Save active request' },
      { keys: [modKey, 'N'], description: 'Create new request' },
    ],
  },
  {
    title: 'Layout & Help',
    items: [
      { keys: [modKey, 'B'], description: 'Toggle collections sidebar' },
      { keys: [modKey, '`'], description: 'Toggle integrated terminal' },
      { keys: [modKey, '\\'], description: 'Toggle side-by-side / stacked layout' },
      { keys: [modKey, ','], description: 'Open Settings & Themes' },
      { keys: [modKey, '/'], description: 'Open this keyboard shortcuts guide' },
    ],
  },
];

export function ShortcutsModal() {
  const show = useUiStore((s) => s.showShortcutsModal);
  const setShow = useUiStore((s) => s.setShowShortcutsModal);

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
        aria-label="Keyboard Shortcuts"
        className="w-full max-w-lg overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Keyboard className="h-4 w-4 text-blue-400" />
            Keyboard Shortcuts
          </div>
          <button
            type="button"
            onClick={() => setShow(false)}
            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            aria-label="Close shortcuts dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-4">
          {SHORTCUT_GROUPS.map((group) => (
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
