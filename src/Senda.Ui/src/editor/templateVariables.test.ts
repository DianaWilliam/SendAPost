import { describe, expect, it } from 'vitest';
import type { InspectVariablesResultDto } from '../ipc/types';
import {
  buildInspectedVariableMap,
  findDynamicVariableDescriptor,
  findTemplateVariableMatches,
  findVariableAutocompleteContext,
  isDynamicVariableToken,
} from './templateVariables';

describe('templateVariables', () => {
  it('finds multiple tokens on the same line and trims inner whitespace', () => {
    const text = 'https://{{ baseUrl }}/api/{{apiVersion}}/users/{{userId}}';
    const matches = findTemplateVariableMatches(text);

    expect(matches).toEqual([
      { from: 8, to: 21, key: 'baseUrl', raw: '{{ baseUrl }}' },
      { from: 26, to: 40, key: 'apiVersion', raw: '{{apiVersion}}' },
      { from: 47, to: 57, key: 'userId', raw: '{{userId}}' },
    ]);
  });

  it('ignores unclosed braces across line breaks and whitespace-only tokens', () => {
    const text = [
      '{"broken": "{{unclosed',
      '  "blank": "{{   }}",',
      '  "valid": "{{apiToken}}"',
      '}',
    ].join('\n');

    const matches = findTemplateVariableMatches(text);
    expect(matches).toHaveLength(1);
    expect(matches[0]?.key).toBe('apiToken');
    expect(matches[0]?.raw).toBe('{{apiToken}}');
  });

  it('builds a lookup map keyed by variable name', () => {
    const inspected: InspectVariablesResultDto = {
      activeEnvironmentId: 'env-dev',
      variables: [
        {
          key: 'baseUrl',
          effectiveLayer: 'Environment',
          isSecret: false,
          previewValue: 'https://api.dev.senda.local',
          layers: [
            { layer: 'Environment', isSecret: false, previewValue: 'https://api.dev.senda.local' },
          ],
        },
        {
          key: 'apiToken',
          effectiveLayer: 'Environment',
          isSecret: true,
          previewValue: '••••••',
          layers: [{ layer: 'Environment', isSecret: true, previewValue: '••••••' }],
        },
      ],
    };

    const map = buildInspectedVariableMap(inspected);
    expect(map.size).toBe(2);
    expect(map.get('baseUrl')?.previewValue).toBe('https://api.dev.senda.local');
    expect(map.get('apiToken')?.isSecret).toBe(true);
    expect(buildInspectedVariableMap(null).size).toBe(0);
  });

  it('detects open {{ autocomplete context on the current line only', () => {
    expect(findVariableAutocompleteContext('https://{{')).toEqual({
      fromOffset: 8,
      query: '',
    });

    expect(findVariableAutocompleteContext('Bearer {{ apiT')).toEqual({
      fromOffset: 7,
      query: 'apiT',
    });

    expect(findVariableAutocompleteContext('{{baseUrl}}/{{ver')).toEqual({
      fromOffset: 12,
      query: 'ver',
    });

    expect(findVariableAutocompleteContext('{{baseUrl}}/users')).toBeNull();
    expect(findVariableAutocompleteContext('{{baseUrl\n/users')).toBeNull();
    expect(findVariableAutocompleteContext('no braces here')).toBeNull();
  });

  it('recognizes built-in dynamic variable tokens and rejects unknown ones', () => {
    expect(isDynamicVariableToken('$guid')).toBe(true);
    expect(isDynamicVariableToken('$uuid')).toBe(true);
    expect(isDynamicVariableToken('$timestamp')).toBe(true);
    expect(isDynamicVariableToken('$timestampMs')).toBe(true);
    expect(isDynamicVariableToken('$isoTimestamp')).toBe(true);
    expect(isDynamicVariableToken('$randomInt')).toBe(true);
    expect(isDynamicVariableToken('$randomInt(10, 99)')).toBe(true);
    expect(isDynamicVariableToken('$randomHex')).toBe(true);
    expect(isDynamicVariableToken('$randomHex(32)')).toBe(true);
    expect(isDynamicVariableToken('$randomEmail')).toBe(true);
    expect(isDynamicVariableToken('$randomBool')).toBe(true);

    expect(isDynamicVariableToken('$unknown')).toBe(false);
    expect(isDynamicVariableToken('baseUrl')).toBe(false);
    expect(findDynamicVariableDescriptor('$randomInt(1,5)')?.token).toBe('$randomInt');
    expect(findDynamicVariableDescriptor('$randomHex(8)')?.token).toBe('$randomHex');
    expect(findDynamicVariableDescriptor('$nope')).toBeNull();
  });
});
