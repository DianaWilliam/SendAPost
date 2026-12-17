import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { Annotation, Compartment, EditorState } from '@codemirror/state';
import {
  EditorView,
  keymap,
  placeholder as cmPlaceholder,
} from '@codemirror/view';
import { useEffect, useRef } from 'react';
import type { InspectedVariableDto } from '../ipc/types';
import { sendaEditorTheme } from './sendaTheme';
import { createSingleLineExtension } from './singleLineExtension';
import {
  createVariableExtension,
  setInspectedVariablesEffect,
} from './variableExtension';

export interface TemplateInputProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  variables?: ReadonlyMap<string, InspectedVariableDto>;
  documentKey?: string;
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
}

const EMPTY_VARIABLES: ReadonlyMap<string, InspectedVariableDto> = new Map();
const externalSyncAnnotation = Annotation.define<boolean>();

const singleLineLayoutTheme = EditorView.theme({
  '&': {
    backgroundColor: 'transparent',
    width: '100%',
  },
  '.cm-scroller': {
    overflowX: 'auto',
    overflowY: 'hidden',
    lineHeight: '1.4',
    scrollbarWidth: 'none',
  },
  '.cm-scroller::-webkit-scrollbar': {
    display: 'none',
  },
  '.cm-content': {
    padding: '0',
    whiteSpace: 'pre',
  },
  '.cm-line': {
    padding: '0',
  },
});

export function TemplateInput({
  value,
  onChange,
  onSubmit,
  variables = EMPTY_VARIABLES,
  documentKey = 'default',
  placeholder = '',
  className = '',
  ariaLabel,
}: TemplateInputProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const prevDocumentKeyRef = useRef<string>(documentKey);

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const onSubmitRef = useRef(onSubmit);
  onSubmitRef.current = onSubmit;

  const variablesRef = useRef(variables);
  variablesRef.current = variables;

  const valueRef = useRef(value);
  valueRef.current = value;

  const placeholderRef = useRef(placeholder);
  placeholderRef.current = placeholder;

  const ariaLabelRef = useRef(ariaLabel);
  ariaLabelRef.current = ariaLabel;

  const compartmentsRef = useRef<{
    placeholder: Compartment;
    ariaLabel: Compartment;
  } | null>(null);

  if (!compartmentsRef.current) {
    compartmentsRef.current = {
      placeholder: new Compartment(),
      ariaLabel: new Compartment(),
    };
  }

  const createState = (docText: string): EditorState => {
    const comp = compartmentsRef.current!;
    return EditorState.create({
      doc: docText,
      extensions: [
        sendaEditorTheme,
        singleLineLayoutTheme,
        history(),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        createSingleLineExtension(onSubmitRef),
        createVariableExtension(variablesRef.current),
        comp.placeholder.of(placeholderRef.current ? cmPlaceholder(placeholderRef.current) : []),
        comp.ariaLabel.of(
          ariaLabelRef.current
            ? EditorView.contentAttributes.of({ 'aria-label': ariaLabelRef.current })
            : [],
        ),
        EditorView.updateListener.of((update) => {
          if (
            update.docChanged &&
            !update.transactions.every((tr) => tr.annotation(externalSyncAnnotation))
          ) {
            onChangeRef.current(update.state.doc.toString());
          }
        }),
      ],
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
      effects: comp.ariaLabel.reconfigure(
        ariaLabel ? EditorView.contentAttributes.of({ 'aria-label': ariaLabel }) : [],
      ),
    });
  }, [ariaLabel]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) {
      return;
    }

    view.dispatch({
      effects: setInspectedVariablesEffect.of(variables),
    });
  }, [variables]);

  return (
    <div
      ref={hostRef}
      className={`min-w-0 rounded-md border border-slate-700 bg-slate-950 px-3 py-1.5 focus-within:border-blue-500 ${className}`}
    />
  );
}
