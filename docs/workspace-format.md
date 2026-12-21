# Formato do Workspace (Local-First & Git-Friendly)

Cada workspace do SendAPost é uma pasta comum no sistema de arquivos local. Todos os arquivos versionáveis usam JSON determinístico (`DeterministicJsonSerializer`) com `schemaVersion: 1`, ordenação previsível de chaves/segredos e finais de linha LF para gerar diffs limpos no Git.

---

## 1. Estrutura de Diretórios

```text
meu-workspace/
├── .gitignore                        # Contém ".senda.local/" (garantido na inicialização)
├── workspace.senda.json              # Configuração e variáveis de escopo Workspace
├── environments/
│   └── development.env.json          # Variáveis de ambiente (*.env.json)
├── collections/
│   ├── health.request.json           # Requisição na raiz (*.request.json)
│   └── users/
│       ├── _folder.json              # Metadados e ordenação da pasta
│       └── list-users.request.json
├── load-tests/
│   └── checkout-stress.load.json     # Cenário de carga versionável (*.load.json)
└── .senda.local/                     # Ignorado pelo Git (dados locais da máquina)
    ├── secrets.json                  # Valores reais das variáveis marcadas como secret
    └── load-history.json             # Até 50 execuções recentes de Load Test
```

### Configuração Global do Usuário

Armazenada fora do workspace (ou no diretório definido por `SENDA_CONFIG_DIR`):

- `global.senda.json` — variáveis globais, lista de workspaces recentes e `lastActiveWorkspacePath` (usado para reabrir automaticamente o último workspace ao iniciar; limpo ao executar `workspace.close`).
- `global.secrets.json` — valores reais das variáveis globais marcadas como secret.

---

## 2. Schemas JSON (`schemaVersion: 1`)

### 2.1. `workspace.senda.json` (`WorkspaceDocument`)

```json
{
  "schemaVersion": 1,
  "id": "8f2d3d9a-4e2f-4e11-9d90-2b09c8a0f123",
  "name": "Demo API",
  "defaultTransport": {
    "verifySsl": true,
    "followRedirects": true,
    "maxRedirects": 10,
    "timeoutMs": 30000,
    "proxyUri": null,
    "useCookies": false
  },
  "variables": [
    {
      "key": "apiVersion",
      "value": "v1",
      "isSecret": false,
      "enabled": true,
      "description": "Versão padrão da API"
    }
  ]
}
```

### 2.2. `environments/*.env.json` (`EnvironmentDocument`)

```json
{
  "schemaVersion": 1,
  "id": "env-dev",
  "name": "Development",
  "variables": [
    {
      "key": "baseUrl",
      "value": "https://api.dev.example.com",
      "isSecret": false,
      "enabled": true
    },
    {
      "key": "apiToken",
      "value": null,
      "isSecret": true,
      "enabled": true
    }
  ]
}
```

> Variáveis com `isSecret: true` **sempre** têm `value: null` nos arquivos versionados. O valor real é persistido exclusivamente em `.senda.local/secrets.json` (indexado por escopo `workspace` ou `environmentId`).

### 2.3. `collections/**/_folder.json` (`FolderDocument`)

```json
{
  "schemaVersion": 1,
  "id": "folder-users",
  "name": "Users",
  "itemOrder": [
    "list-users.request.json"
  ]
}
```

### 2.4. `collections/**/*.request.json` (`RequestDocument`)

```json
{
  "schemaVersion": 1,
  "id": "req-list-users",
  "name": "List Users",
  "method": "GET",
  "urlTemplate": "{{baseUrl}}/{{apiVersion}}/users",
  "queryParams": [
    {
      "key": "page",
      "value": "1",
      "enabled": true
    }
  ],
  "headers": [
    {
      "key": "Authorization",
      "value": "Bearer {{apiToken}}",
      "enabled": true
    }
  ],
  "body": {
    "type": "none"
  },
  "transport": null
}
```

Tipos de `body.type` suportados: `"none"`, `"raw"`, `"json"`, `"formUrlEncoded"` (`fields`), `"multipart"` (`parts` com `kind: "text" | "file"`).

### 2.5. `load-tests/*.load.json` (`LoadScenarioDocument`)

```json
{
  "schemaVersion": 1,
  "id": "scen-checkout-stress",
  "name": "Checkout Stress",
  "description": "Ramp-up e sustentação do fluxo de checkout",
  "environmentId": "env-dev",
  "profile": {
    "kind": "stages",
    "vus": 10,
    "startVus": 1,
    "durationSeconds": 30,
    "rampUpSeconds": 10,
    "holdSeconds": 20,
    "stages": [
      { "durationSeconds": 15, "targetVus": 25 },
      { "durationSeconds": 30, "targetVus": 25 },
      { "durationSeconds": 15, "targetVus": 0 }
    ],
    "targetRps": 20,
    "maxVusLimit": 100
  },
  "steps": [
    {
      "requestId": "req-list-users",
      "transportOverride": null,
      "assertions": [
        {
          "kind": "statusCodeEquals",
          "expectedInt": 200
        }
      ],
      "extractions": []
    }
  ],
  "dataFilePath": null,
  "dataDistribution": "roundRobin",
  "thinkTimeMs": 0,
  "iterationDelayMs": 0,
  "cookiesPerVu": false,
  "includeSessionRuntime": false,
  "thresholds": [
    {
      "id": "thr-p95",
      "metric": "latencyP95Ms",
      "operator": "lessThan",
      "threshold": 500,
      "stepIndex": null
    }
  ]
}
```

Valores aceitos para `profile.kind`: `fixedVus`, `rampUp`, `stages`, `targetRps`.
Valores aceitos para `dataDistribution`: `roundRobin`, `random`.

---

## 3. Segurança, Integridade e Diagnósticos

- **Sanitização de segredos:** ao salvar `workspace.senda.json` ou `*.env.json`, `DocumentMapper.ExtractSecrets` separa valores secretos e os grava em `.senda.local/secrets.json` (com permissão restrita no SO quando suportado).
- **Prevenção de Path Traversal (`PathGuard`):** todas as operações de leitura, gravação, movimentação e exclusão validam que o caminho resolvido permanece dentro do diretório raiz do workspace e dentro da subpasta esperada (`environments/`, `collections/`, `load-tests/`).
- **Escrita atômica (`AtomicFileWriter`):** grava em arquivo `.tmp` no mesmo diretório e substitui o destino, evitando arquivos truncados em caso de crash ou queda de energia.
- **Nomes de arquivo únicos (`SlugGenerator`):** gera slugs seguros a partir do nome do item e evita colisões.
- **Tolerância a falhas (`Diagnostics`):** arquivos ausentes de `load-tests/` são ignorados silenciosamente (retrocompatibilidade). Documentos corrompidos ou com `id` duplicado não impedem a abertura do workspace — são reportados em `diagnostics` na UI.
- **Histórico local (`LoadHistoryStore`):** `.senda.local/load-history.json` mantém no máximo **50** entradas (mais recentes primeiro). Se estiver ausente ou corrompido, degrada para lista vazia.
