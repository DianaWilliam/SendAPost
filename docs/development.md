# Guia de Desenvolvimento e Publicação

Este documento cobre configuração do ambiente, modos de execução, flags do host Desktop, build, testes, empacotamento multiplataforma e convenções de código.

---

## 1. Estrutura do Repositório

```text
.
├── .github/workflows/          # ci.yml (qualidade/E2E multiplataforma) e release.yml (releases por tag)
├── Directory.Build.props       # TargetFramework net10.0, Nullable, AnalysisLevel=latest-recommended
├── Directory.Packages.props    # Central Package Management (CPM)
├── Senda.slnx                  # Solution XML moderna (.NET 10)
├── .editorconfig               # Estilo C# (Allman, file-scoped namespaces, 4 espaços, LF) e TS/YAML (2 espaços)
├── scripts/
│   └── publish.ps1             # Script interativo / CLI multiplataforma para build e publish multi-RID
├── src/
│   ├── Senda.Core/
│   ├── Senda.Persistence/
│   ├── Senda.Runner/
│   ├── Senda.Application/
│   ├── Senda.Cli/              # CLI headless (AssemblyName=senda)
│   ├── Senda.Desktop/          # Recebe o build da UI em wwwroot/
│   └── Senda.Ui/               # React 19 + Vite + Tailwind v4 + Biome + Playwright E2E
├── tests/
│   ├── Senda.Core.Tests/
│   ├── Senda.Persistence.Tests/
│   ├── Senda.Runner.Tests/
│   ├── Senda.Application.Tests/
│   ├── Senda.Cli.Tests/
│   └── Senda.Desktop.Tests/
└── docs/
```

---

## 2. Modos de Execução em Desenvolvimento

### 2.1. UI isolada no browser (Mock IPC)

Útil para iterar rapidamente na interface sem compilar o host .NET:

```powershell
cd src/Senda.Ui
npm run dev
```

Abre o Vite em `http://localhost:5173`. Quando não detecta a WebView do Photino, `src/ipc/bridge.ts` ativa automaticamente o `MockBackendBridge` (incluindo simulação em tempo real do Runner e do Load Test).

### 2.2. Desktop completo com hot-reload

```powershell
# Terminal 1
cd src/Senda.Ui
npm run dev

# Terminal 2 (raiz do repositório)
dotnet run --project src/Senda.Desktop -- --dev-url=http://localhost:5173 --devtools
```

### 2.3. Desktop servindo assets compilados (`wwwroot/`)

```powershell
cd src/Senda.Ui
npm run build
cd ../..
dotnet run --project src/Senda.Desktop
```

---

## 3. Flags e Variáveis de Ambiente (`DesktopHostOptions`)

| Argumento CLI | Variável de Ambiente | Efeito |
|---|---|---|
| `--dev-url=<uri>` | `SENDA_DEV_URL` | Redireciona a WebView para um servidor dev local. Aceita **apenas** `http`/`https` em hosts de loopback (`localhost`, `127.0.0.1`, `[::1]`). |
| `--devtools` / `--devtools=true\|false` | `SENDA_DEVTOOLS` | Habilita ou desabilita DevTools da WebView (padrão: `true` em `DEBUG`, `false` em `RELEASE`). |
| — | `SENDA_CONFIG_DIR` | Sobrescreve o diretório base onde `global.senda.json` e `global.secrets.json` são armazenados. |

Valores booleanos aceitos para flags/variáveis: `1`/`true`/`yes` e `0`/`false`/`no`.

---

## 4. Build, Qualidade e Testes

### Backend (.NET 10)

```powershell
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
dotnet format Senda.slnx --verify-no-changes
dotnet build Senda.slnx --configuration Release -m:1
dotnet test Senda.slnx --configuration Release --no-build -m:1
dotnet run --project src/Senda.Cli --configuration Release --no-build -- --help
```

> Em ambientes com pouca RAM (ex.: 16 GB), prefira `-m:1` para evitar múltiplos compiladores pesados em paralelo. Se ocorrer bloqueio transitório de DLL em `obj/` (`CS2012`), execute `dotnet build-server shutdown` e repita o build.

### Frontend (`src/Senda.Ui`)

```powershell
cd src/Senda.Ui
npm run lint        # biome check src e2e
npm run typecheck   # tsc --noEmit
npm run test        # vitest run
npm run build       # tsc --noEmit && vite build -> src/Senda.Desktop/wwwroot/
```

Após `npm run build`, `src/Senda.Desktop/wwwroot/assets/mock-bridge-*.js` deve ser gerado como chunk isolado e **não** deve ser referenciado em `src/Senda.Desktop/wwwroot/index.html` nem em `src/Senda.Desktop/wwwroot/assets/index-*.js` (verificado automaticamente no CI).

### Testes E2E (Playwright)

Os testes E2E em `src/Senda.Ui/e2e/*.spec.ts` executam a UI compilada (`vite preview` na porta `4173`) usando o `MockBackendBridge`:

```powershell
cd src/Senda.Ui
npx playwright install chromium   # apenas na primeira vez (ou --with-deps no Linux)
npm run test:e2e
```

---

## 5. Publicação Multiplataforma e CI/CD

### Script local (`scripts/publish.ps1`)

O script [publish.ps1](../scripts/publish.ps1) funciona em Windows PowerShell 5.1 e PowerShell 7 (`pwsh` no Windows, Linux e macOS) para os runtimes `win-x64`, `win-arm64`, `linux-x64`, `linux-arm64`, `osx-x64` e `osx-arm64`.

