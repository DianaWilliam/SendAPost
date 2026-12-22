# SendAPost

Cliente de API Desktop **local-first**, **Git-friendly** e multiplataforma, focado em leveza, alta performance e versionamento simples em arquivos JSON locais.

Construído com **.NET 10**, **Photino.NET** e **React 19 + TypeScript + Vite + Tailwind CSS v4**, sem banco de dados remoto e sem dependências NuGet extras nas bibliotecas de domínio, persistência, runner e aplicação.

> **Nota sobre nomenclatura:** o nome exibido do produto é **SendAPost**. A solution, os namespaces, as pastas (`Senda.*`), as variáveis de ambiente (`SENDA_*`) e as extensões de arquivo (`*.senda.json`, `.senda.local/`) mantêm o identificador técnico `Senda`.

---

## Principais Funcionalidades

- **Editor HTTP completo**
  - Métodos `GET`, `POST`, `PUT`, `PATCH`, `DELETE` e customizados, query params, headers e bodies `none`, `raw`, `json`, `formUrlEncoded` e `multipart`.
  - Métricas de resposta em tempo real: status code, TTFB, tempo total e tamanho (body + headers).
  - **Abas persistidas** (`localStorage` por workspace) e **requisições efêmeras em memória** (nada é gravado em disco até você salvar).
  - **Autocomplete inteligente de headers** (catálogo HTTP padrão + headers já usados no workspace, sem expor valores sensíveis literais) e de variáveis `{{...}}`.
  - **Importar e exportar cURL** via modal ou detecção automática ao colar `curl ...` na barra de URL, com suporte a **Bash/POSIX** e **PowerShell**, alternância entre modo **Resolved** e **Template (`{{...}}`)** e mascaramento de segredos por padrão (`***`).
  - **Importar coleções:** importação com preview e aplicação (`preview` → `apply`) para **Postman v2.0/v2.1 JSON** e **OpenAPI 3.0/3.1 JSON**.
  - **Autenticação herdável (`Workspace → Folder → Request`):** `Inherit`, `None`, `Bearer`, `Basic`, `ApiKey` (header/query) e `OAuth2 Client Credentials` (com cache automático de token).
  - **Histórico HTTP local:** registro de execuções em `.senda.local/` com mascaramento automático de headers sensíveis e segredos, filtros por método/status/busca e reabertura em aba efêmera.
- **Retorno Estruturado Inteligente**
  - Visualização formatada JSON/XML com CodeMirror 6.
  - Projeção automática em **tabela/grid virtualizada** (`@tanstack/react-table` + `@tanstack/react-virtual`).
  - Explorador **JSONPath (RFC 9535)** com extração em 1 clique para variáveis de camada `Runtime`.
- **Múltiplos Workspaces Local-First & Git-Friendly**
  - Cada workspace é uma pasta local com arquivos JSON determinísticos (`workspace.senda.json`, `environments/*.env.json`, `collections/**/*.request.json`, `load-tests/*.load.json`).
  - Segredos isolados em `.senda.local/secrets.json` (automaticamente incluído no `.gitignore`), com criptografia local via **DPAPI** (`enc:dpapi:v1:`) no Windows e permissões restritas `0600` no Linux/macOS.
  - Monitoramento de alterações externas com `FileSystemWatcher` e `SelfWriteTracker`.
  - Troca rápida de workspace (`WorkspaceSwitcher` no topo e Command Palette) e reabertura automática do último workspace aberto.
- **Variáveis em Camadas e Dinâmicas**
  - Interpolação `{{variavel}}` com precedência: `Global < Workspace < Environment < Request < DataFile < Runtime`.
  - **Variáveis dinâmicas (`{{$...}}`):** `{{$guid}}`, `{{$uuid}}`, `{{$timestamp}}`, `{{$timestampMs}}`, `{{$isoTimestamp}}`, `{{$randomInt}}`, `{{$randomHex}}`, `{{$randomEmail}}` e `{{$randomBool}}`.
- **Collection Runner Data-Driven**
  - Execução sequencial ou paralela controlada (concorrência `1–32`) de uma ou várias requisições.
  - Arquivo `.json` externo (array de objetos) injetado como camada `DataFile` em cada iteração.
  - 9 tipos de assertions, extrações JSONPath encadeadas em `Runtime`, políticas de falha e exportação em **JSON** e **CSV**.
- **Testes de Carga e Performance**
  - Modo dedicado `Load Test` no `TopBar`, com cenários multi-step, `think time`, `data-file` (`RoundRobin` / `Random`) e 4 perfis: **Fixed VUs**, **Ramp-up**, **Stages (estilo k6)** e **Target RPS (open model)**.
  - Motor otimizado com descarte seletivo de body via `ArrayPool<byte>`, pool HTTP dedicado (com opção `Cookies per VU`) e histograma log-linear fixo (~20 KB).
  - Telemetria em tempo real a cada 1s com **2 gráficos SVG nativos interativos** (`p50`/`p95`/`p99` e `RPS`/`VUs`/`Err/s`), breakdown por step/status code, ring buffer de erros recentes e **Thresholds/SLOs** (Pass/Fail automático).
  - Cenários versionáveis em `load-tests/*.load.json`, histórico local em `.senda.local/load-history.json` (até 50 execuções) com comparação **Baseline vs Atual**, limites seguros (`500 VUs` / `5000 RPS`) e exportação em **JSON** e **CSV**.
