# Guia de Funcionalidades

Este guia descreve o uso prático dos principais recursos disponíveis no SendAPost.

---

## 1. Editor HTTP, Abas e Requisições em Memória

- **Requisições efêmeras:** toda requisição nova (`+` na barra de abas, `Ctrl+N`, botão `New`, `Duplicate` ou `Import cURL`) nasce **em memória** e não polui o workspace até você salvar.
  - Abas efêmeras ficam persistidas por workspace em `localStorage` (`senda:ephemeral-drafts:v1`), sobrevivendo a reinicializações do app.
  - Ao salvar pela primeira vez (`Ctrl+S`), se não houver pasta pré-definida, o modal `SaveRequestModal` solicita nome e pasta de destino.
- **Autocomplete de Headers:**
  - Campo **Header Key** (`HeaderKeyInput`): sugere headers HTTP padrão combinados com headers já usados no workspace (com descrições curtas).
  - Campo **Header Value** (`TemplateInput`): sugere valores contextuais para o header atual, mantendo prioridade máxima para autocompletar variáveis `{{...}}`. Valores literais de headers sensíveis (`Authorization`, `Cookie`, `X-API-Key`) nunca são coletados do workspace.
- **Bodies suportados:** `none`, `raw`, `json` (com editor CodeMirror 6), `formUrlEncoded` e `multipart` (texto e arquivo).
- **Autenticação herdável (`Auth`):**
  - Configurável no nível de **Workspace**, **Pasta** ou **Requisição**, seguindo a herança `Workspace → Pastas ancestrais → Requisição`.
  - Tipos suportados: `Inherit` (herda do pai), `None`, `Bearer`, `Basic`, `ApiKey` (Header ou Query) e `OAuth2 Client Credentials` (obtenção e cache automático do token em memória).
  - Headers manuais (como `Authorization`) definidos na requisição têm precedência sobre a autenticação herdada.

---

## 2. Importar e Exportar cURL e Coleções

- **Importar coleções (Postman / OpenAPI):**
  - Via botão **Import** na barra lateral de coleções ou pela Command Palette (`ImportCollectionModal`).
  - Suporta **Postman v2.0/v2.1 JSON** e **OpenAPI 3.0/3.1 JSON**, com etapa de **Preview** (mostrando pastas, requisições e variáveis detectadas) antes de aplicar no workspace.
- **Importar cURL:**
  - Via botão na barra de coleções, menu da aba (`Import cURL...`) ou Command Palette.
  - **Detecção automática ao colar:** colar um comando começando com `curl` / `curl.exe` diretamente no campo de URL importa o comando automaticamente (substitui a aba ativa se estiver vazia ou abre uma nova aba em memória).
  - Suporta sintaxes Bash (`\`), PowerShell (`` ` ``) e CMD (`^`), preservando variáveis `{{...}}`.
- **Exportar:**
  - Botão **cURL** no `RequestPane` ou Command Palette.
  - Alternância entre modo **Resolved** (valores interpolados) e **Template (`{{...}}`)**.
  - Formatos **Bash / POSIX** (`curl`) e **PowerShell** (`curl.exe`).
  - Segredos permanecem mascarados como `***` por padrão; só aparecem se você ativar explicitamente **Reveal Secrets**.

---

## 3. Resposta Estruturada, Tabela e JSONPath

- **Visualização formatada:** destaque de sintaxe JSON/XML com métricas (`Status`, `TTFB`, `Total`, `Size`).
- **Tabela virtualizada (`Table`):** identifica automaticamente arrays de objetos JSON (e arrays/objetos candidatos) e renderiza um grid filtrável/ordenável usando `@tanstack/react-table` e `@tanstack/react-virtual`.
- **JSONPath Explorer:** consulta expressões RFC 9535 sobre o payload em cache e permite extrair valores com **1 clique** para variáveis de camada `Runtime`.

---

## 4. Variáveis em Camadas e Segredos

Precedência da menor para a maior prioridade:

```text
Global < Workspace < Environment < Request < DataFile (Runner/Load Test) < Runtime
```

- Use `{{nomeDaVariavel}}` na URL, query params, headers, auth ou body.
- **Variáveis dinâmicas (`{{$...}}`):** geradas a cada execução:
  - `{{$guid}}` / `{{$uuid}}` (GUID v4), `{{$timestamp}}`, `{{$timestampMs}}`, `{{$isoTimestamp}}`
  - `{{$randomInt}}` ou `{{$randomInt(min,max)}}`, `{{$randomHex}}` ou `{{$randomHex(length)}}`
  - `{{$randomEmail}}`, `{{$randomBool}}`
- O painel **Variables Drawer** mostra o valor efetivo e todas as camadas onde cada chave está definida.
- Variáveis marcadas como **Secret** ficam fora do Git (em `.senda.local/secrets.json` ou `global.secrets.json`) e mascaradas na UI. No Windows são criptografadas localmente via **DPAPI** (`enc:dpapi:v1:`); no Linux/macOS são gravadas com permissões restritas (`0600`).

---

## 5. Collection Runner Data-Driven

- Acesse pela aba **Runner** no topo (ou clicando no ícone de Play em uma pasta da árvore).
- Adicione 1 ou mais requisições, reordene passos e configure por passo:
  - **9 tipos de assertions:** `statusCodeEquals`, `statusCodeRange`, `maxDurationMs`, `headerExists`, `headerEquals`, `bodyContains`, `jsonPathExists`, `jsonPathEquals`, `jsonPathContains`.
  - **Extrações JSONPath** gravadas na camada `Runtime` para uso nos passos seguintes.
