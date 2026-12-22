import { useEffect, useState } from 'react';
import { Activity, Code2, Globe, Palette, RotateCcw, Settings, X } from 'lucide-react';
import { useSettingsStore } from '../../state/settingsStore';
import { useUiStore } from '../../state/uiStore';
import { AppearanceSettingsTab } from './tabs/AppearanceSettingsTab';
import { EditorSettingsTab } from './tabs/EditorSettingsTab';
import { GeneralSettingsTab } from './tabs/GeneralSettingsTab';
import { HttpSettingsTab } from './tabs/HttpSettingsTab';
import { LoadSettingsTab } from './tabs/LoadSettingsTab';
import { type TranslationKey, useTranslation } from '../../i18n';

type SettingsTab = 'appearance' | 'general' | 'http' | 'editor' | 'load';

const SETTINGS_TABS: Array<{ id: SettingsTab; labelKey: TranslationKey; icon: typeof Palette }> = [
  { id: 'appearance', labelKey: 'settings.tabAppearance', icon: Palette },
  { id: 'general', labelKey: 'settings.tabGeneral', icon: Settings },
  { id: 'http', labelKey: 'settings.tabHttp', icon: Globe },
  { id: 'editor', labelKey: 'settings.tabEditor', icon: Code2 },
  { id: 'load', labelKey: 'settings.tabLoad', icon: Activity },
];

export function SettingsModal() {
  const { t } = useTranslation();
  const show = useUiStore((s) => s.showSettingsModal);
  const setShow = useUiStore((s) => s.setShowSettingsModal);
  const addToast = useUiStore((s) => s.addToast);

  const isSaving = useSettingsStore((s) => s.isSaving);
  const resetDefaults = useSettingsStore((s) => s.resetDefaults);

  const [activeTab, setActiveTab] = useState<SettingsTab>('appearance');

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
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          setShow(false);
        }
      }}
    >
      <div
        role="dialog"
        aria-label={t('settings.title')}
        className="flex h-[min(86vh,680px)] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3">
          <div className="flex items-center gap-2">
            <Settings className="h-4 w-4 text-blue-400" />
            <h2 className="text-sm font-semibold text-slate-100">{t('settings.title')}</h2>
            {isSaving && (
              <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                {t('common.saving')}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                void resetDefaults().then(() => addToast('info', t('settings.toastResetDefaults')))
              }
              className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-slate-700"
            >
              <RotateCcw className="h-3 w-3" />
              {t('settings.resetDefaults')}
            </button>
            <button
              type="button"
              onClick={() => setShow(false)}
              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              aria-label={t('settings.closeAria')}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* Sidebar Nav */}
          <nav className="w-52 shrink-0 border-r border-slate-800 bg-slate-950/40 p-2.5">
            <div className="space-y-1">
              {SETTINGS_TABS.map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-xs font-medium transition-colors ${
                      active
                        ? 'bg-blue-600/20 text-blue-200'
                        : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-100'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{t(tab.labelKey)}</span>
                  </button>
                );
              })}
            </div>
          </nav>

          {/* Content */}
          <div className="min-h-0 flex-1 overflow-y-auto p-5 text-xs">
            {activeTab === 'appearance' && <AppearanceSettingsTab />}
            {activeTab === 'general' && <GeneralSettingsTab />}
            {activeTab === 'http' && <HttpSettingsTab />}
            {activeTab === 'editor' && <EditorSettingsTab />}
            {activeTab === 'load' && <LoadSettingsTab />}
          </div>
        </div>
      </div>
    </div>
  );
}
