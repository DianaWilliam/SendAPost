# Arquitetura do SendAPost

O SendAPost adota uma arquitetura em camadas desacoplada com **grafo acíclico direcionado (DAG)** estrito. As bibliotecas centrais (`Senda.Core`, `Senda.Persistence`, `Senda.Runner` e `Senda.Application`) têm **zero dependências NuGet externas**, permitindo reutilização direta em uma futura CLI headless para CI/CD.

---

## 1. Visão Geral das Camadas (DAG)

```mermaid
flowchart TB
    UI["Senda.Ui (React 19 + TS + Zustand + CodeMirror 6)"]
    Desktop["Senda.Desktop (Photino.NET Host & Composition Root)"]
    App["Senda.Application (Services, IPC Dispatcher, Caching, ExecutionGate)"]
    Persistence["Senda.Persistence (JSON Repository, SecretStore, LoadHistoryStore, Watcher)"]
    Runner["Senda.Runner (CollectionRunner, LoadTestEngine, LatencyHistogram)"]
    Core["Senda.Core (Domain, HttpExecutor, Variables, JSONPath, cURL)"]

    UI <-->|"IPC JSON (PhotinoIpcBridge)"| Desktop
    Desktop --> App
    App --> Persistence
    App --> Runner
    App --> Core
    Persistence --> Core
    Runner --> Core
```

### Projetos de Produção (`src/`)

| Projeto | NuGets | Responsabilidades Principais |
|---|---|---|
| `Senda.Core` | Nenhum | Modelos de domínio (`Domain/`), resolução de variáveis em camadas (`Variables/`), motor HTTP e pool de transporte (`Http/`), `LoadTransportPool`, analisador/avaliador JSONPath RFC 9535 e projetor tabular (`Inspection/`), parser/exportador cURL (`Curl/`), classificação de erros (`Errors/`). |
| `Senda.Persistence` | Nenhum | Documentos versionados `schemaVersion: 1` (`Documents/`), escrita atômica, `PathGuard`, `SlugGenerator`, `SelfWriteTracker` (`FileSystem/`), `WorkspaceRepository`, `GlobalConfigStore`, `SecretStore`, `LoadHistoryStore` (`Repositories/`), `DeterministicJsonSerializer` (`Serialization/`) e `WorkspaceWatcher` (`Watching/`). |
| `Senda.Runner` | Nenhum | Leitura de arquivos JSON de dados (`Data/`), avaliação de assertions e extração de variáveis Runtime (`Evaluation/`), `CollectionRunner` data-driven (`Execution/`), `LoadTestEngine`, `LoadMetricsCollector` e `LatencyHistogram` (`Load/`). |
| `Senda.Application` | Nenhum | Contratos DTO e `ContractMapper` (`Contracts/`), cache `InMemoryResponseStore` (`Caching/`), `ExecutionTracker` e `ExecutionGate` (`Execution/`), `IpcDispatcher` com 48 handlers (`Ipc/`), serviços de aplicação (`WorkspaceService`, `RequestExecutionService`, `VariableInspectionService`, `ResponseInspectionService`, `RunnerService`, `LoadTestService`, `TerminalService`) e `WorkspaceSession` (`State/`). |
| `Senda.Desktop` | `Photino.NET` `4.0.16` | Host nativo (`Program.cs`), `DesktopHostOptions`, `DesktopCompositionRoot` (injeção manual de dependências), `PhotinoIpcBridge`, `PhotinoNativeDialogService`, `LoopbackStaticFileServer` e `StaticAssetSchemeHandler` para servir `wwwroot/`. |
| `Senda.Ui` | Stack npm | Interface React 19 + TypeScript 5.8 + Tailwind CSS v4 + Zustand 5 + CodeMirror 6 + `@tanstack/react-table` + `@tanstack/react-virtual`. Gráficos de teste de carga em **SVG nativo** (zero libs externas de chart). |

### Projetos de Teste (`tests/` e `Senda.Ui`)

| Suíte | Framework | Testes Atuais |
|---|---|---|
| `tests/Senda.Core.Tests` | xUnit | 62 |
| `tests/Senda.Persistence.Tests` | xUnit | 37 |
| `tests/Senda.Runner.Tests` | xUnit | 17 |
| `tests/Senda.Application.Tests` | xUnit | 47 |
| `tests/Senda.Desktop.Tests` | xUnit | 43 |
| `src/Senda.Ui` | Vitest | 52 (16 arquivos) |

