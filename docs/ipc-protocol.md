# Protocolo IPC

A comunicação entre `Senda.Ui` (WebView/React) e `Senda.Desktop` (.NET 10) usa mensagens JSON em `camelCase` com `DefaultIgnoreCondition = WhenWritingNull` (`IpcJsonSerialization.Options`).

---

## 1. Envelopes de Mensagem

### Requisição (`IpcRequest`)

```json
{
  "id": "req-1",
  "method": "request.execute",
  "params": { }
}
```

### Resposta (`IpcResponse`)

```json
{
  "id": "req-1",
  "result": { }
}
```

Em caso de erro:

```json
{
  "id": "req-1",
  "error": {
    "code": "INVALID_PARAMS",
    "message": "Parameter 'vus' must be between 1 and 500."
  }
}
```

### Notificação Push (`IpcNotification`)

```json
{
  "event": "loadTest.tick",
  "payload": { }
}
```

---

## 2. Códigos de Erro (`IpcErrorCodes`)

| Código | Significado |
|---|---|
| `PARSE_ERROR` | JSON de entrada inválido |
| `INVALID_REQUEST` | Payload vazio ou campo `method` ausente |
| `METHOD_NOT_FOUND` | Método IPC desconhecido |
| `INVALID_PARAMS` | Parâmetros ausentes, malformados ou fora dos limites |
| `WORKSPACE_NOT_OPEN` | Operação exige um workspace aberto |
| `NOT_FOUND` | Request, cenário, response, run ou arquivo não encontrado |
| `CONFLICT` | Operação concorrente bloqueada (ex.: Runner e Load Test simultâneos via `ExecutionGate`) ou chamada cancelada |
| `NOT_SUPPORTED` | Serviço opcional não configurado |
| `INTERNAL_ERROR` | Erro interno não tratado |
| `CANCELED` | Execução cancelada |
| `TIMEOUT` | Tempo limite excedido |
| `TRANSPORT_ERROR` | Falha de rede/transporte HTTP |

---

## 3. Catálogo de Métodos RPC (48 handlers)

Todos os handlers abaixo estão registrados em `src/Senda.Application/Ipc/IpcDispatcher.cs`.

### `app.*` (1)
| Método | Descrição |
|---|---|
| `app.getBootstrap` | Retorna plataforma, `GlobalConfig`, workspace ativo (incluindo reabertura automática de `lastActiveWorkspacePath`) e eventuais avisos de startup |

### `global.*` (1)
| Método | Descrição |
|---|---|
| `global.saveConfig` | Salva variáveis globais (sanitizando segredos em `global.secrets.json`) |

### `workspace.*` (6)
| Método | Descrição |
|---|---|
| `workspace.pickDirectory` | Abre diálogo nativo para selecionar pasta |
| `workspace.init` | Cria novo workspace (`workspace.senda.json`, pastas e `.gitignore`) |
| `workspace.open` | Abre workspace existente e ativa o `WorkspaceWatcher` |
| `workspace.getSnapshot` | Retorna o snapshot atual do workspace aberto |
| `workspace.close` | Fecha workspace atual e limpa `lastActiveWorkspacePath` |
| `workspace.saveConfig` | Salva configurações e variáveis do escopo `Workspace` |

### `environment.*` (3)
| Método | Descrição |
|---|---|
| `environment.save` | Cria ou atualiza `environments/*.env.json` e seus segredos locais |
| `environment.delete` | Remove arquivo de ambiente e segredos associados |
| `environment.setActive` | Define ou limpa o ambiente ativo da sessão |

### `request.*` (8)
| Método | Descrição |
|---|---|
| `request.save` | Salva requisição em `collections/**/*.request.json` |
| `request.delete` | Remove arquivo `.request.json` do workspace |
| `request.moveOrRename` | Move entre pastas e/ou renomeia uma requisição existente |
| `request.previewResolve` | Resolve interpolação `{{...}}` sem enviar a requisição |
| `request.execute` | Executa requisição HTTP e armazena a resposta no `InMemoryResponseStore` |
| `request.cancel` | Cancela execução HTTP em andamento pelo `executionId` |
| `request.importCurl` | Faz parse de comando cURL (Bash/PowerShell/CMD) para `RequestDto` |
| `request.exportCurl` | Gera comando cURL (`resolved`/`template`, `bash`/`powershell`, `revealSecrets`) |

### `folder.*` (1)
| Método | Descrição |
|---|---|
| `folder.save` | Cria ou atualiza metadados/ordenação de pasta (`_folder.json`) |

