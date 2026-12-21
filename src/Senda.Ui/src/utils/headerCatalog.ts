import type { KeyValueEntryDto, PersistedRequestDto } from '../ipc/types';

export interface HeaderValueSuggestion {
  value: string;
  description?: string;
}

export interface HeaderSuggestion {
  name: string;
  description: string;
  source: 'standard' | 'workspace';
  values: ReadonlyArray<HeaderValueSuggestion>;
}

const STANDARD_HEADERS: ReadonlyArray<HeaderSuggestion> = [
  {
    name: 'Accept',
    description: 'Media types the client can process.',
    source: 'standard',
    values: [
      { value: 'application/json', description: 'JSON response' },
      { value: '*/*', description: 'Any media type' },
      { value: 'text/plain', description: 'Plain text' },
      { value: 'text/html', description: 'HTML document' },
      { value: 'application/xml', description: 'XML response' },
      { value: 'application/octet-stream', description: 'Binary stream' },
    ],
  },
  {
    name: 'Accept-Charset',
    description: 'Preferred character encodings.',
    source: 'standard',
    values: [{ value: 'utf-8', description: 'UTF-8 encoding' }],
  },
  {
    name: 'Accept-Encoding',
    description: 'Supported content compression algorithms.',
    source: 'standard',
    values: [
      { value: 'gzip, deflate, br', description: 'Standard web compression' },
      { value: 'gzip', description: 'Gzip only' },
      { value: 'identity', description: 'No compression' },
    ],
  },
  {
    name: 'Accept-Language',
    description: 'Preferred natural languages.',
    source: 'standard',
    values: [
      { value: 'pt-BR,pt;q=0.9,en;q=0.8', description: 'Portuguese (Brazil)' },
      { value: 'en-US,en;q=0.9', description: 'English (US)' },
      { value: '*', description: 'Any language' },
    ],
  },
  {
    name: 'Authorization',
    description: 'Authentication credentials for the request.',
    source: 'standard',
    values: [
      { value: 'Bearer {{token}}', description: 'Bearer / JWT token' },
      { value: 'Basic ', description: 'Base64 Basic auth' },
      { value: 'ApiKey {{apiKey}}', description: 'API key scheme' },
    ],
  },
  {
    name: 'Cache-Control',
    description: 'Caching directives for requests and intermediaries.',
    source: 'standard',
    values: [
      { value: 'no-cache', description: 'Revalidate before using cache' },
      { value: 'no-store', description: 'Do not store response' },
      { value: 'max-age=0', description: 'Force fresh response' },
      { value: 'must-revalidate', description: 'Must revalidate stale entry' },
    ],
  },
  {
    name: 'Connection',
    description: 'Control whether the network connection stays open.',
    source: 'standard',
    values: [
      { value: 'keep-alive', description: 'Reuse TCP connection' },
      { value: 'close', description: 'Close after response' },
    ],
  },
  {
    name: 'Content-Encoding',
    description: 'Compression applied to the request body.',
    source: 'standard',
    values: [
      { value: 'gzip', description: 'Gzip compressed body' },
      { value: 'deflate', description: 'Deflate compressed body' },
      { value: 'br', description: 'Brotli compressed body' },
    ],
  },
  {
    name: 'Content-Type',
    description: 'Media type of the request body.',
    source: 'standard',
    values: [
      { value: 'application/json', description: 'JSON payload' },
      { value: 'application/json; charset=utf-8', description: 'UTF-8 JSON payload' },
      { value: 'application/x-www-form-urlencoded', description: 'URL-encoded form' },
      { value: 'multipart/form-data', description: 'Multipart upload' },
      { value: 'text/plain', description: 'Plain text payload' },
      { value: 'text/html', description: 'HTML payload' },
      { value: 'application/xml', description: 'XML payload' },
      { value: 'application/octet-stream', description: 'Binary payload' },
    ],
  },
  {
    name: 'Cookie',
    description: 'HTTP cookies sent to the server.',
    source: 'standard',
    values: [{ value: 'session={{sessionId}}', description: 'Session cookie' }],
  },
  {
    name: 'DNT',
    description: 'Do Not Track preference.',
    source: 'standard',
    values: [
      { value: '1', description: 'Prefer not to be tracked' },
      { value: '0', description: 'Allow tracking' },
    ],
  },
  {
    name: 'Expect',
    description: 'Expectations required by the client.',
    source: 'standard',
    values: [{ value: '100-continue', description: 'Wait before sending large body' }],
  },
  {
    name: 'Forwarded',
    description: 'Client and proxy information (RFC 7239).',
    source: 'standard',
    values: [],
  },
  {
    name: 'From',
    description: 'Email address of the requesting user.',
    source: 'standard',
    values: [],
  },
  {
    name: 'Host',
    description: 'Target host and optional port.',
    source: 'standard',
    values: [],
  },
  {
    name: 'Idempotency-Key',
    description: 'Unique key to make mutating requests idempotent.',
    source: 'standard',
    values: [{ value: '{{idempotencyKey}}', description: 'Variable key' }],
  },
  {
    name: 'If-Match',
    description: 'Conditional request based on matching ETag.',
    source: 'standard',
    values: [],
  },
  {
    name: 'If-Modified-Since',
    description: 'Conditional request based on last modified date.',
    source: 'standard',
    values: [],
  },
  {
    name: 'If-None-Match',
    description: 'Conditional GET using ETag for caching.',
    source: 'standard',
    values: [],
  },
  {
    name: 'If-Range',
    description: 'Conditional range request.',
    source: 'standard',
    values: [],
  },
  {
    name: 'If-Unmodified-Since',
    description: 'Execute only if resource was not modified.',
    source: 'standard',
    values: [],
  },
  {
    name: 'Origin',
    description: 'Origin initiating a CORS request.',
    source: 'standard',
    values: [],
  },
  {
    name: 'Pragma',
    description: 'Legacy HTTP/1.0 cache directive.',
    source: 'standard',
    values: [{ value: 'no-cache', description: 'Bypass cache' }],
  },
  {
    name: 'Range',
    description: 'Request only a byte range of the resource.',
    source: 'standard',
    values: [{ value: 'bytes=0-1023', description: 'First 1 KB' }],
  },
  {
    name: 'Referer',
    description: 'Previous web page address.',
    source: 'standard',
    values: [],
  },
  {
    name: 'User-Agent',
    description: 'Client application identifier.',
    source: 'standard',
    values: [
      { value: 'SendAPost/1.0', description: 'SendAPost Desktop Client' },
      { value: 'Mozilla/5.0', description: 'Browser-like user agent' },
    ],
  },
  {
    name: 'X-API-Key',
    description: 'Custom API key authentication header.',
    source: 'standard',
    values: [{ value: '{{apiKey}}', description: 'API key variable' }],
  },
  {
    name: 'X-Correlation-Id',
    description: 'Distributed tracing correlation identifier.',
    source: 'standard',
    values: [],
  },
  {
    name: 'X-Forwarded-For',
    description: 'Originating client IP behind proxies.',
    source: 'standard',
    values: [],
  },
  {
    name: 'X-Forwarded-Host',
    description: 'Original Host header behind proxies.',
    source: 'standard',
    values: [],
  },
  {
    name: 'X-Forwarded-Proto',
    description: 'Original protocol (http/https) behind proxies.',
    source: 'standard',
    values: [
      { value: 'https', description: 'HTTPS protocol' },
      { value: 'http', description: 'HTTP protocol' },
    ],
  },
  {
    name: 'X-Request-Id',
    description: 'Unique identifier for tracing a single request.',
    source: 'standard',
    values: [],
  },
  {
    name: 'X-Requested-With',
    description: 'Identifies AJAX / XHR client requests.',
    source: 'standard',
    values: [{ value: 'XMLHttpRequest', description: 'Standard AJAX marker' }],
  },
];