- **CLI Headless (`senda`)**
  - Executável `Senda.Cli` (`senda run` / `senda load`) reutilizando os motores de variáveis, Auth herdável, `CollectionRunner` e `LoadTestEngine`, com relatórios `console`, `json`, `junit` e `markdown` e exit codes determinísticos para CI/CD.
- **Produtividade e Internacionalização**
  - Terminal integrado com status e comandos rápidos de **Git** (`Ctrl+\``).
  - **Command Palette** (`Ctrl+K` / `Ctrl+P` / `Ctrl+Shift+P`), painel lateral e split redimensionáveis e cheatsheet de atalhos (`Ctrl+/`).
  - **i18n tipado (`en` / `pt-BR`):** alternância imediata entre **English** e **Português (Brasil)** nas Configurações sem necessidade de reiniciar o app.

---

## Stack Tecnológica

| Camada | Tecnologias |
|---|---|
| Backend / Core | `.NET 10` (`net10.0`), C#, `HttpMessageInvoker` / `SocketsHttpHandler`, `System.Text.Json`, `Channels`, `ArrayPool<byte>` |
| Host Desktop | `Photino.NET` `4.0.16` (WebView nativa do SO) |
| Frontend / UI | `React 19.1`, `TypeScript 5.8`, `Vite 6`, `Tailwind CSS v4`, `Zustand 5`, `CodeMirror 6`, `Lucide React`, `@tanstack/react-table`, `@tanstack/react-virtual` |
| Testes & Qualidade | `xUnit 2.9.3` (`.NET`), `dotnet format`, `Vitest`, `Biome` e `Playwright` (`Senda.Ui`) |
| Empacotamento & CI | `Senda.slnx`, CPM (`Directory.Packages.props`), `scripts/publish.ps1`, GitHub Actions (`ci.yml`, `release.yml`) |

---

## Pré-requisitos

- **.NET 10 SDK**
- **Node.js 22+** (com `npm`)
- **WebView nativa do sistema operacional:**
  - **Windows:** WebView2 Runtime (já presente no Windows 11).
  - **Linux:** WebKitGTK.
  - **macOS:** WebKit (nativo).

---

## Início Rápido

### 1. Instalar dependências da UI

```powershell
cd src/Senda.Ui
npm install
```

### 2. Executar em modo desenvolvimento

**Opção A — Apenas UI no navegador (com `MockBackendBridge`):**

```powershell
cd src/Senda.Ui
npm run dev
```

**Opção B — Desktop completo com hot-reload (2 terminais):**

```powershell
# Terminal 1
cd src/Senda.Ui
npm run dev

# Terminal 2 (na raiz do repositório)
dotnet run --project src/Senda.Desktop -- --dev-url=http://localhost:5173 --devtools
```

**Opção C — Desktop com assets compilados:**

```powershell
cd src/Senda.Ui
npm run build
cd ../..
dotnet run --project src/Senda.Desktop
```

### 3. Executar testes e verificações de qualidade

```powershell
# Backend (.NET)
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
dotnet format Senda.slnx --verify-no-changes
dotnet build Senda.slnx --configuration Release -m:1
dotnet test Senda.slnx --configuration Release --no-build -m:1

# Frontend (Biome + TypeScript + Vitest + E2E Playwright)
cd src/Senda.Ui
npm run lint
npm run typecheck
npm run test
npm run build
npm run test:e2e
```

### 4. Publicar executáveis (Desktop e CLI)

```powershell
# Menu interativo
.\scripts\publish.ps1

# Exemplo não interativo (Windows x64 self-contained + pacote .zip para Desktop e CLI)
.\scripts\publish.ps1 -NonInteractive -Runtimes win-x64 -Targets desktop,cli -Version 1.0.0 -SelfContained -Zip
```

---

## Documentação

| Documento | Conteúdo |
|---|---|
| [Arquitetura](docs/architecture.md) | DAG de projetos, fluxos críticos, camadas de domínio, runner, motor de carga e UI |
| [Formato do Workspace](docs/workspace-format.md) | Estrutura de pastas, schemas JSON (`schemaVersion: 1`), segredos locais e segurança Git |
| [Protocolo IPC](docs/ipc-protocol.md) | Envelope JSON, códigos de erro, 48 métodos RPC e 7 eventos push |
| [Guia de Funcionalidades](docs/features-guide.md) | Uso detalhado do Editor, cURL, Runner, Load Test, Terminal e atalhos de teclado |
| [Guia da CLI Headless](docs/cli.md) | Uso do executável `senda` (`run`/`load`), flags, formatos de saída, exit codes e CI/CD |
| [Guia de Desenvolvimento](docs/development.md) | Setup, flags/variáveis de ambiente, build, testes, publicação e convenções de código |
