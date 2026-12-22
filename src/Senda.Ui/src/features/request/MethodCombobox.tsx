import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { getMethodBadgeClasses } from '../../utils/formatters';

export const STANDARD_HTTP_METHODS = [
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'HEAD',
  'OPTIONS',
] as const;

interface MethodComboboxProps {
  value: string;
  onChange: (nextMethod: string) => void;
}

export function MethodCombobox({ value, onChange }: MethodComboboxProps) {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const normalizedValue = (value ?? 'GET').toUpperCase();

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [isOpen]);

  const handleSelect = (method: string) => {
    onChange(method);
    setIsOpen(false);
    inputRef.current?.focus();
  };

  return (
    <div ref={containerRef} className="relative flex h-9 w-[112px] shrink-0">
      <div
        className={`flex h-full w-full items-center overflow-hidden rounded-md border transition-colors focus-within:border-blue-500 ${getMethodBadgeClasses(
          normalizedValue || 'GET',
        )}`}
      >
        <input
          ref={inputRef}
          type="text"
          aria-label={t('request.methodAria')}
          value={normalizedValue}
          onChange={(e) => onChange(e.target.value.replace(/[^a-zA-Z-]/g, '').toUpperCase())}
          onBlur={() => {
            if (!normalizedValue.trim()) {
              onChange('GET');
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setIsOpen(true);
            } else if (e.key === 'Escape' && isOpen) {
              e.preventDefault();
              setIsOpen(false);
            }
          }}
          spellCheck={false}
          maxLength={16}
          placeholder="GET"
          className="h-full min-w-0 flex-1 bg-transparent pl-2.5 pr-1 font-mono text-xs font-semibold uppercase focus:outline-none"
        />
        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          aria-label={t('request.chooseMethodAria')}
          aria-expanded={isOpen}
          className="flex h-full shrink-0 items-center justify-center px-1.5 opacity-80 hover:opacity-100 focus:outline-none"
        >
          <ChevronDown className="h-3.5 w-3.5" />
        </button>
      </div>

      {isOpen && (
        <ul
          role="listbox"
          aria-label={t('request.methodsAria')}
          className="absolute left-0 top-full z-40 mt-1 w-32 overflow-hidden rounded-md border border-slate-700 bg-slate-900 py-1 shadow-xl"
        >
          {STANDARD_HTTP_METHODS.map((item) => {
            const isSelected = item === normalizedValue;
            return (
              <li key={item}>
                <button
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleSelect(item);
                  }}
                  className={`flex w-full items-center px-2.5 py-1.5 text-left font-mono text-xs font-semibold transition-colors ${
                    isSelected ? 'bg-slate-800' : 'hover:bg-slate-800/70'
                  }`}
                >
                  <span
                    className={`rounded border px-1.5 py-0.5 text-[10px] ${getMethodBadgeClasses(
                      item,
                    )}`}
                  >
                    {item}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
