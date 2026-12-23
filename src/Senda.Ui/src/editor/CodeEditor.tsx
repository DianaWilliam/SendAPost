import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { json } from '@codemirror/lang-json';
import { xml } from '@codemirror/lang-xml';
import { bracketMatching, indentOnInput } from '@codemirror/language';
import { search, searchKeymap } from '@codemirror/search';
import { Annotation, Compartment, EditorState, type Extension } from '@codemirror/state';
import {
  EditorView,
  highlightActiveLine,
  keymap,
  lineNumbers,
  placeholder as cmPlaceholder,
} from '@codemirror/view';
import { useEffect, useRef } from 'react';
import type { InspectedVariableDto } from '../ipc/types';
import { useSettingsStore } from '../state/settingsStore';
import { createSendaSearchPanel } from './createSearchPanel';
import { sendaEditorTheme, sendaHighlightStyle } from './sendaTheme';
import { createVariableExtension, setInspectedVariablesEffect } from './variableExtension';

export type CodeEditorLanguage = 'json' | 'xml' | 'text';

export interface CodeEditorProps {
  value: string;
  onChange?: (value: string) => void;
  language?: CodeEditorLanguage;
  readOnly?: boolean;
  documentKey?: string;
  variables?: ReadonlyMap<string, InspectedVariableDto>;
  enableVariables?: boolean;
  placeholder?: string;
  showLineNumbers?: boolean;
  minHeight?: string;
  className?: string;
  ariaLabel?: string;
}

const EMPTY_VARIABLES: ReadonlyMap<string, InspectedVariableDto> = new Map();
const externalSyncAnnotation = Annotation.define<boolean>();

function getLanguageExtension(language: CodeEditorLanguage): Extension {
  switch (language) {
    case 'json':
      return json();
    case 'xml':
      return xml();
    default:
      return [];
  }
}

