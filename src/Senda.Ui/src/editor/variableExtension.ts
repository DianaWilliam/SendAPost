import {
  autocompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete';
import { RangeSetBuilder, StateEffect, StateField, type Extension } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view';
import type { InspectedVariableDto, KeyValueEntryDto } from '../ipc/types';
import {
  DYNAMIC_VARIABLES,
  findPathParamMatches,
  findTemplateVariableMatches,
  findVariableAutocompleteContext,
  isDynamicVariableToken,
} from './templateVariables';
import { useVariableHoverStore } from './variableHoverStore';

export interface ValueSuggestionItem {
  value: string;
  description?: string;
}

export const setInspectedVariablesEffect =
  StateEffect.define<ReadonlyMap<string, InspectedVariableDto>>();

export const setPathParamsEffect = StateEffect.define<ReadonlyMap<string, KeyValueEntryDto>>();

export const setValueSuggestionsEffect = StateEffect.define<ReadonlyArray<ValueSuggestionItem>>();

export const inspectedVariablesField = StateField.define<ReadonlyMap<string, InspectedVariableDto>>(
  {
    create() {
      return new Map();
    },
    update(value, tr) {
      for (const effect of tr.effects) {
        if (effect.is(setInspectedVariablesEffect)) {
          return effect.value;
        }
      }
      return value;
    },
  },
);

export const pathParamsField = StateField.define<ReadonlyMap<string, KeyValueEntryDto>>({
  create() {
    return new Map();
  },
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setPathParamsEffect)) {
        return effect.value;
      }
    }
    return value;
  },
});

export const pathParamsEnabledField = StateField.define<boolean>({
  create() {
    return false;
  },
  update(value) {
    return value;
  },
});

export const valueSuggestionsField = StateField.define<ReadonlyArray<ValueSuggestionItem>>({
  create() {
    return [];
  },
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setValueSuggestionsEffect)) {
        return effect.value;
      }
    }
    return value;
  },
});

const resolvedVarMark = Decoration.mark({ class: 'cm-senda-var-resolved' });
const dynamicVarMark = Decoration.mark({ class: 'cm-senda-var-dynamic' });
const requestVarMark = Decoration.mark({ class: 'cm-senda-var-request' });
const secretVarMark = Decoration.mark({ class: 'cm-senda-var-secret' });
const unresolvedVarMark = Decoration.mark({ class: 'cm-senda-var-unresolved' });
const resolvedPathParamMark = Decoration.mark({ class: 'cm-senda-path-param' });
const unresolvedPathParamMark = Decoration.mark({ class: 'cm-senda-path-param-unresolved' });

interface DecoRange {
  from: number;
  to: number;
  deco: Decoration;
}

function buildVariableDecorations(view: EditorView): DecorationSet {
  const variables = view.state.field(inspectedVariablesField);
  const enablePathParams = view.state.field(pathParamsEnabledField);
  const pathParams = view.state.field(pathParamsField);
  const ranges: DecoRange[] = [];
  const seenLineStarts = new Set<number>();

  for (const { from, to } of view.visibleRanges) {
    const firstLine = view.state.doc.lineAt(from);
    const lastLine = view.state.doc.lineAt(to);

    for (let lineNumber = firstLine.number; lineNumber <= lastLine.number; lineNumber++) {
      const line = view.state.doc.line(lineNumber);
      if (seenLineStarts.has(line.from)) {
        continue;
      }
      seenLineStarts.add(line.from);

      const matches = findTemplateVariableMatches(line.text);
      for (const match of matches) {
        if (isDynamicVariableToken(match.key)) {
          ranges.push({
            from: line.from + match.from,
            to: line.from + match.to,
            deco: dynamicVarMark,
          });
          continue;
        }

        const entry = variables.get(match.key);
        const deco = !entry
          ? unresolvedVarMark
          : entry.isSecret
            ? secretVarMark
            : entry.effectiveLayer === 'Request'
              ? requestVarMark
              : resolvedVarMark;
        ranges.push({ from: line.from + match.from, to: line.from + match.to, deco });
      }

      if (enablePathParams) {
        const pathMatches = findPathParamMatches(line.text);
        for (const match of pathMatches) {
          const entry = pathParams.get(match.name);
          const hasValue = Boolean(entry && entry.enabled !== false && entry.value.length > 0);
          ranges.push({
            from: line.from + match.from,
            to: line.from + match.to,
            deco: hasValue ? resolvedPathParamMark : unresolvedPathParamMark,
          });
        }
      }
    }
  }

  ranges.sort((a, b) => a.from - b.from || a.to - b.to);
  const builder = new RangeSetBuilder<Decoration>();
  let lastEnd = -1;
  for (const r of ranges) {
    if (r.from < lastEnd) {
      continue;
    }
    builder.add(r.from, r.to, r.deco);
    lastEnd = r.to;
  }

  return builder.finish();
}

const variableHighlightPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = buildVariableDecorations(view);
    }

    update(update: ViewUpdate) {
      const effectsChanged = update.transactions.some((tr) =>
        tr.effects.some(
          (effect) => effect.is(setInspectedVariablesEffect) || effect.is(setPathParamsEffect),
        ),
      );

      if (update.docChanged || update.viewportChanged || effectsChanged) {
        this.decorations = buildVariableDecorations(update.view);
      }
    }
  },
  {
    decorations: (plugin) => plugin.decorations,
  },
);

function isPointInsideRect(
  x: number,
  y: number,
  rect: { left: number; right: number; top: number; bottom: number },
): boolean {
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
}

