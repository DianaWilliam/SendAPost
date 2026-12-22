import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { tags } from '@lezer/highlight';

export const sendaEditorTheme = EditorView.theme({
  '&': {
    backgroundColor: 'var(--senda-editor-bg, #1c1c1c)',
    color: 'var(--senda-text, #e9e9e9)',
    fontSize: 'var(--senda-editor-font-size, 12px)',
    fontFamily:
      'var(--senda-editor-font-family, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace)',
  },
  '&.cm-focused': {
    outline: 'none',
  },
  '.cm-scroller': {
    fontFamily: 'inherit',
    lineHeight: '1.6',
  },
  '.cm-content': {
    caretColor: 'var(--senda-accent-hover, #ff8a5e)',
    padding: '8px 0',
  },
  '.cm-line': {
    padding: '0 10px',
  },
  '.cm-gutters': {
    backgroundColor: 'var(--senda-editor-gutter, #202020)',
    color: 'var(--senda-text-muted, #767676)',
    borderRight: '1px solid var(--senda-surface-elevated, #2f2f2f)',
  },
  '.cm-activeLineGutter': {
    backgroundColor: 'var(--senda-surface, #242424)',
    color: 'var(--senda-text, #9a9a9a)',
  },
  '.cm-activeLine': {
    backgroundColor: 'var(--senda-editor-active-line, rgba(47, 47, 47, 0.45))',
  },
  '.cm-selectionBackground, ::selection': {
    backgroundColor: 'var(--senda-editor-selection, rgba(255, 108, 55, 0.3)) !important',
  },
  '&.cm-focused .cm-selectionBackground': {
    backgroundColor: 'var(--senda-editor-selection, rgba(255, 108, 55, 0.35)) !important',
  },
  '.cm-cursor, .cm-dropCursor': {
    borderLeftColor: 'var(--senda-accent-hover, #ff8a5e)',
  },
  '.cm-placeholder': {
    color: 'var(--senda-text-muted, #525252)',
    opacity: '0.7',
  },
  '.cm-matchingBracket': {
    backgroundColor: 'var(--senda-accent-soft, rgba(255, 108, 55, 0.18))',
    outline: '1px solid var(--senda-accent-hover, rgba(255, 138, 94, 0.4))',
  },
  '.cm-senda-var-resolved': {
    backgroundColor: 'rgba(16, 185, 129, 0.14)',
    color: '#10b981',
    borderRadius: '3px',
    padding: '0 2px',
    borderBottom: '1px solid rgba(16, 185, 129, 0.45)',
    cursor: 'pointer',
  },
  '.cm-senda-var-dynamic': {
    backgroundColor: 'rgba(20, 184, 166, 0.14)',
    color: '#14b8a6',
    borderRadius: '3px',
    padding: '0 2px',
    borderBottom: '1px dashed rgba(20, 184, 166, 0.55)',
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
    backgroundColor: 'var(--senda-surface, #242424)',
    border: '1px solid var(--senda-border, #3d3d3d)',
    borderRadius: '6px',
    color: 'var(--senda-text, #e9e9e9)',
    boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.45)',
    zIndex: '60',
  },
  '.cm-tooltip-autocomplete': {
    backgroundColor: 'var(--senda-surface, #242424)',
    border: '1px solid var(--senda-border, #3d3d3d)',
  },
  '.cm-tooltip-autocomplete ul li': {
    padding: '4px 8px',
    color: 'var(--senda-text, #b8b8b8)',
  },
  '.cm-tooltip-autocomplete ul li[aria-selected]': {
    backgroundColor: 'var(--senda-accent, #ed5620)',
    color: '#ffffff',
  },
  '.cm-completionDetail': {
    marginLeft: '8px',
    fontSize: '11px',
    opacity: '0.8',
  },
  '.cm-panels': {
    backgroundColor: 'var(--senda-surface, #242424)',
    color: 'var(--senda-text, #e9e9e9)',
    borderColor: 'var(--senda-surface-elevated, #2f2f2f)',
  },
  '.cm-panel.cm-search': {
    padding: '6px 10px',
  },
  '.cm-panel.cm-search input, .cm-panel.cm-search button': {
    backgroundColor: 'var(--senda-editor-bg, #1c1c1c)',
    color: 'var(--senda-text, #e9e9e9)',
    border: '1px solid var(--senda-border, #3d3d3d)',
    borderRadius: '4px',
    fontSize: '11px',
    padding: '2px 6px',
  },
  '.cm-panel.cm-search button:hover': {
    backgroundColor: 'var(--senda-surface-elevated, #2f2f2f)',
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
      color: 'var(--senda-syntax-punct, #9a9a9a)',
    },
    { tag: tags.comment, color: 'var(--senda-syntax-comment, #6e6e6e)', fontStyle: 'italic' },
  ]),
);
