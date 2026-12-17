import type { InspectVariablesResultDto, InspectedVariableDto } from '../ipc/types';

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

export function findTemplateVariableMatches(text: string): TemplateVariableMatch[] {
  if (!text || !text.includes('{{')) {
    return [];
  }

  const matches: TemplateVariableMatch[] = [];
  const regex = new RegExp(TEMPLATE_VARIABLE_REGEX.source, 'g');

  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const key = match[1].trim();
    if (!key) {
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
