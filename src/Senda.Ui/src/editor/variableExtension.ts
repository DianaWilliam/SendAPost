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
  hoverTooltip,
  tooltips,
  type Tooltip,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view';
import type { InspectedVariableDto } from '../ipc/types';
import {
  findTemplateVariableMatches,
  findVariableAutocompleteContext,
} from './templateVariables';

export interface ValueSuggestionItem {
  value: string;
  description?: string;
}

export const setInspectedVariablesEffect =
  StateEffect.define<ReadonlyMap<string, InspectedVariableDto>>();

export const setValueSuggestionsEffect =
  StateEffect.define<ReadonlyArray<ValueSuggestionItem>>();

export const inspectedVariablesField = StateField.define<ReadonlyMap<string, InspectedVariableDto>>({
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
const secretVarMark = Decoration.mark({ class: 'cm-senda-var-secret' });
const unresolvedVarMark = Decoration.mark({ class: 'cm-senda-var-unresolved' });

function buildVariableDecorations(view: EditorView): DecorationSet {
  const variables = view.state.field(inspectedVariablesField);
  const builder = new RangeSetBuilder<Decoration>();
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
        const entry = variables.get(match.key);
        const deco = !entry
          ? unresolvedVarMark
          : entry.isSecret
            ? secretVarMark
            : resolvedVarMark;
        builder.add(line.from + match.from, line.from + match.to, deco);
      }
    }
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
      const variablesChanged = update.transactions.some((tr) =>
        tr.effects.some((effect) => effect.is(setInspectedVariablesEffect)),
      );

      if (update.docChanged || update.viewportChanged || variablesChanged) {
        this.decorations = buildVariableDecorations(update.view);
      }
    }
  },
  {
    decorations: (plugin) => plugin.decorations,
  },
);

const variableHoverTooltip = hoverTooltip((view, pos): Tooltip | null => {
  const line = view.state.doc.lineAt(pos);
  const offsetInLine = pos - line.from;
  const matches = findTemplateVariableMatches(line.text);
  const hit = matches.find((item) => offsetInLine >= item.from && offsetInLine <= item.to);

  if (!hit) {
    return null;
  }

  const variables = view.state.field(inspectedVariablesField);
  const inspected = variables.get(hit.key);

  return {
    pos: line.from + hit.from,
    end: line.from + hit.to,
    above: true,
    create() {
      const dom = document.createElement('div');
      dom.className = 'cm-senda-tooltip';

      const header = document.createElement('div');
      header.className = 'cm-senda-tooltip-header';

      const keyEl = document.createElement('span');
      keyEl.className = 'cm-senda-tooltip-key';
      keyEl.textContent = `{{${hit.key}}}`;
      header.appendChild(keyEl);

      const badge = document.createElement('span');
      if (inspected) {
        badge.className = 'cm-senda-tooltip-badge';
        badge.textContent = inspected.isSecret
          ? `${inspected.effectiveLayer} · secret`
          : inspected.effectiveLayer;
      } else {
        badge.className = 'cm-senda-tooltip-badge-warn';
        badge.textContent = 'Unresolved';
      }
      header.appendChild(badge);
      dom.appendChild(header);

      const valueEl = document.createElement('div');
      valueEl.className = 'cm-senda-tooltip-value';
      if (!inspected) {
        valueEl.textContent = 'Unresolved variable in active scope chain.';
      } else if (inspected.isSecret) {
        valueEl.textContent = inspected.previewValue || '••••••';
      } else {
        valueEl.textContent = inspected.previewValue || '(empty string)';
      }
      dom.appendChild(valueEl);

      if (inspected && inspected.layers.length > 1) {
        const layersEl = document.createElement('div');
        layersEl.className = 'cm-senda-tooltip-layers';
        const overridden = inspected.layers
          .filter((entry) => entry.layer !== inspected.effectiveLayer)
          .map((entry) => `${entry.layer}: ${entry.isSecret ? '••••••' : entry.previewValue || '(empty)'}`);
        if (overridden.length > 0) {
          layersEl.textContent = `Overrides: ${overridden.join(' | ')}`;
          dom.appendChild(layersEl);
        }
      }

      return { dom };
    },
  };
});

function getLayerBoost(layer: string): number {
  switch (layer) {
    case 'Runtime':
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
  if (variables.size === 0) {
    return null;
  }

  const from = line.from + autocompleteCtx.fromOffset;
  const textAfter = line.text.slice(context.pos - line.from);
  const to = textAfter.startsWith('}}') ? context.pos + 2 : context.pos;

  const options: Completion[] = Array.from(variables.values()).map((item) => ({
    label: `{{${item.key}}}`,
    detail: item.effectiveLayer,
    info: item.isSecret ? '•••••• (secret)' : item.previewValue || '(empty)',
    type: 'variable',
    apply: `{{${item.key}}}`,
    boost: getLayerBoost(item.effectiveLayer),
  }));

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
  // Variable interpolation always takes priority when inside `{{`.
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

export function createVariableExtension(
  initialVariables: ReadonlyMap<string, InspectedVariableDto>,
  initialValueSuggestions: ReadonlyArray<ValueSuggestionItem> = [],
): Extension {
  return [
    inspectedVariablesField.init(() => initialVariables),
    valueSuggestionsField.init(() => initialValueSuggestions),
    tooltips({
      position: 'fixed',
      parent: typeof document !== 'undefined' ? document.body : undefined,
    }),
    variableHighlightPlugin,
    variableHoverTooltip,
    autocompletion({
      override: [variableCompletionSource, valueSuggestionCompletionSource],
      activateOnTyping: true,
    }),
  ];
}
