# Guia da CLI Headless (`senda`)

A CLI headless **SendAPost** (`src/Senda.Cli`, executável `senda`) permite executar coleções HTTP e testes de carga diretamente pelo terminal ou em pipelines de **CI/CD**, sem depender da interface desktop.

Ela reutiliza o mesmo motor de resolução de variáveis, autenticação herdável (`Workspace → Folder → Request`), cache de OAuth2 Client Credentials, `CollectionRunner` e `LoadTestEngine` do aplicativo desktop, com **zero dependências NuGet externas**.

---

## 1. Pré-requisitos e Execução

- **.NET 10 SDK** (para execução via `dotnet run` ou build do código-fonte).

### Executar a partir do código-fonte

```powershell
dotnet run --project src/Senda.Cli -- --help
dotnet run --project src/Senda.Cli -- --version
```

### Publicar o binário `senda`

```powershell
# Windows x64 (self-contained)
dotnet publish src/Senda.Cli/Senda.Cli.csproj -c Release -r win-x64 --self-contained true -o ./artifacts/senda-win-x64

# Linux x64 (self-contained)
dotnet publish src/Senda.Cli/Senda.Cli.csproj -c Release -r linux-x64 --self-contained true -o ./artifacts/senda-linux-x64
```

Após publicar, invoque diretamente `./senda` (ou `senda.exe` no Windows).

---

## 2. Sintaxe Geral

```text
senda run <workspacePath> [opções]
senda load <workspacePath> --scenario <idOrNameOrPath> [opções]
senda --help
senda --version
```

| Comando | Descrição |
|---|---|
| `run <workspacePath>` | Carrega o workspace local e executa requisições via `CollectionRunner`. |
| `load <workspacePath>` | Carrega um cenário `*.load.json` do workspace e executa via `LoadTestEngine`. |
| `--help` / `-h` / `help` | Exibe ajuda rápida de uso e códigos de saída. |
| `--version` / `-v` / `version` | Exibe a versão atual da CLI (`senda 3.0.0`). |

---

## 3. Comando `senda run`

Executa todas as requisições do workspace ou um subconjunto filtrado por pasta/ID/nome/caminho.

### Opções

| Flag | Obrigatória | Padrão | Descrição |
|---|---|---|---|
| `--env <name>` | Não | *(nenhum)* | Nome ou ID do environment (`environments/*.env.json`) a ativar. |
| `--folder <relativePath>` | Não | *(todas)* | Filtra requisições pela pasta relativa. Pode ser repetida. |
| `--request <idOrPath>` | Não | *(todas)* | Filtra por ID, nome ou caminho relativo da requisição. Pode ser repetida. |
| `--data <jsonFile>` | Não | *(nenhum)* | Arquivo `.json` externo (array de objetos) para execução data-driven. |
| `--iterations <n>` | Não | `1` | Número de iterações (deve ser `>= 1`). |
| `--delay-ms <n>` | Não | `0` | Atraso entre requisições em milissegundos (deve ser `>= 0`). |
| `--bail` | Não | `false` | Interrompe a execução na primeira falha (`StopRunOnFailure`). |
| `--var <key=value>` | Não | *(nenhuma)* | Sobrescreve variável em camada `Runtime`. Pode ser repetida. |
| `--format <fmt>` | Não | `console` | Formato do relatório: `console`, `json`, `junit` ou `markdown` (`md`). |
| `--output <filePath>` | Não | *(stdout)* | Grava o relatório formatado no arquivo e imprime o resumo no `stdout`. |
| `--no-color` | Não | `false` | Desativa cores ANSI na saída. |

### Exemplos

```powershell
# Executar todo o workspace com um environment
senda run ./meu-workspace --env dev

# Filtrar por pastas e sobrescrever variáveis de ambiente em CI
senda run ./meu-workspace `
  --env staging `
  --folder collections/auth `
  --folder collections/users `
  --var baseUrl=https://api.staging.exemplo.com `
  --var apiToken=SEU_TOKEN `
  --bail

# Execução data-driven com relatório JUnit XML
senda run ./meu-workspace `
  --env qa `
  --data ./data/usuarios.json `
  --iterations 3 `
  --delay-ms 100 `
  --format junit `
  --output ./artifacts/junit.xml

# Relatório em Markdown pronto para PR / GITHUB_STEP_SUMMARY
senda run ./meu-workspace --env dev --format markdown --output ./artifacts/run-report.md

# Saída JSON direto no stdout
senda run ./meu-workspace --env dev --format json
```

---

## 4. Comando `senda load`

Executa um cenário de teste de carga (`load-tests/*.load.json`) e avalia todos os thresholds configurados.

### Opções

| Flag | Obrigatória | Padrão | Descrição |
|---|---|---|---|
| `--scenario <idOrNameOrPath>` | **Sim** | — | ID, nome ou caminho relativo do cenário `*.load.json`. |
| `--env <name>` | Não | *(do cenário)* | Nome ou ID do environment (sobrescreve o environment definido no cenário). |
| `--var <key=value>` | Não | *(nenhuma)* | Sobrescreve variável em camada `Runtime`. Pode ser repetida. |
| `--format <fmt>` | Não | `console` | Formato do relatório: `console`, `json`, `junit` ou `markdown` (`md`). |
| `--output <filePath>` | Não | *(stdout)* | Grava o relatório formatado no arquivo e imprime o resumo no `stdout`. |
| `--no-color` | Não | `false` | Desativa cores ANSI na saída. |