function looksLikeSecretHeaderValue(headerName: string, value: string): boolean {
  if (value.includes('{{')) {
    return false;
  }
  const lowerName = headerName.toLowerCase();
  if (
    lowerName === 'authorization' ||
    lowerName === 'cookie' ||
    lowerName === 'x-api-key' ||
    lowerName.includes('token') ||
    lowerName.includes('secret')
  ) {
    return true;
  }
  return false;
}

export function buildHeaderSuggestions(
  workspaceRequests: ReadonlyArray<PersistedRequestDto>,
  extraDraftHeaders?: ReadonlyArray<KeyValueEntryDto>,
): HeaderSuggestion[] {
  const byLowerName = new Map<
    string,
    {
      name: string;
      description: string;
      source: 'standard' | 'workspace';
      values: HeaderValueSuggestion[];
      valueSet: Set<string>;
    }
  >();

  for (const std of STANDARD_HEADERS) {
    const valueSet = new Set(std.values.map((v) => v.value));
    byLowerName.set(std.name.toLowerCase(), {
      name: std.name,
      description: std.description,
      source: 'standard',
      values: [...std.values],
      valueSet,
    });
  }

  const ingestHeader = (entry: KeyValueEntryDto) => {
    const trimmedKey = entry.key?.trim();
    if (!trimmedKey) {
      return;
    }

    const lowerKey = trimmedKey.toLowerCase();
    let bucket = byLowerName.get(lowerKey);
    if (!bucket) {
      bucket = {
        name: trimmedKey,
        description: 'Used in this workspace',
        source: 'workspace',
        values: [],
        valueSet: new Set(),
      };
      byLowerName.set(lowerKey, bucket);
    }

    const trimmedValue = entry.value?.trim();
    if (
      trimmedValue &&
      trimmedValue.length <= 120 &&
      !looksLikeSecretHeaderValue(trimmedKey, trimmedValue) &&
      !bucket.valueSet.has(trimmedValue)
    ) {
      bucket.valueSet.add(trimmedValue);
      bucket.values.push({
        value: trimmedValue,
        description: 'From workspace',
      });
    }
  };

  for (const persisted of workspaceRequests) {
    for (const h of persisted.request.headers ?? []) {
      ingestHeader(h);
    }
  }

  if (extraDraftHeaders) {
    for (const h of extraDraftHeaders) {
      ingestHeader(h);
    }
  }

  return Array.from(byLowerName.values())
    .map(({ name, description, source, values }) => ({
      name,
      description,
      source,
      values,
    }))
    .sort((a, b) => {
      if (a.source !== b.source) {
        return a.source === 'workspace' ? -1 : 1;
      }
      return a.name.localeCompare(b.name);
    });
}

export function getHeaderValueSuggestions(
  headerName: string,
  catalog: ReadonlyArray<HeaderSuggestion>,
): ReadonlyArray<HeaderValueSuggestion> {
  const lower = headerName.trim().toLowerCase();
  if (!lower) {
    return [];
  }
  const match = catalog.find((item) => item.name.toLowerCase() === lower);
  return match?.values ?? [];
}