> **Total verificado:** 206 testes .NET + 52 testes Vitest.

---

## 2. Fluxos Críticos

### 2.1. Resolução de Variáveis e Execução HTTP

```mermaid
sequenceDiagram
    participant UI as Senda.Ui
    participant IPC as IpcDispatcher
    participant Exec as RequestExecutionService
    participant Res as RequestResolver
    participant Pool as HttpTransportPool
    participant Http as HttpExecutor

    UI->>IPC: request.execute (request, environmentId)
    IPC->>Exec: ExecuteAsync(...)
    Exec->>Res: Resolve(request, scopeChain)
    Note over Res: Global < Workspace < Environment < Runtime
    Res-->>Exec: ResolvedHttpRequest + ResolutionReport
    Exec->>Pool: RentInvoker(TransportProfile)
    Exec->>Http: ExecuteAsync(resolved, profile, options)
    Http-->>Exec: HttpResponseSnapshot (status, headers, body, TTFB, total)
    Exec-->>UI: ExecuteRequestResultDto (responseId armazenado em cache)
```

- `HttpTransportPool` reutiliza instâncias de `HttpMessageInvoker`/`SocketsHttpHandler` indexadas por `TransportCacheKey` (TLS, redirects, proxy, cookies) com contagem de *leases* ativos para descarte seguro.
- `VariableScopeChain` também fornece `WithMaskedSecrets(mask = "***")` usado na exportação cURL segura.

### 2.2. Sincronização Local-First (`AtomicFileWriter` + `SelfWriteTracker` + `WorkspaceWatcher`)

```mermaid
flowchart LR
    Save["SaveRequest / SaveEnvironment / SaveLoadScenario"] --> Writer["AtomicFileWriter (.tmp -> replace)"]
    Writer --> Tracker["SelfWriteTracker (marca caminho recente)"]
    Disk["Sistema de Arquivos"] --> Watcher["WorkspaceWatcher (debounce 200ms)"]
    Watcher --> Check{"É self-write, .tmp, .git/ ou .senda.local/?"}
    Check -- "Sim" --> Ignore["Ignora"]
    Check -- "Não" --> Reload["WorkspaceSession.ReloadCurrentWorkspaceAsync"]
    Reload --> Event["Push: workspace.changed"]
```

- Evita loops infinitos de recarga quando o próprio SendAPost grava arquivos e mantém edições externas (ex.: `git pull`, edição no VS Code) sincronizadas em tempo real.

### 2.3. Exclusividade Mútua (`ExecutionGate`)

`RunnerService` e `LoadTestService` compartilham uma única instância de `IExecutionGate` injetada por `DesktopCompositionRoot`. Isso garante que apenas uma execução pesada (`collection-runner` **ou** `load-test`) rode por vez, evitando contenção de sockets/CPU e distorção das métricas de latência. Tentativas concorrentes retornam erro IPC `CONFLICT`.

### 2.4. Pipeline de Alta Performance do `LoadTestEngine`

```mermaid
flowchart LR
    Plan["LoadTestPlan (4 perfis)"] --> Sched{"Modelo de Agendamento"}
    Sched -->|"FixedVus / RampUp / Stages"| Closed["Closed-Model (VUs com scale-down gracioso)"]
    Sched -->|"TargetRps"| Open["Open-Model (Stopwatch.GetTimestamp + SemaphoreSlim)"]
    Closed --> Step["ExecuteIterationAsync"]
    Open --> Step
    Step --> Drain{"Step exige body?"}
    Drain -- "Não" --> AP["HttpExecutionOptions(DiscardResponseBody: true) / ArrayPool"]
    Drain -- "Sim" --> Keep["Lê body para Assertions / Extractions"]
    AP --> Col["LoadMetricsCollector + LatencyHistogram (~20 KB)"]
    Keep --> Col
    Col -->|"PeriodicTimer 1s (DropOldest)"| Tick["loadTest.tick"]
    Col -->|"Entrega garantida no finally"| Done["loadTest.completed + LoadHistoryStore"]
```

