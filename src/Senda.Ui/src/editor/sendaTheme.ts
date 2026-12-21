import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { tags } from '@lezer/highlight';

export const sendaEditorTheme = EditorView.theme({
  '&': {
    backgroundColor: 'var(--senda-editor-bg, #020617)',
    color: 'var(--senda-text, #e2e8f0)',
    fontSize: 'var(--senda-editor-font-size, 12px)',
    fontFamily:
      'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
  },
  '&.cm-focused': {
    outline: 'none',
  },
  '.cm-scroller': {
    fontFamily: 'inherit',
    lineHeight: '1.6',
  },
  '.cm-content': {
    caretColor: 'var(--senda-accent-hover, #60a5fa)',
    padding: '8px 0',
  },
  '.cm-line': {
    padding: '0 10px',
  },
  '.cm-gutters': {
    backgroundColor: 'var(--senda-editor-gutter, #0b1220)',
    color: 'var(--senda-text-muted, #64748b)',
    borderRight: '1px solid var(--senda-surface-elevated, #1e293b)',
  },
  '.cm-activeLineGutter': {
    backgroundColor: 'var(--senda-surface, #0f172a)',
    color: 'var(--senda-text, #94a3b8)',
  },
  '.cm-activeLine': {
    backgroundColor: 'var(--senda-editor-active-line, rgba(30, 41, 59, 0.35))',
  },
  '.cm-selectionBackground, ::selection': {
    backgroundColor: 'var(--senda-editor-selection, rgba(59, 130, 246, 0.28)) !important',
  },
  '&.cm-focused .cm-selectionBackground': {
    backgroundColor: 'var(--senda-editor-selection, rgba(59, 130, 246, 0.35)) !important',
  },
  '.cm-cursor, .cm-dropCursor': {
    borderLeftColor: 'var(--senda-accent-hover, #60a5fa)',
  },
  '.cm-placeholder': {
    color: 'var(--senda-text-muted, #475569)',
    opacity: '0.7',
  },
  '.cm-matchingBracket': {
    backgroundColor: 'var(--senda-accent-soft, rgba(59, 130, 246, 0.2))',
    outline: '1px solid var(--senda-accent-hover, rgba(96, 165, 250, 0.4))',
  },
  '.cm-senda-var-resolved': {
    backgroundColor: 'rgba(16, 185, 129, 0.14)',
    color: '#10b981',
    borderRadius: '3px',
    padding: '0 2px',
    borderBottom: '1px solid rgba(16, 185, 129, 0.45)',
    cursor: 'pointer',
  },
  '.cm-senda-var-request': {
    backgroundColor: 'rgba(56, 189, 248, 0.14)',
    color: '#0ea5e9',
    borderRadius: '3px',
    padding: '0 2px',
    borderBottom: '1px solid rgba(14, 165, 233, 0.5)',
    cursor: 'pointer',
  },
  '.cm-senda-var-secret': {
    backgroundColor: 'rgba(139, 92, 246, 0.16)',
    color: '#8b5cf6',
    borderRadius: '3px',
    padding: '0 2px',
    borderBottom: '1px solid rgba(139, 92, 246, 0.5)',
    cursor: 'pointer',
  },
  '.cm-senda-var-unresolved': {
    backgroundColor: 'rgba(245, 158, 11, 0.14)',
    color: '#d97706',
    borderRadius: '3px',
    padding: '0 2px',
    textDecoration: 'underline wavy rgba(245, 158, 11, 0.85)',
    textUnderlineOffset: '2px',
    cursor: 'pointer',
  },
  '.cm-senda-path-param': {
    backgroundColor: 'rgba(14, 165, 233, 0.16)',
    color: '#0284c7',
    borderRadius: '3px',
    padding: '0 2px',
    borderBottom: '1px solid rgba(14, 165, 233, 0.55)',
    cursor: 'pointer',
  },
  '.cm-senda-path-param-unresolved': {
    backgroundColor: 'rgba(245, 158, 11, 0.16)',
    color: '#d97706',
    borderRadius: '3px',
    padding: '0 2px',
    textDecoration: 'underline wavy rgba(245, 158, 11, 0.85)',
    textUnderlineOffset: '2px',
    cursor: 'pointer',
  },
  '.cm-tooltip': {
    backgroundColor: 'var(--senda-surface, #0f172a)',
    border: '1px solid var(--senda-border, #334155)',
    borderRadius: '6px',
    color: 'var(--senda-text, #e2e8f0)',
    boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.45)',
    zIndex: '60',
  },
  '.cm-tooltip-autocomplete': {
    backgroundColor: 'var(--senda-surface, #0f172a)',
    border: '1px solid var(--senda-border, #334155)',
  },
  '.cm-tooltip-autocomplete ul li': {
    padding: '4px 8px',
    color: 'var(--senda-text, #cbd5e1)',
  },
  '.cm-tooltip-autocomplete ul li[aria-selected]': {
    backgroundColor: 'var(--senda-accent, #1d4ed8)',
    color: '#ffffff',
  },
  '.cm-completionDetail': {
    marginLeft: '8px',
    fontSize: '11px',
    opacity: '0.8',
  },
  '.cm-panels': {
    backgroundColor: 'var(--senda-surface, #0f172a)',
    color: 'var(--senda-text, #e2e8f0)',
    borderColor: 'var(--senda-surface-elevated, #1e293b)',
  },
  '.cm-panel.cm-search': {
    padding: '6px 10px',
  },
  '.cm-panel.cm-search input, .cm-panel.cm-search button': {
    backgroundColor: 'var(--senda-editor-bg, #020617)',
    color: 'var(--senda-text, #e2e8f0)',
    border: '1px solid var(--senda-border, #334155)',
    borderRadius: '4px',
    fontSize: '11px',
    padding: '2px 6px',
  },
  '.cm-panel.cm-search button:hover': {
    backgroundColor: 'var(--senda-surface-elevated, #1e293b)',
  },
  '.cm-searchMatch': {
    backgroundColor: 'rgba(250, 204, 21, 0.25)',
  },
  '.cm-searchMatch-selected': {
    backgroundColor: 'rgba(250, 204, 21, 0.5)',
  },
});

export const sendaHighlightStyle = syntaxHighlighting(
  HighlightStyle.define([
    { tag: [tags.propertyName, tags.attributeName], color: 'var(--senda-syntax-key, #7dd3fc)' },
    { tag: [tags.string, tags.attributeValue], color: 'var(--senda-syntax-string, #86efac)' },
    { tag: [tags.number, tags.integer, tags.float], color: 'var(--senda-syntax-number, #fdba74)' },
    { tag: [tags.bool, tags.null], color: 'var(--senda-syntax-boolean, #f9a8d4)' },
    { tag: [tags.keyword, tags.tagName], color: 'var(--senda-syntax-keyword, #93c5fd)' },
    {
      tag: [tags.angleBracket, tags.punctuation, tags.brace, tags.squareBracket],
      color: 'var(--senda-syntax-punct, #94a3b8)',
    },
    { tag: tags.comment, color: 'var(--senda-syntax-comment, #64748b)', fontStyle: 'italic' },
  ]),
);
