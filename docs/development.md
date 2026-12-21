# Guia de Desenvolvimento e Publicação

Este documento cobre configuração do ambiente, modos de execução, flags do host Desktop, build, testes, empacotamento multiplataforma e convenções de código.

---

## 1. Estrutura do Repositório

```text
.
├── Directory.Build.props       # TargetFramework net10.0, Nullable, AnalysisLevel=latest-recommended
├── Directory.Packages.props    # Central Package Management (CPM)
├── Senda.slnx                  # Solution XML moderna (.NET 10)
├── .editorconfig               # Estilo C# (Allman, file-scoped namespaces, 4 espaços, LF)
├── scripts/
│   └── publish.ps1             # Script interativo / CLI para build e publish multi-RID
├── src/
│   ├── Senda.Core/
│   ├── Senda.Persistence/
│   ├── Senda.Runner/
│   ├── Senda.Application/
│   ├── Senda.Desktop/          # Recebe o build da UI em wwwroot/
│   └── Senda.Ui/               # React 19 + Vite 6 + Tailwind v4
├── tests/
│   ├── Senda.Core.Tests/
│   ├── Senda.Persistence.Tests/
│   ├── Senda.Runner.Tests/
│   ├── Senda.Application.Tests/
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

## 4. Build e Testes

### Backend (.NET 10)

```powershell
$env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
dotnet build Senda.slnx --no-restore -m:1
dotnet test Senda.slnx --no-build --no-restore -m:1
```

> Em ambientes com pouca RAM (ex.: 16 GB), prefira `-m:1` para evitar múltiplos compiladores pesados em paralelo. Se ocorrer bloqueio transitório de DLL em `obj/` (`CS2012`), execute `dotnet build-server shutdown` e repita o build.

### Frontend (`src/Senda.Ui`)

```powershell
cd src/Senda.Ui
npm run typecheck   # tsc --noEmit
npm run test        # vitest run
npm run build       # tsc --noEmit && vite build -> src/Senda.Desktop/wwwroot/
```

---

## 5. Publicação Multiplataforma (`scripts/publish.ps1`)

O script [publish.ps1](../scripts/publish.ps1) suporta os runtimes `win-x64`, `win-arm64`, `linux-x64`, `linux-arm64`, `osx-x64` e `osx-arm64`.

### Modo interativo (menu no terminal)

```powershell
.\scripts\publish.ps1
```

### Modo não interativo (CI / linha de comando)

```powershell
# Windows x64 self-contained + .zip
.\scripts\publish.ps1 -NonInteractive -Runtimes win-x64 -SelfContained -Zip

# Múltiplos runtimes com testes e limpeza prévia
.\scripts\publish.ps1 -NonInteractive -Runtimes win-x64,linux-x64 -SelfContained -RunTests -Clean -Zip
```

Parâmetros principais:
- `-Runtimes` (alias `-Runtime`): um ou mais RIDs alvo.
- `-Configuration`: `Release` (padrão) ou `Debug`.
- `-SelfContained`: inclui o runtime .NET no pacote.
- `-OutputDir`: pasta base de saída (padrão: `artifacts\publish`).
- `-SkipUiBuild`: pula `npm run build` (falha se `src\Senda.Desktop\wwwroot\index.html` não existir).
- `-RunTests`: executa Vitest e `dotnet test` antes de publicar.
- `-Clean`: limpa a pasta do RID antes de publicar.
- `-Zip`: gera `senda-<rid>-<mode>.zip`.
- `-NoRestore`: adiciona `--no-restore` ao `dotnet publish`.

---

## 6. Convenções de Código e Diretrizes

- **C# (`.NET 10`):**
  - `Nullable=enable`, `AnalysisLevel=latest-recommended`, `Deterministic=true`.
  - Chaves no estilo **Allman** (`{` em nova linha), *file-scoped namespaces*, indentação de 4 espaços, finais de linha LF (conforme `.editorconfig`).
  - Zero pacotes NuGet extras em `Senda.Core`, `Senda.Persistence`, `Senda.Runner` e `Senda.Application`.
  - Fazer cache de `JsonSerializerOptions` em campos `static readonly` (evita `CA1869`).
  - Sempre garantir `Dispose()` de `HttpMessageInvoker`, `SocketsHttpHandler`, `CancellationTokenSource` e `SemaphoreSlim` (`CA2000`).
- **TypeScript / React (`src/Senda.Ui`):**
  - TypeScript estrito, indentação de 2 espaços, tema escuro Tailwind `slate-950`.
  - Manter gráficos do módulo Load Test em SVG nativo para não inflar ainda mais o bundle JS.
- **Git & Segurança:**
  - Nunca commitar `.senda.local/`, tokens, segredos ou connection strings.
  - Em Windows PowerShell 5.1, scripts `.ps1` devem ser salvos em **UTF-8 com BOM**.
