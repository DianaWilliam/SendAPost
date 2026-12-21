export type UiFontFamilyId = 'inter' | 'system' | 'segoe' | 'sans';
export type EditorFontFamilyId =
  | 'system-mono'
  | 'jetbrains-mono'
  | 'fira-code'
  | 'cascadia-code'
  | 'consolas';

export const DEFAULT_UI_FONT_FAMILY: UiFontFamilyId = 'inter';
export const DEFAULT_UI_FONT_SIZE = 15;
export const DEFAULT_EDITOR_FONT_FAMILY: EditorFontFamilyId = 'system-mono';
export const DEFAULT_EDITOR_FONT_SIZE = 12;

export interface FontPresetOption<T extends string> {
  id: T;
  label: string;
  stack: string;
}

export const UI_FONT_PRESETS: FontPresetOption<UiFontFamilyId>[] = [
  {
    id: 'inter',
    label: 'Inter (Bundled)',
    stack:
      '"Inter", "Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif',
  },
  {
    id: 'system',
    label: 'System UI',
    stack:
      'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  },
  {
    id: 'segoe',
    label: 'Segoe UI',
    stack: '"Segoe UI", system-ui, -apple-system, Arial, sans-serif',
  },
  {
    id: 'sans',
    label: 'Clean Sans',
    stack: '"Helvetica Neue", Arial, "Noto Sans", sans-serif',
  },
];

export const EDITOR_FONT_PRESETS: FontPresetOption<EditorFontFamilyId>[] = [
  {
    id: 'system-mono',
    label: 'System Mono',
    stack:
      'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
  },
  {
    id: 'jetbrains-mono',
    label: 'JetBrains Mono',
    stack:
      '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  },
  {
    id: 'fira-code',
    label: 'Fira Code',
    stack:
      '"Fira Code", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  },
  {
    id: 'cascadia-code',
    label: 'Cascadia Code',
    stack: '"Cascadia Code", "Cascadia Mono", ui-monospace, Consolas, monospace',
  },
  {
    id: 'consolas',
    label: 'Consolas',
    stack: 'Consolas, "Courier New", ui-monospace, monospace',
  },
];

export function normalizeUiFontFamily(value: string | null | undefined): UiFontFamilyId {
  const normalized = value?.trim().toLowerCase();
  const match = UI_FONT_PRESETS.find((preset) => preset.id === normalized);
  return match ? match.id : DEFAULT_UI_FONT_FAMILY;
}

export function normalizeEditorFontFamily(
  value: string | null | undefined,
): EditorFontFamilyId {
  const normalized = value?.trim().toLowerCase();
  const match = EDITOR_FONT_PRESETS.find((preset) => preset.id === normalized);
  return match ? match.id : DEFAULT_EDITOR_FONT_FAMILY;
}

export function resolveUiFontStack(value: string | null | undefined): string {
  const id = normalizeUiFontFamily(value);
  return (
    UI_FONT_PRESETS.find((preset) => preset.id === id)?.stack ??
    UI_FONT_PRESETS[0].stack
  );
}

export function resolveEditorFontStack(value: string | null | undefined): string {
  const id = normalizeEditorFontFamily(value);
  return (
    EDITOR_FONT_PRESETS.find((preset) => preset.id === id)?.stack ??
    EDITOR_FONT_PRESETS[0].stack
  );
}