### `response.*` (5)
| Método | Descrição |
|---|---|
| `response.getBody` | Lê trecho paginado ou conteúdo binário (base64) de resposta em cache |
| `response.inspect` | Analisa se a resposta é JSON válido e lista candidatos tabulares |
| `response.queryJsonPath` | Avalia expressão JSONPath (RFC 9535) sobre a resposta |
| `response.projectTable` | Projeta array/objeto JSON em tabela com busca, ordenação e paginação |
| `response.extractToRuntime` | Extrai valor via JSONPath diretamente para a camada `Runtime` |

### `runner.*` (6)
| Método | Descrição |
|---|---|
| `runner.pickDataFile` | Abre seletor nativo para arquivo `.json` de dados |
| `runner.previewDataFile` | Valida e retorna contagem, colunas e amostra de linhas |
| `runner.start` | Inicia execução data-driven no `CollectionRunner` (adquire `ExecutionGate`) |
| `runner.cancel` | Cancela run ativo pelo `runId` |
| `runner.getRunSnapshot` | Retorna status, resumo e página de outcomes de um run |
| `runner.exportReport` | Exporta relatório do run em `json` ou `csv` |

### `loadTest.*` (9)
| Método | Descrição |
|---|---|
| `loadTest.start` | Valida limites (`1..500 VUs`, `1..5000 RPS`, `1..3600s`), adquire `ExecutionGate` e inicia `LoadTestEngine` |
| `loadTest.cancel` | Cancela teste de carga ativo pelo `runId` |
| `loadTest.getSnapshot` | Retorna snapshot completo/parcial e série temporal de uma execução |
| `loadTest.exportReport` | Exporta relatório completo em `json` ou `csv` (série temporal + breakdown por step) |
| `loadTest.saveScenario` | Salva cenário em `load-tests/*.load.json` e recarrega o workspace |
| `loadTest.deleteScenario` | Remove arquivo `.load.json` do workspace |
| `loadTest.getHistory` | Lista histórico local (`.senda.local/load-history.json`, até 50 entradas) |
| `loadTest.deleteHistoryEntry` | Remove uma entrada específica do histórico local |
| `loadTest.clearHistory` | Limpa todo o histórico local de testes de carga |

### `variables.*` (4)
| Método | Descrição |
|---|---|
| `variables.inspect` | Retorna todas as variáveis efetivas e sua origem por camada |
| `variables.setRuntime` | Define/atualiza variável da camada `Runtime` |
| `variables.removeRuntime` | Remove variável da camada `Runtime` |
| `variables.clearRuntime` | Limpa todas as variáveis `Runtime` da sessão |

### `secrets.*` (1)
| Método | Descrição |
|---|---|
| `secrets.reveal` | Revela explicitamente o valor de um segredo armazenado localmente |

### `terminal.*` (3)
| Método | Descrição |
|---|---|
| `terminal.execute` | Executa comando shell no diretório do workspace com streaming de saída |
| `terminal.cancel` | Cancela comando em execução no terminal |
| `terminal.getGitStatus` | Retorna branch, ahead/behind e contadores staged/unstaged/untracked |

---

## 4. Eventos Push (`IpcEventNames`)

| Evento | Emissor | Conteúdo |
|---|---|---|
| `workspace.changed` | `WorkspaceSession` | Alterações detectadas no disco (com `changedPaths` e `snapshot` atualizado) |
| `runner.batch` | `RunnerService` | Lote de eventos do Collection Runner (flush por tamanho ou intervalo de 75ms) |
| `runner.completed` | `RunnerService` | Conclusão, cancelamento ou falha com `RunnerSummaryDto` |
| `loadTest.tick` | `LoadTestService` | Amostra de 1s com `latestPoint` (série temporal) e `liveSnapshot` acumulado |
| `loadTest.completed` | `LoadTestService` | Conclusão garantida com `LoadTestSummaryDto` e `historyEntry` persistido |
| `terminal.output` | `TerminalService` | Chunks de `stdout`/`stderr` em streaming |
| `terminal.completed` | `TerminalService` | Código de saída e término do comando |

---

## 5. Bridges no Host e no Browser

- **`PhotinoIpcBridge` (`src/Senda.Desktop/Bridge/PhotinoIpcBridge.cs`):** serializa mensagens de forma thread-safe (`_sendLock`), isola erros de publicação para não derrubar serviços em background e cancela automaticamente qualquer execução ativa (`RunnerService`, `LoadTestService` e `TerminalService`) no fechamento da janela.
- **`MockBackendBridge` (`src/Senda.Ui/src/ipc/mockBridge.ts`):** emula os contratos IPC em memória quando a UI roda fora do Photino (`npm run dev`), incluindo ticks simulados de 1s para o módulo de Load Test.
