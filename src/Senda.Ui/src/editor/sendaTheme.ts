import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { tags } from '@lezer/highlight';

export const sendaEditorTheme = EditorView.theme(
  {
    '&': {
      backgroundColor: '#1c1c1c',
      color: '#e9e9e9',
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
      caretColor: '#ff8a5e',
      padding: '8px 0',
    },
    '.cm-line': {
      padding: '0 10px',
    },
    '.cm-gutters': {
      backgroundColor: '#202020',
      color: '#767676',
      borderRight: '1px solid #2f2f2f',
    },
    '.cm-activeLineGutter': {
      backgroundColor: '#242424',
      color: '#9a9a9a',
    },
    '.cm-activeLine': {
      backgroundColor: 'rgba(47, 47, 47, 0.45)',
    },
    '.cm-selectionBackground, ::selection': {
      backgroundColor: 'rgba(255, 108, 55, 0.26) !important',
    },
    '&.cm-focused .cm-selectionBackground': {
      backgroundColor: 'rgba(255, 108, 55, 0.33) !important',
    },
    '.cm-cursor, .cm-dropCursor': {
      borderLeftColor: '#ff8a5e',
    },
    '.cm-placeholder': {
      color: '#525252',
    },
    '.cm-matchingBracket': {
      backgroundColor: 'rgba(255, 108, 55, 0.18)',
      outline: '1px solid rgba(255, 138, 94, 0.4)',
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
      backgroundColor: '#242424',
      border: '1px solid #3d3d3d',
      borderRadius: '6px',
      color: '#e9e9e9',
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
      color: '#f6f6f6',
      fontFamily:
        'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
    },
    '.cm-senda-tooltip-badge': {
      fontSize: '10px',
      padding: '1px 6px',
      borderRadius: '9999px',
      backgroundColor: '#2f2f2f',
      border: '1px solid #3d3d3d',
      color: '#ffa884',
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
      color: '#b8b8b8',
      wordBreak: 'break-all',
    },
    '.cm-senda-tooltip-layers': {
      marginTop: '6px',
      paddingTop: '6px',
      borderTop: '1px solid #2f2f2f',
      fontSize: '11px',
      color: '#9a9a9a',
    },
    '.cm-tooltip-autocomplete': {
      backgroundColor: '#242424',
      border: '1px solid #3d3d3d',
    },
    '.cm-tooltip-autocomplete ul li': {
      padding: '4px 8px',
      color: '#b8b8b8',
    },
    '.cm-tooltip-autocomplete ul li[aria-selected]': {
      backgroundColor: '#ed5620',
      color: '#ffffff',
    },
    '.cm-completionDetail': {
      marginLeft: '8px',
      fontSize: '11px',
      opacity: '0.8',
    },
    '.cm-panels': {
      backgroundColor: '#242424',
      color: '#e9e9e9',
      borderColor: '#2f2f2f',
    },
    '.cm-panel.cm-search': {
      padding: '6px 10px',
    },
    '.cm-panel.cm-search input, .cm-panel.cm-search button': {
      backgroundColor: '#1c1c1c',
      color: '#e9e9e9',
      border: '1px solid #3d3d3d',
      borderRadius: '4px',
      fontSize: '11px',
      padding: '2px 6px',
    },
    '.cm-panel.cm-search button:hover': {
      backgroundColor: '#2f2f2f',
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
