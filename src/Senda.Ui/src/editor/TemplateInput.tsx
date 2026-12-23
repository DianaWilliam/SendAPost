import { startCompletion } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { Annotation, Compartment, EditorState } from '@codemirror/state';
import { EditorView, keymap, placeholder as cmPlaceholder } from '@codemirror/view';
import { useEffect, useRef } from 'react';
import type { InspectedVariableDto, KeyValueEntryDto } from '../ipc/types';
import { sendaEditorTheme } from './sendaTheme';
import { createSingleLineExtension } from './singleLineExtension';
import {
  createVariableExtension,
  setInspectedVariablesEffect,
  setPathParamsEffect,
  setValueSuggestionsEffect,
  type ValueSuggestionItem,
} from './variableExtension';

export interface TemplateInputProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  onPasteText?: (pastedText: string) => boolean;
  variables?: ReadonlyMap<string, InspectedVariableDto>;
  enablePathParams?: boolean;
  pathParams?: ReadonlyMap<string, KeyValueEntryDto>;
  valueSuggestions?: ReadonlyArray<ValueSuggestionItem>;
  documentKey?: string;
  placeholder?: string;
  className?: string;
  variant?: 'default' | 'bare';
  ariaLabel?: string;
}

const EMPTY_VARIABLES: ReadonlyMap<string, InspectedVariableDto> = new Map();
const EMPTY_PATH_PARAMS: ReadonlyMap<string, KeyValueEntryDto> = new Map();
const EMPTY_VALUE_SUGGESTIONS: ReadonlyArray<ValueSuggestionItem> = [];
const externalSyncAnnotation = Annotation.define<boolean>();

const singleLineLayoutTheme = EditorView.theme({
  '&': {
    backgroundColor: 'transparent !important',
    width: '100%',
    maxWidth: '100%',
    minWidth: 0,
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
    padding: '0 !important',
    whiteSpace: 'pre',
    caretColor: 'var(--senda-accent-hover, #ff8a5e)',
  },
  '.cm-line': {
    padding: '0 !important',
  },
});

export function TemplateInput({
  value,
  onChange,
  onSubmit,
  onPasteText,
  variables = EMPTY_VARIABLES,
  enablePathParams = false,
  pathParams = EMPTY_PATH_PARAMS,
  valueSuggestions = EMPTY_VALUE_SUGGESTIONS,
  documentKey = 'default',
  placeholder = '',
  className = '',
  variant = 'default',
  ariaLabel,
}: TemplateInputProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const prevDocumentKeyRef = useRef<string>(documentKey);

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const onSubmitRef = useRef(onSubmit);
  onSubmitRef.current = onSubmit;

  const onPasteTextRef = useRef(onPasteText);
  onPasteTextRef.current = onPasteText;

  const variablesRef = useRef(variables);
  variablesRef.current = variables;

  const enablePathParamsRef = useRef(enablePathParams);
  enablePathParamsRef.current = enablePathParams;

  const pathParamsRef = useRef(pathParams);
  pathParamsRef.current = pathParams;

  const valueSuggestionsRef = useRef(valueSuggestions);
  valueSuggestionsRef.current = valueSuggestions;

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
        createVariableExtension(variablesRef.current, valueSuggestionsRef.current, {
          enablePathParams: enablePathParamsRef.current,
          initialPathParams: pathParamsRef.current,
        }),
        EditorView.domEventHandlers({
          paste(event) {
            if (!onPasteTextRef.current) {
              return false;
            }
            const text = event.clipboardData?.getData('text/plain') ?? '';
            if (text && onPasteTextRef.current(text)) {
              event.preventDefault();
              return true;
            }
            return false;
          },
          focus(_event, view) {
            if (valueSuggestionsRef.current.length > 0 && view.state.doc.length === 0) {
              requestAnimationFrame(() => startCompletion(view));
            }
            return false;
          },
        }),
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

  useEffect(() => {
    const view = viewRef.current;
    if (!view || !enablePathParams) {
      return;
    }

    view.dispatch({
      effects: setPathParamsEffect.of(pathParams),
    });
  }, [pathParams, enablePathParams]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) {
      return;
    }

    view.dispatch({
      effects: setValueSuggestionsEffect.of(valueSuggestions),
    });
  }, [valueSuggestions]);

  const variantClasses =
    variant === 'bare'
      ? 'border border-transparent bg-transparent px-1.5 py-1 focus-within:border-slate-700 focus-within:bg-slate-900'
      : 'border border-slate-700 bg-slate-950 px-3 focus-within:border-blue-500';

  return (
    <div
      ref={hostRef}
      className={`flex min-w-0 items-center overflow-hidden rounded ${variantClasses} ${className}`}
    />
  );
}