### Exemplos

```powershell
# Executar cenário de fumaça pelo nome do arquivo
senda load ./meu-workspace --scenario smoke.load.json --env staging

# Executar cenário com sobrescrita de host e saída JUnit
senda load ./meu-workspace `
  --scenario "API Stress" `
  --var baseUrl=https://perf.exemplo.com `
  --format junit `
  --output ./artifacts/load-junit.xml

# Gerar tabela Markdown com métricas (RPS, p50, p95, p99) e thresholds
senda load ./meu-workspace `
  --scenario smoke.load.json `
  --format markdown `
  --output ./artifacts/load-summary.md
```

---

## 5. Formatos de Saída

| Formato | Flag | Uso recomendado |
|---|---|---|
| Console | `--format console` | Leitura humana em terminal e logs de pipeline. |
| JSON | `--format json` | Automação, scripts e pós-processamento (`jq`, PowerShell). |
| JUnit XML | `--format junit` | Publicação de resultados de teste em GitHub Actions, Azure DevOps, GitLab CI e Jenkins (`<testsuites><testsuite><testcase>`). |
| Markdown | `--format markdown` (ou `md`) | Comentários em Pull Requests e `$GITHUB_STEP_SUMMARY`. |

> **Comportamento de `--output`:** quando `--output <filePath>` é informado, a CLI cria o diretório de destino (se necessário), grava o relatório no formato escolhido no arquivo e ainda imprime o resumo legível em formato `console` no `stdout`. Sem `--output`, o relatório formatado é escrito diretamente no `stdout`.

---

## 6. Códigos de Saída (Exit Codes)

A CLI retorna códigos determinísticos para integração em CI/CD:

| Código | Significado |
|---|---|
| `0` | Todas as execuções, chamadas HTTP (`< 400`), assertions e thresholds passaram. |
| `1` | Pelo menos uma chamada HTTP (`>= 400`), falha de transporte, assertion ou threshold falhou (ou execução cancelada / sem resumo). |
| `2` | Erro de argumentos, flag inválida, workspace/environment/cenário/data-file não encontrado ou erro de validação de entrada. |

---

## 7. Variáveis, Variáveis Dinâmicas e Autenticação

### Precedência de variáveis
A CLI monta a cadeia de escopos na seguinte ordem (da menor para a maior prioridade):

1. `Workspace` (`workspace.senda.json`)
2. `Environment` (`environments/*.env.json`, selecionado via `--env`)
3. `Request` (variáveis definidas na própria requisição)
4. `DataFile` (linha atual quando `--data` é informado)
5. `Runtime` (variáveis passadas via `--var key=value` e extrações em tempo de execução)

### Variáveis dinâmicas (`{{$...}}`)
Cada requisição/iteração avalia valores frescos automaticamente:

- `{{$guid}}` / `{{$uuid}}` — GUID v4 em lowercase.
- `{{$timestamp}}` — Unix epoch em segundos.
- `{{$timestampMs}}` — Unix epoch em milissegundos.
- `{{$isoTimestamp}}` — UTC ISO-8601 (`O`).
- `{{$randomInt}}` e `{{$randomInt(min,max)}}` — inteiro aleatório (padrão `0..1000`).
- `{{$randomHex}}` e `{{$randomHex(length)}}` — hexadecimal lowercase (padrão 16 chars, clamp `1..128`).
- `{{$randomEmail}}` — e-mail sintético (`user-<hex>@example.test`).
- `{{$randomBool}}` — `true` ou `false`.

### Autenticação e OAuth2
- A CLI resolve automaticamente a herança **`Workspace → Folder ancestrais → Request`**, respeitando `Inherit` e `None`.
- Headers definidos manualmente na requisição (como `Authorization`) têm precedência sobre a autenticação herdada.
- Para **`OAuth2ClientCredentials`**, o token é obtido automaticamente e mantido em cache em memória durante a execução (renovando quando faltar `< 30s` para expirar).

---

## 8. Integração com CI/CD

### Exemplo — GitHub Actions

```yaml
name: API Integration Tests

on:
  pull_request:
  push:
    branches: [main]

jobs:
  api-tests:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: actions/setup-dotnet@v4
        with:
          dotnet-version: '10.0.x'

      - name: Run SendAPost collection
        env:
          API_TOKEN: ${{ secrets.API_TOKEN }}
        run: |
          dotnet run --project src/Senda.Cli -- run ./workspace \
            --env staging \
            --var apiToken="$API_TOKEN" \
            --format junit \
            --output ./artifacts/senda-junit.xml \
            --no-color

      - name: Generate Markdown summary
        if: always()
        run: |
          dotnet run --project src/Senda.Cli -- run ./workspace \
            --env staging \
            --var apiToken="${{ secrets.API_TOKEN }}" \
            --format markdown >> "$GITHUB_STEP_SUMMARY"

      - name: Upload JUnit report
        if: always()
        uses: actions/upload-artifact@v4
        with:
          name: senda-junit
          path: ./artifacts/senda-junit.xml
```

### Exemplo — PowerShell (local / Azure DevOps)

```powershell
dotnet run --project src/Senda.Cli -- run ./workspace `
  --env qa `
  --var "apiToken=$env:API_TOKEN" `
  --format junit `
  --output ./artifacts/senda-junit.xml `
  --no-color

if ($LASTEXITCODE -ne 0) {
    throw "Testes da API falharam (exit code $LASTEXITCODE)."
}
```