export function CodeEditor({
  value,
  onChange,
  language = 'text',
  readOnly = false,
  documentKey = 'default',
  variables = EMPTY_VARIABLES,
  enableVariables = false,
  placeholder = '',
  showLineNumbers = true,
  minHeight = '220px',
  className = '',
  ariaLabel,
}: CodeEditorProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const prevDocumentKeyRef = useRef<string>(documentKey);

  const wordWrap = useSettingsStore((s) => s.settings.editor.wordWrap);
  const tabSize = useSettingsStore((s) => s.settings.editor.tabSize);

  const wordWrapRef = useRef(wordWrap);
  wordWrapRef.current = wordWrap;
  const tabSizeRef = useRef(tabSize);
  tabSizeRef.current = tabSize;

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const variablesRef = useRef(variables);
  variablesRef.current = variables;

  const valueRef = useRef(value);
  valueRef.current = value;

  const languageRef = useRef(language);
  languageRef.current = language;

  const readOnlyRef = useRef(readOnly);
  readOnlyRef.current = readOnly;

  const placeholderRef = useRef(placeholder);
  placeholderRef.current = placeholder;

  const enableVariablesRef = useRef(enableVariables);
  enableVariablesRef.current = enableVariables;

  const showLineNumbersRef = useRef(showLineNumbers);
  showLineNumbersRef.current = showLineNumbers;

  const ariaLabelRef = useRef(ariaLabel);
  ariaLabelRef.current = ariaLabel;

  const compartmentsRef = useRef<{
    language: Compartment;
    readOnly: Compartment;
    placeholder: Compartment;
    variables: Compartment;
    lineNumbers: Compartment;
    ariaLabel: Compartment;
    wordWrap: Compartment;
    tabSize: Compartment;
  } | null>(null);

  if (!compartmentsRef.current) {
    compartmentsRef.current = {
      language: new Compartment(),
      readOnly: new Compartment(),
      placeholder: new Compartment(),
      variables: new Compartment(),
      lineNumbers: new Compartment(),
      ariaLabel: new Compartment(),
      wordWrap: new Compartment(),
      tabSize: new Compartment(),
    };
  }

  const createState = (docText: string): EditorState => {
    const comp = compartmentsRef.current!;
    const extensions: Extension[] = [
      sendaEditorTheme,
      sendaHighlightStyle,
      comp.wordWrap.of(wordWrapRef.current ? EditorView.lineWrapping : []),
      comp.tabSize.of(EditorState.tabSize.of(tabSizeRef.current)),
      bracketMatching(),
      indentOnInput(),
      search({ top: true, createPanel: createSendaSearchPanel }),
      history(),
      highlightActiveLine(),
      keymap.of([...defaultKeymap, ...historyKeymap, ...searchKeymap]),
      comp.language.of(getLanguageExtension(languageRef.current)),
      comp.readOnly.of(EditorState.readOnly.of(readOnlyRef.current)),
      comp.placeholder.of(placeholderRef.current ? cmPlaceholder(placeholderRef.current) : []),
      comp.lineNumbers.of(showLineNumbersRef.current ? lineNumbers() : []),
      comp.ariaLabel.of(
        ariaLabelRef.current
          ? EditorView.contentAttributes.of({ 'aria-label': ariaLabelRef.current })
          : [],
      ),
      comp.variables.of(
        enableVariablesRef.current ? createVariableExtension(variablesRef.current) : [],
      ),
      EditorView.updateListener.of((update) => {
        if (
          update.docChanged &&
          !readOnlyRef.current &&
          !update.transactions.every((tr) => tr.annotation(externalSyncAnnotation))
        ) {
          onChangeRef.current?.(update.state.doc.toString());
        }
      }),
    ];

    return EditorState.create({
      doc: docText,
      extensions,
    });
  };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) {
      return;
    }

    const view = new EditorView({
      state: createState(valueRef.current),
      parent: host,
    });

    viewRef.current = view;
    prevDocumentKeyRef.current = documentKey;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // Mount once; document switches and prop changes are synchronized below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || prevDocumentKeyRef.current === documentKey) {
      return;
    }

    prevDocumentKeyRef.current = documentKey;
    view.setState(createState(valueRef.current));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [documentKey]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) {
      return;
    }

    const currentDoc = view.state.doc.toString();
    if (currentDoc !== value) {
      view.dispatch({
        changes: { from: 0, to: currentDoc.length, insert: value },
        annotations: externalSyncAnnotation.of(true),
      });
    }
  }, [value, documentKey]);

  useEffect(() => {
    const view = viewRef.current;
    const comp = compartmentsRef.current;
    if (!view || !comp) {
      return;
    }

    view.dispatch({
      effects: comp.language.reconfigure(getLanguageExtension(language)),
    });
  }, [language]);

  useEffect(() => {
    const view = viewRef.current;
    const comp = compartmentsRef.current;
    if (!view || !comp) {
      return;
    }

    view.dispatch({
      effects: comp.readOnly.reconfigure(EditorState.readOnly.of(readOnly)),
    });
  }, [readOnly]);

  useEffect(() => {
    const view = viewRef.current;
    const comp = compartmentsRef.current;
    if (!view || !comp) {
      return;
    }

    view.dispatch({
      effects: comp.placeholder.reconfigure(placeholder ? cmPlaceholder(placeholder) : []),
    });
  }, [placeholder]);

  useEffect(() => {
    const view = viewRef.current;
    const comp = compartmentsRef.current;
    if (!view || !comp) {
      return;
    }

    view.dispatch({
      effects: comp.lineNumbers.reconfigure(showLineNumbers ? lineNumbers() : []),
    });
  }, [showLineNumbers]);

  useEffect(() => {
    const view = viewRef.current;
    const comp = compartmentsRef.current;
    if (!view || !comp) {
      return;
    }

    view.dispatch({
      effects: comp.ariaLabel.reconfigure(
        ariaLabel ? EditorView.contentAttributes.of({ 'aria-label': ariaLabel }) : [],
      ),
    });
  }, [ariaLabel]);

  useEffect(() => {
    const view = viewRef.current;
    const comp = compartmentsRef.current;
    if (!view || !comp) {
      return;
    }

    view.dispatch({
      effects: comp.variables.reconfigure(
        enableVariables ? createVariableExtension(variablesRef.current) : [],
      ),
    });
  }, [enableVariables]);

  useEffect(() => {
    const view = viewRef.current;
    const comp = compartmentsRef.current;
    if (!view || !comp) {
      return;
    }

    view.dispatch({
      effects: comp.wordWrap.reconfigure(wordWrap ? EditorView.lineWrapping : []),
    });
  }, [wordWrap]);

  useEffect(() => {
    const view = viewRef.current;
    const comp = compartmentsRef.current;
    if (!view || !comp) {
      return;
    }

    view.dispatch({
      effects: comp.tabSize.reconfigure(EditorState.tabSize.of(tabSize)),
    });
  }, [tabSize]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || !enableVariables) {
      return;
    }

    view.dispatch({
      effects: setInspectedVariablesEffect.of(variables),
    });
  }, [variables, enableVariables]);

  return (
    <div
      ref={hostRef}
      style={{ minHeight }}
      className={`isolate overflow-hidden rounded-lg border border-slate-800 bg-slate-950 focus-within:border-blue-500/70 [&_.cm-editor]:h-full [&_.cm-editor]:min-h-[inherit] ${className}`}
    />
  );
}