- **Data File opcional (`.json`):** array de objetos injetado linha a linha como camada `DataFile`.
- **Opções:** concorrência (`1–32`), delay entre requisições, política de falha (`ContinueAll`, `StopIterationOnFailure`, `StopRunOnFailure`), inclusão de variáveis `Runtime` da sessão e captura de snippet de resposta.
- **Relatórios:** exportação em **JSON** e **CSV**.

---

## 6. Testes de Carga e Performance

Acesse pela aba **Load Test** no topo, pelo ícone de pulso (`Activity`) em uma pasta da árvore ou pela Command Palette (`Open Load Test & Performance` / `Load Test Active Request`).

> **Exclusividade:** apenas uma execução pesada (`Runner` **ou** `Load Test`) roda por vez (`ExecutionGate`).

### Perfis de Carga

| Perfil | Descrição |
|---|---|
| `Fixed VUs` | Mantém `N` usuários virtuais em loop pela duração configurada |
| `Ramp-up` | Sobe linearmente de `Start VUs` até `Target VUs` durante `Ramp-up (s)` e sustenta por `Hold (s)` |
| `Stages` | Múltiplos estágios estilo k6 (`durationSeconds`, `targetVus`) com *scale-up* e *scale-down* gracioso. Inclui presets: **Smoke**, **Ramp & Hold**, **Spike** e **Stress Staircase** |
| `Target RPS` | Modelo aberto (taxa constante de requisições/s) limitado por `Max VUs`, reportando `Dropped Iterations` quando saturado |

### Limites Seguros

- **VUs:** `1–500` (alerta visual acima de `100 VUs`).
- **Target RPS:** `1–5000` (alerta visual acima de `1000 RPS`).
- **Duração total:** `1–3600s` (até `20` estágios).
- **Think Time / Iteration Delay:** `0–60.000 ms`.

### Otimização, Telemetria e Comparação

- **Badge `drain`:** indica que o step não possui extrações nem assertions de corpo — seu payload será drenado via `ArrayPool<byte>` sem alocar memória por resposta.
- **Opções:** `Cookies per VU` (isola `CookieContainer` por usuário virtual), `Session Runtime vars`, `Environment Override` e `Data File` (`Round Robin` ou `Random`).
- **Thresholds / SLOs:** regras globais ou por step sobre `p50`/`p90`/`p95`/`p99`/`avg`/`max`, `Error Rate`, `Avg RPS` e `Checks Pass Rate`, avaliadas ao vivo e no resumo final.
- **Gráficos SVG nativos (ticks de 1s):**
  1. **Latency Over Time (ms):** `p50`, `p95`, `p99` com tooltip no hover.
  2. **RPS, Active VUs & Errors:** `RPS` (eixo esquerdo), `Active VUs` (eixo direito) e barras de `Errors/s`.
- **Cenários versionáveis & Baseline:** salve cenários em `load-tests/*.load.json`. Execuções concluídas com ao menos 1 request são gravadas automaticamente em `.senda.local/load-history.json` (até 50), permitindo selecionar qualquer execução como **Baseline** para exibir deltas coloridos nos KPIs e por step.
- **Exportação:** relatórios em **JSON** e **CSV** (série temporal + resumo por step).

---

## 7. Histórico HTTP, Workspaces, Idioma e Terminal Git

- **Histórico HTTP (`HistoryPanel`):** acessível pelo botão de histórico no `TopBar` ou pela Command Palette. Registra execuções localmente com mascaramento automático de headers sensíveis (`Authorization`, `X-Api-Key`, `Cookie`) e segredos, oferece busca e filtro por método/status (`2xx`–`5xx`) e permite reabrir qualquer entrada em uma aba efêmera sem sobrescrever requisições salvas.
- **Idioma (`en` / `pt-BR`):** em **Configurações → Geral**, alterne entre **English** e **Português (Brasil)** com tradução imediata da interface (sem reiniciar), persistida em `global.senda.json`.
- **Mover requisições entre pastas:** drag & drop na árvore lateral ou modal `MoveRequestModal`.
- **Trocar de workspace:** dropdown `WorkspaceSwitcher` no topo (com guarda para alterações não salvas) ou Command Palette.
- **Reabertura automática:** ao abrir o SendAPost, o último workspace ativo é recarregado automaticamente (limpo apenas ao fechar o workspace explicitamente).
- **Terminal integrado (`Ctrl+\``):** executa comandos shell diretamente na pasta do workspace, com badge e ações rápidas de status Git.

---

## 8. Atalhos de Teclado

Conforme definido em `ShortcutsModal.tsx` (no macOS, `Ctrl` corresponde a `Cmd`):

| Categoria | Atalho | Ação |
|---|---|---|
| Navegação | `Ctrl+K` | Abrir Command Palette (Requests, Envs, Workspaces, Commands) |
| Navegação | `Ctrl+P` | Quick Open (mesmo que Command Palette) |
| Navegação | `Ctrl+Shift+P` | Command Palette filtrada para comandos (`>`) |
| Navegação | `Ctrl+W` (ou `Alt+W`) | Fechar aba ativa |
| Navegação | `Alt+← / Alt+→` | Alternar para aba anterior / próxima |
| Editor | `Ctrl+Enter` | Enviar requisição ativa (funciona dentro do editor de body) |
| Editor | `Ctrl+S` | Salvar requisição ativa |
| Editor | `Ctrl+N` | Criar nova requisição |
| Layout & Ajuda | `Ctrl+B` | Mostrar/ocultar barra lateral de coleções |
| Layout & Ajuda | `Ctrl+\`` | Mostrar/ocultar terminal integrado |
| Layout & Ajuda | `Ctrl+\` | Alternar layout lado a lado / empilhado |
| Layout & Ajuda | `Ctrl+/` | Abrir guia de atalhos de teclado |