const interactiveHoverHandlers = EditorView.domEventHandlers({
  mousemove(event, view) {
    const pos = view.posAtCoords({ x: event.clientX, y: event.clientY }, false);
    if (pos === null) {
      useVariableHoverStore.getState().scheduleClose();
      return false;
    }

    const line = view.state.doc.lineAt(pos);
    const offsetInLine = pos - line.from;

    const varMatches = findTemplateVariableMatches(line.text);
    const varHit = varMatches.find((item) => offsetInLine >= item.from && offsetInLine <= item.to);
    if (varHit) {
      const fromCoords = view.coordsAtPos(line.from + varHit.from);
      const toCoords = view.coordsAtPos(line.from + varHit.to);
      if (fromCoords) {
        const anchorRect = {
          left: fromCoords.left,
          right: toCoords?.right ?? fromCoords.right,
          top: Math.min(fromCoords.top, toCoords?.top ?? fromCoords.top),
          bottom: Math.max(fromCoords.bottom, toCoords?.bottom ?? fromCoords.bottom),
        };
        if (isPointInsideRect(event.clientX, event.clientY, anchorRect)) {
          useVariableHoverStore.getState().openHover({
            kind: 'variable',
            key: varHit.key,
            anchorRect,
          });
          return false;
        }
      }
    }

    if (view.state.field(pathParamsEnabledField)) {
      const pathMatches = findPathParamMatches(line.text);
      const pathHit = pathMatches.find(
        (item) => offsetInLine >= item.from && offsetInLine <= item.to,
      );
      if (pathHit) {
        const fromCoords = view.coordsAtPos(line.from + pathHit.from);
        const toCoords = view.coordsAtPos(line.from + pathHit.to);
        if (fromCoords) {
          const anchorRect = {
            left: fromCoords.left,
            right: toCoords?.right ?? fromCoords.right,
            top: Math.min(fromCoords.top, toCoords?.top ?? fromCoords.top),
            bottom: Math.max(fromCoords.bottom, toCoords?.bottom ?? fromCoords.bottom),
          };
          if (isPointInsideRect(event.clientX, event.clientY, anchorRect)) {
            useVariableHoverStore.getState().openHover({
              kind: 'pathParam',
              key: pathHit.name,
              anchorRect,
            });
            return false;
          }
        }
      }
    }

    useVariableHoverStore.getState().scheduleClose();
    return false;
  },
  mouseleave() {
    useVariableHoverStore.getState().scheduleClose();
    return false;
  },
});

function getLayerBoost(layer: string): number {
  switch (layer) {
    case 'Runtime':
      return 5;
    case 'Request':
      return 4;
    case 'Environment':
      return 3;
    case 'Workspace':
      return 2;
    default:
      return 1;
  }
}

function variableCompletionSource(context: CompletionContext): CompletionResult | null {
  const line = context.state.doc.lineAt(context.pos);
  const textBefore = line.text.slice(0, context.pos - line.from);
  const autocompleteCtx = findVariableAutocompleteContext(textBefore);
  if (!autocompleteCtx) {
    return null;
  }

  const variables = context.state.field(inspectedVariablesField);
  const from = line.from + autocompleteCtx.fromOffset;
  const textAfter = line.text.slice(context.pos - line.from);
  const to = textAfter.startsWith('}}') ? context.pos + 2 : context.pos;

  const variableOptions: Completion[] = Array.from(variables.values()).map((item) => ({
    label: `{{${item.key}}}`,
    detail: item.effectiveLayer,
    info: item.isSecret ? '•••••• (secret)' : item.previewValue || '(empty)',
    type: 'variable',
    apply: `{{${item.key}}}`,
    boost: getLayerBoost(item.effectiveLayer),
  }));

  const dynamicOptions: Completion[] = DYNAMIC_VARIABLES.map((item) => ({
    label: item.label,
    detail: 'Dynamic',
    info: `${item.description} (e.g. ${item.example})`,
    type: 'function',
    apply: item.label,
    boost: 0,
  }));

  const options = [...variableOptions, ...dynamicOptions];
  if (options.length === 0) {
    return null;
  }

  return {
    from,
    to,
    options,
    filter: true,
  };
}

function valueSuggestionCompletionSource(context: CompletionContext): CompletionResult | null {
  const line = context.state.doc.lineAt(context.pos);
  const textBefore = line.text.slice(0, context.pos - line.from);
  if (findVariableAutocompleteContext(textBefore)) {
    return null;
  }

  const suggestions = context.state.field(valueSuggestionsField);
  if (suggestions.length === 0) {
    return null;
  }

  if (!context.explicit && line.text.length === 0) {
    return null;
  }

  const options: Completion[] = suggestions.map((item) => ({
    label: item.value,
    info: item.description,
    type: 'text',
    apply: item.value,
  }));

  return {
    from: line.from,
    to: line.to,
    options,
    filter: true,
  };
}

export interface VariableExtensionOptions {
  enablePathParams?: boolean;
  initialPathParams?: ReadonlyMap<string, KeyValueEntryDto>;
}

const EMPTY_PATH_PARAMS: ReadonlyMap<string, KeyValueEntryDto> = new Map();

export function createVariableExtension(
  initialVariables: ReadonlyMap<string, InspectedVariableDto>,
  initialValueSuggestions: ReadonlyArray<ValueSuggestionItem> = [],
  options?: VariableExtensionOptions,
): Extension {
  return [
    inspectedVariablesField.init(() => initialVariables),
    pathParamsEnabledField.init(() => Boolean(options?.enablePathParams)),
    pathParamsField.init(() => options?.initialPathParams ?? EMPTY_PATH_PARAMS),
    valueSuggestionsField.init(() => initialValueSuggestions),
    variableHighlightPlugin,
    interactiveHoverHandlers,
    autocompletion({
      override: [variableCompletionSource, valueSuggestionCompletionSource],
      activateOnTyping: true,
    }),
  ];
}