- **Descarte de payload (`ArrayPool<byte>.Shared`):** drena respostas sem alocar `byte[]` por requisição, preservando `BodySizeBytes` exato para métricas de throughput e keep-alive HTTP.
- **Isolamento de transporte (`LoadTransportPool`):** `SocketsHttpHandler` dedicado por teste (`MaxConnectionsPerServer = Math.Max(64, maxConcurrency)`). Com `CookiesPerVu = false`, compartilha o pool sem cookies globais; com `CookiesPerVu = true`, cria um `CookieContainer` isolado por VU.
- **Histograma log-linear (`LatencyHistogram`):** 2.521 buckets `long[]` fixos:
  - `[0, 10)` ms: passo `0.1 ms`
  - `[10, 100)` ms: passo `0.5 ms`
  - `[100, 1.000)` ms: passo `1.0 ms`
  - `[1.000, 10.000)` ms: passo `10.0 ms`
  - `[10.000, 120.000)` ms: passo `250.0 ms` + bucket overflow
- **Open-model sem drift:** no perfil `TargetRps`, o agendamento usa `Stopwatch.GetTimestamp()` para compensar a granularidade de ~15,6 ms do timer padrão do Windows, contabilizando `DroppedIterations` quando o limite `MaxVusLimit` está saturado.
- **Entrega terminal garantida:** o canal de ticks usa `BoundedChannelFullMode.DropOldest` para nunca bloquear workers HTTP, enquanto `LoadTestCompletedEvent` é retornado e emitido fora desse canal após o término do producer.

---

## 3. Organização da Interface (`src/Senda.Ui/src`)

| Pasta | Papel |
|---|---|
| `ipc/` | `types.ts` (contratos TS), `client.ts` (`SendaClient`), `bridge.ts` (seleção automática entre host nativo e mock), `photinoBridge.ts` (IPC real via `window.external.sendMessage`) e `mockBridge.ts` (simulação completa no navegador). |
| `state/` | Stores Zustand: `workspaceStore`, `requestEditorStore` (inclui rascunhos efêmeros em memória), `tabsStore`, `responseInspectionStore`, `runnerStore`, `loadTestStore`, `terminalStore` e `uiStore`. |
| `editor/` | Wrappers do CodeMirror 6 (`CodeEditor`, `TemplateInput`), syntax highlighting e autocomplete de `{{variáveis}}` e valores contextuais de headers. |
| `features/layout/` | `AppShell`, `TopBar`, `WorkspaceSwitcher`, `RequestTabBar`, `CommandPaletteModal`, `ShortcutsModal`, `SplitResizer`, `ToastContainer`, `CreateWorkspaceModal`, `ConfirmWorkspaceActionModal`, `EmptyWorkspaceView` e `useGlobalShortcuts`. |
| `features/sidebar/` | `CollectionTree` (busca, drag & drop, duplicar, enviar para Runner/Load Test) e `MoveRequestModal`. |
| `features/request/` | `RequestPane`, `BodyEditor`, `KeyValueTable`, `HeaderKeyInput`, `SaveRequestModal`, `ImportCurlModal` e `ExportCurlModal`. |
| `features/response/` | `ResponsePane`, `ResponseTableView` (grid virtualizado), `JsonPathExplorerView`, `CellJsonPopover` e `ExtractRuntimeModal`. |
| `features/variables/` | `EnvironmentsModal`, `VariablesDrawer` e `VariableTable`. |
| `features/runner/` | `RunnerView`, `RunnerStepList`, `StepRulesEditor`, `DataFilePanel`, `RunnerOptionsBar`, `RunnerSummaryHeader`, `RunnerOutcomesList` e `OutcomeDetailPanel`. |
| `features/load/` | `LoadTestView`, `LoadScenarioBar`, `LoadProfileEditor`, `LoadStepList`, `LoadThresholdsEditor`, `LoadCharts` (SVG nativo) e `LoadSummaryDashboard`. |
| `features/terminal/` | `TerminalPanel` (execução de comandos shell e status/atalhos Git). |
| `utils/` | `headerCatalog`, `loadProfileHelpers`, `runnerHelpers`, `responseInspection`, `commandPalette`, `treeBuilder`, `formatters` e `storage`. |
