import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from '../../i18n';
import type { HeaderSuggestion } from '../../utils/headerCatalog';

interface HeaderKeyInputProps {
  value: string;
  onChange: (value: string) => void;
  suggestions: ReadonlyArray<HeaderSuggestion>;
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
}

interface DropdownRect {
  top: number;
  left: number;
  width: number;
}

export function HeaderKeyInput({
  value,
  onChange,
  suggestions,
  placeholder,
  className = '',
  ariaLabel,
}: HeaderKeyInputProps) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [rect, setRect] = useState<DropdownRect | null>(null);

  const filtered = useMemo(() => {
    const query = value.trim().toLowerCase();
    const list = query
      ? suggestions.filter((item) => item.name.toLowerCase().includes(query))
      : suggestions;

    return [...list]
      .sort((a, b) => {
        if (query) {
          const aPrefix = a.name.toLowerCase().startsWith(query);
          const bPrefix = b.name.toLowerCase().startsWith(query);
          if (aPrefix !== bPrefix) {
            return aPrefix ? -1 : 1;
          }
        }
        if (a.source !== b.source) {
          return a.source === 'workspace' ? -1 : 1;
        }
        return a.name.localeCompare(b.name);
      })
      .slice(0, 12);
  }, [suggestions, value]);

  const updatePosition = () => {
    const el = inputRef.current;
    if (!el) {
      return;
    }
    const bounds = el.getBoundingClientRect();
    setRect({
      top: bounds.bottom + 4,
      left: bounds.left,
      width: Math.max(bounds.width, 260),
    });
  };

  useEffect(() => {
    if (!open) {
      return;
    }
    updatePosition();
    const handleScrollOrResize = () => updatePosition();
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [value, open]);

  const selectSuggestion = (name: string) => {
    onChange(name);
    setOpen(false);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open || filtered.length === 0) {
      if (event.key === 'ArrowDown' && suggestions.length > 0) {
        setOpen(true);
        updatePosition();
      }
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % filtered.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((prev) => (prev - 1 + filtered.length) % filtered.length);
    } else if (event.key === 'Enter' || event.key === 'Tab') {
      const picked = filtered[activeIndex];
      if (picked) {
        if (event.key === 'Enter') {
          event.preventDefault();
        }
        selectSuggestion(picked.name);
      }
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    }
  };

  const showDropdown =
    open && filtered.length > 0 && rect !== null && typeof document !== 'undefined';

  return (
    <>
      <input
        ref={inputRef}
        type="text"
        value={value}
        aria-label={ariaLabel}
        aria-autocomplete="list"
        aria-expanded={showDropdown}
        onFocus={() => {
          updatePosition();
          setOpen(true);
        }}
        onBlur={() => setOpen(false)}
        onChange={(e) => {
          onChange(e.target.value);
          if (!open) {
            updatePosition();
            setOpen(true);
          }
        }}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        spellCheck={false}
        className={className}
      />

      {showDropdown &&
        createPortal(
          <div
            role="listbox"
            style={{
              position: 'fixed',
              top: rect.top,
              left: rect.left,
              width: rect.width,
              maxHeight: 240,
            }}
            className="z-50 overflow-y-auto rounded-md border border-slate-700 bg-slate-900 py-1 shadow-2xl"
          >
            {filtered.map((item, idx) => {
              const isSelected = idx === activeIndex;
              return (
                <button
                  key={item.name}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    selectSuggestion(item.name);
                  }}
                  onMouseEnter={() => setActiveIndex(idx)}
                  className={`flex w-full flex-col gap-0.5 px-2.5 py-1.5 text-left transition-colors ${
                    isSelected
                      ? 'bg-blue-600/25 text-slate-100'
                      : 'text-slate-200 hover:bg-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-mono text-xs font-medium">{item.name}</span>
                    {item.source === 'workspace' && (
                      <span className="shrink-0 rounded border border-emerald-500/30 bg-emerald-500/10 px-1 py-0.2 text-[9px] font-medium uppercase tracking-wider text-emerald-300">
                        {t('request.headerWorkspaceBadge')}
                      </span>
                    )}
                  </div>
                  <span className="truncate text-[10px] text-slate-400">{item.description}</span>
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </>
  );
}
