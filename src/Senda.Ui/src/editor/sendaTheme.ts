import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { tags } from '@lezer/highlight';

export const sendaEditorTheme = EditorView.theme(
  {
    '&': {
      backgroundColor: '#020617',
      color: '#e2e8f0',
      fontSize: '12px',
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
      caretColor: '#60a5fa',
      padding: '8px 0',
    },
    '.cm-line': {
      padding: '0 10px',
    },
    '.cm-gutters': {
      backgroundColor: '#0b1220',
      color: '#64748b',
      borderRight: '1px solid #1e293b',
    },
    '.cm-activeLineGutter': {
      backgroundColor: '#0f172a',
      color: '#94a3b8',
    },
    '.cm-activeLine': {
      backgroundColor: 'rgba(30, 41, 59, 0.35)',
    },
    '.cm-selectionBackground, ::selection': {
      backgroundColor: 'rgba(59, 130, 246, 0.28) !important',
    },
    '&.cm-focused .cm-selectionBackground': {
      backgroundColor: 'rgba(59, 130, 246, 0.35) !important',
    },
    '.cm-cursor, .cm-dropCursor': {
      borderLeftColor: '#60a5fa',
    },
    '.cm-placeholder': {
      color: '#475569',
    },
    '.cm-matchingBracket': {
      backgroundColor: 'rgba(59, 130, 246, 0.2)',
      outline: '1px solid rgba(96, 165, 250, 0.4)',
    },
    '.cm-senda-var-resolved': {
      backgroundColor: 'rgba(16, 185, 129, 0.14)',
      color: '#6ee7b7',
      borderRadius: '3px',
      padding: '0 2px',
      borderBottom: '1px solid rgba(16, 185, 129, 0.45)',
    },
    '.cm-senda-var-secret': {
      backgroundColor: 'rgba(139, 92, 246, 0.16)',
      color: '#c4b5fd',
      borderRadius: '3px',
      padding: '0 2px',
      borderBottom: '1px solid rgba(167, 139, 250, 0.5)',
    },
    '.cm-senda-var-unresolved': {
      backgroundColor: 'rgba(245, 158, 11, 0.14)',
      color: '#fcd34d',
      borderRadius: '3px',
      padding: '0 2px',
      textDecoration: 'underline wavy rgba(245, 158, 11, 0.85)',
      textUnderlineOffset: '2px',
    },
    '.cm-tooltip': {
      backgroundColor: '#0f172a',
      border: '1px solid #334155',
      borderRadius: '6px',
      color: '#e2e8f0',
      boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.6)',
      zIndex: '60',
    },
    '.cm-senda-tooltip': {
      padding: '8px 10px',
      maxWidth: '340px',
      fontSize: '12px',
      lineHeight: '1.4',
    },
    '.cm-senda-tooltip-header': {
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: '8px',
      marginBottom: '4px',
    },
    '.cm-senda-tooltip-key': {
      fontWeight: '600',
      color: '#f8fafc',
      fontFamily:
        'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
    },
    '.cm-senda-tooltip-badge': {
      fontSize: '10px',
      padding: '1px 6px',
      borderRadius: '9999px',
      backgroundColor: '#1e293b',
      border: '1px solid #334155',
      color: '#93c5fd',
    },
    '.cm-senda-tooltip-badge-warn': {
      fontSize: '10px',
      padding: '1px 6px',
      borderRadius: '9999px',
      backgroundColor: 'rgba(245, 158, 11, 0.15)',
      border: '1px solid rgba(245, 158, 11, 0.35)',
      color: '#fcd34d',
    },
    '.cm-senda-tooltip-value': {
      fontFamily:
        'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
      color: '#cbd5e1',
      wordBreak: 'break-all',
    },
    '.cm-senda-tooltip-layers': {
      marginTop: '6px',
      paddingTop: '6px',
      borderTop: '1px solid #1e293b',
      fontSize: '11px',
      color: '#94a3b8',
    },
    '.cm-tooltip-autocomplete': {
      backgroundColor: '#0f172a',
      border: '1px solid #334155',
    },
    '.cm-tooltip-autocomplete ul li': {
      padding: '4px 8px',
      color: '#cbd5e1',
    },
    '.cm-tooltip-autocomplete ul li[aria-selected]': {
      backgroundColor: '#1d4ed8',
      color: '#ffffff',
    },
    '.cm-completionDetail': {
      marginLeft: '8px',
      fontSize: '11px',
      opacity: '0.8',
    },
    '.cm-panels': {
      backgroundColor: '#0f172a',
      color: '#e2e8f0',
      borderColor: '#1e293b',
    },
    '.cm-panel.cm-search': {
      padding: '6px 10px',
    },
    '.cm-panel.cm-search input, .cm-panel.cm-search button': {
      backgroundColor: '#020617',
      color: '#e2e8f0',
      border: '1px solid #334155',
      borderRadius: '4px',
      fontSize: '11px',
      padding: '2px 6px',
    },
    '.cm-panel.cm-search button:hover': {
      backgroundColor: '#1e293b',
    },
    '.cm-searchMatch': {
      backgroundColor: 'rgba(250, 204, 21, 0.25)',
    },
    '.cm-searchMatch-selected': {
      backgroundColor: 'rgba(250, 204, 21, 0.5)',
    },
  },
  { dark: true },
);

export const sendaHighlightStyle = syntaxHighlighting(
  HighlightStyle.define([
    { tag: [tags.propertyName, tags.attributeName], color: '#7dd3fc' },
    { tag: [tags.string, tags.attributeValue], color: '#86efac' },
    { tag: [tags.number, tags.integer, tags.float], color: '#fdba74' },
    { tag: [tags.bool, tags.null], color: '#f9a8d4' },
    { tag: [tags.keyword, tags.tagName], color: '#93c5fd' },
    { tag: [tags.angleBracket, tags.punctuation, tags.brace, tags.squareBracket], color: '#94a3b8' },
    { tag: tags.comment, color: '#64748b', fontStyle: 'italic' },
  ]),
);