#### Modo interativo (menu no terminal)

```powershell
.\scripts\publish.ps1
```

#### Modo não interativo (CI / linha de comando)

```powershell
# Windows x64 self-contained + .zip (Desktop e CLI)
.\scripts\publish.ps1 -NonInteractive -Runtimes win-x64 -Targets desktop,cli -Version 1.0.0 -SelfContained -Zip

# Linux x64 com testes, limpeza prévia e pacote .tar.gz
pwsh ./scripts/publish.ps1 -NonInteractive -Runtimes linux-x64 -Targets desktop,cli -Version 1.0.0-rc.1 -SelfContained -RunTests -Clean -Zip
```

Parâmetros principais:
- `-Runtimes` (alias `-Runtime`): um ou mais RIDs alvo.
- `-Targets` (alias `-Target`): `desktop`, `cli` ou ambos (`@('desktop', 'cli')` por padrão). Cada alvo é publicado em subdiretório isolado (`<OutputDir>/<rid>/desktop` e `<OutputDir>/<rid>/cli`).
- `-Version`: versão semver aplicada em `InformationalVersion` (e parte numérica `Major.Minor.Patch` aplicada em `Version`, preservando tags prerelease como `1.0.0-rc.1`). Padrão: `0.1.0`.
- `-Configuration`: `Release` (padrão) ou `Debug`.
- `-SelfContained`: inclui o runtime .NET no pacote (`Senda.Desktop` é publicado em diretório — nunca single-file — para manter compatibilidade com `Photino.NET` e `wwwroot/`).
- `-OutputDir`: pasta base de saída (padrão: `artifacts/publish`).
- `-SkipUiBuild`: pula `npm run build` (falha se `desktop` estiver nos alvos e `src/Senda.Desktop/wwwroot/index.html` não existir).
- `-RunTests`: executa Vitest e `dotnet test` antes de publicar.
- `-Clean`: limpa a pasta `<OutputDir>/<rid>/<target>` antes de publicar.
- `-Zip`: empacota cada alvo em `$OutputDir` como `sendapost-desktop-<version>-<rid>.(zip|tar.gz)` e `senda-cli-<version>-<rid>.(zip|tar.gz)` (`.zip` em `win-*`, `.tar.gz` em `linux-*`/`osx-*`).
- `-NoRestore`: adiciona `--no-restore` ao `dotnet publish`.

### Workflows GitHub Actions

- **CI ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml)):** executado em `push` e `pull_request` para `master`, com:
  - `dotnet-format-and-quality`: `dotnet format Senda.slnx --verify-no-changes`.
  - `dotnet-build-and-test`: matriz `[ubuntu-latest, windows-latest, macos-latest]` com build `Release`, testes e smoke test da CLI (`--help`).
  - `ui-quality-and-e2e`: Biome (`lint`), `typecheck`, Vitest, `build`, checagem automática do isolamento de `mock-bridge-*.js` e E2E com Playwright Chromium.
- **Release ([`.github/workflows/release.yml`](../.github/workflows/release.yml)):** acionado por tags `v*` (ou manualmente via `workflow_dispatch`):
  - Compila `Senda.Ui` uma única vez (`build-ui`).
  - Empacota `Senda.Desktop` e `Senda.Cli` para `win-x64`, `linux-x64`, `osx-arm64` e `osx-x64`.
  - Gera `SHA256SUMS.txt` e publica o GitHub Release com notas automáticas (marcando automaticamente como `prerelease` quando a tag contém `-`, como `v1.0.0-rc.1`).

---

## 6. Convenções de Código e Diretrizes

- **C# (`.NET 10`):**
  - `Nullable=enable`, `AnalysisLevel=latest-recommended`, `Deterministic=true`.
  - Chaves no estilo **Allman** (`{` em nova linha), *file-scoped namespaces*, indentação de 4 espaços, finais de linha LF (conforme `.editorconfig`).
  - Zero pacotes NuGet extras em `Senda.Core`, `Senda.Persistence`, `Senda.Runner` e `Senda.Application`.
  - Fazer cache de `JsonSerializerOptions` em campos `static readonly` (evita `CA1869`).
  - Sempre garantir `Dispose()` de `HttpMessageInvoker`, `SocketsHttpHandler`, `CancellationTokenSource` e `SemaphoreSlim` (`CA2000`).
- **TypeScript / React (`src/Senda.Ui`):**
  - TypeScript estrito, formatação e lint validados pelo **Biome** (`src/Senda.Ui/biome.json`: 2 espaços, aspas simples, largura 100), tema escuro Tailwind `slate-950`.
  - Strings visíveis ao usuário devem usar o motor i18n tipado em `src/Senda.Ui/src/i18n/` (`en.ts` e `ptBR.ts`, validados por `i18n.test.ts`).
  - Contratos IPC em `src/Senda.Ui/src/ipc/types.ts` precisam manter paridade 1:1 com `Senda.Application` (validada por `IpcContractSyncTests`).
  - Manter gráficos do módulo Load Test em SVG nativo para não inflar ainda mais o bundle JS.
- **Git & Segurança:**
  - Nunca commitar `.senda.local/`, tokens, segredos ou connection strings.
  - Em Windows PowerShell 5.1, scripts `.ps1` devem ser salvos em **UTF-8 com BOM**.
