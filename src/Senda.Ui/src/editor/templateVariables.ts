import type {
  InspectVariablesResultDto,
  InspectedVariableDto,
  VariableItemDto,
} from '../ipc/types';
export { findPathParamMatches, type PathParamMatch } from '../utils/pathParams';

export const TEMPLATE_VARIABLE_REGEX = /\{\{[ \t]*([^{}\r\n]+?)[ \t]*\}\}/g;

export interface TemplateVariableMatch {
  from: number;
  to: number;
  key: string;
  raw: string;
}

export interface VariableAutocompleteContext {
  fromOffset: number;
  query: string;
}

export interface DynamicVariableDescriptor {
  token: string;
  label: string;
  description: string;
  example: string;
}

export const DYNAMIC_VARIABLES: readonly DynamicVariableDescriptor[] = [
  {
    token: '$guid',
    label: '{{$guid}}',
    description: 'Random lowercase GUID (v4)',
    example: '550e8400-e29b-41d4-a716-446655440000',
  },
  {
    token: '$uuid',
    label: '{{$uuid}}',
    description: 'Random lowercase UUID (v4)',
    example: '550e8400-e29b-41d4-a716-446655440000',
  },
  {
    token: '$timestamp',
    label: '{{$timestamp}}',
    description: 'Current Unix epoch in seconds',
    example: '1734876983',
  },
  {
    token: '$timestampMs',
    label: '{{$timestampMs}}',
    description: 'Current Unix epoch in milliseconds',
    example: '1734876983123',
  },
  {
    token: '$isoTimestamp',
    label: '{{$isoTimestamp}}',
    description: 'Current UTC timestamp in ISO-8601 (O) format',
    example: '2026-12-22T14:16:23.0000000+00:00',
  },
  {
    token: '$randomInt',
    label: '{{$randomInt}}',
    description: 'Random integer in [0, 1000] or $randomInt(min,max)',
    example: '427',
  },
  {
    token: '$randomHex',
    label: '{{$randomHex}}',
    description: 'Random lowercase hex string (16 chars) or $randomHex(length)',
    example: 'a3f90c12d84b7e01',
  },
  {
    token: '$randomEmail',
    label: '{{$randomEmail}}',
    description: 'Random synthetic email address',
    example: 'user-a3f90c12@example.test',
  },
  {
    token: '$randomBool',
    label: '{{$randomBool}}',
    description: 'Random boolean literal (true or false)',
    example: 'true',
  },
];

const EXACT_DYNAMIC_MAP = new Map<string, DynamicVariableDescriptor>(
  DYNAMIC_VARIABLES.map((d) => [d.token, d]),
);

const RANDOM_INT_ARGS_REGEX = /^\$randomInt\(\s*-?\d+\s*,\s*-?\d+\s*\)$/;
const RANDOM_HEX_ARGS_REGEX = /^\$randomHex\(\s*-?\d+\s*\)$/;

export function findDynamicVariableDescriptor(key: string): DynamicVariableDescriptor | null {
  const trimmed = key.trim();
  if (!trimmed.startsWith('$')) {
    return null;
  }

  const exact = EXACT_DYNAMIC_MAP.get(trimmed);
  if (exact) {
    return exact;
  }

  if (RANDOM_INT_ARGS_REGEX.test(trimmed)) {
    return EXACT_DYNAMIC_MAP.get('$randomInt') ?? null;
  }

  if (RANDOM_HEX_ARGS_REGEX.test(trimmed)) {
    return EXACT_DYNAMIC_MAP.get('$randomHex') ?? null;
  }

  return null;
}

export function isDynamicVariableToken(key: string): boolean {
  return findDynamicVariableDescriptor(key) !== null;
}

export function findTemplateVariableMatches(text: string): TemplateVariableMatch[] {
  if (!text || !text.includes('{{')) {
    return [];
  }

  const matches: TemplateVariableMatch[] = [];
  const regex = new RegExp(TEMPLATE_VARIABLE_REGEX.source, 'g');

  for (const match of text.matchAll(regex)) {
    const key = match[1].trim();
    if (!key || match.index === undefined) {
      continue;
    }

    matches.push({
      from: match.index,
      to: match.index + match[0].length,
      key,
      raw: match[0],
    });
  }

  return matches;
}

export function buildInspectedVariableMap(
  inspected: InspectVariablesResultDto | null | undefined,
): ReadonlyMap<string, InspectedVariableDto> {
  const map = new Map<string, InspectedVariableDto>();
  if (!inspected?.variables) {
    return map;
  }

  for (const variable of inspected.variables) {
    if (variable.key) {
      map.set(variable.key, variable);
    }
  }

  return map;
}

export function mergeRequestVariablesIntoMap(
  inspected: InspectVariablesResultDto | null | undefined,
  requestVariables: readonly VariableItemDto[] | undefined,
): ReadonlyMap<string, InspectedVariableDto> {
  const map = new Map<string, InspectedVariableDto>(buildInspectedVariableMap(inspected));
  if (!requestVariables || requestVariables.length === 0) {
    return map;
  }

  for (const item of requestVariables) {
    const key = item.key?.trim();
    if (!key || item.enabled === false) {
      continue;
    }

    const rawVal = item.value ?? '';
    const existing = map.get(key);
    const requestLayerEntry = {
      layer: 'Request',
      isSecret: false,
      previewValue: rawVal,
    };

    if (!existing) {
      map.set(key, {
        key,
        effectiveLayer: 'Request',
        isSecret: false,
        previewValue: rawVal,
        layers: [requestLayerEntry],
      });
      continue;
    }

    // Precedence: Global < Workspace < Environment < Request < DataFile < Runtime.
    const layersWithoutRequest = existing.layers.filter((l) => l.layer !== 'Request');
    const nextLayers = [...layersWithoutRequest, requestLayerEntry];
    const runtimeWins =
      existing.effectiveLayer === 'Runtime' || existing.effectiveLayer === 'DataFile';

    map.set(key, {
      key,
      effectiveLayer: runtimeWins ? existing.effectiveLayer : 'Request',
      isSecret: runtimeWins ? existing.isSecret : false,
      previewValue: runtimeWins ? existing.previewValue : rawVal,
      layers: nextLayers,
    });
  }

  return map;
}

export function findVariableAutocompleteContext(
  textBeforeCursor: string,
): VariableAutocompleteContext | null {
  if (!textBeforeCursor) {
    return null;
  }

  const lastOpen = textBeforeCursor.lastIndexOf('{{');
  if (lastOpen === -1) {
    return null;
  }

  const afterOpen = textBeforeCursor.slice(lastOpen + 2);
  if (
    afterOpen.includes('}}') ||
    afterOpen.includes('{') ||
    afterOpen.includes('}') ||
    afterOpen.includes('\r') ||
    afterOpen.includes('\n')
  ) {
    return null;
  }

  return {
    fromOffset: lastOpen,
    query: afterOpen.trimStart(),
  };
}
