import { describe, expect, it } from 'vitest';
import { formatBytes, formatDurationMs, tryPrettyFormatJson } from './formatters';

describe('formatters', () => {
  it('formats byte sizes cleanly', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(2 * 1024 * 1024)).toBe('2.0 MB');
  });

  it('formats durations cleanly', () => {
    expect(formatDurationMs(0.4)).toBe('< 1 ms');
    expect(formatDurationMs(148.9)).toBe('149 ms');
    expect(formatDurationMs(1450)).toBe('1.45 s');
  });

  it('pretty prints valid JSON under max limit and skips oversized or non-JSON text', () => {
    const valid = tryPrettyFormatJson('{"a":1,"b":[2,3]}');
    expect(valid.isJson).toBe(true);
    expect(valid.skippedLarge).toBe(false);
    expect(valid.formatted).toContain('\n  "a": 1');

    const plain = tryPrettyFormatJson('hello world');
    expect(plain.isJson).toBe(false);
    expect(plain.formatted).toBe('hello world');

    const large = tryPrettyFormatJson('{"a":1}', 3);
    expect(large.isJson).toBe(false);
    expect(large.skippedLarge).toBe(true);
  });
});
