<#
.SYNOPSIS
    Menu interativo no terminal para build da UI e publicação do Senda.Desktop.

.DESCRIPTION
    Exibe um menu interativo no terminal para configurar um ou múltiplos Runtimes (RIDs),
    Configuration, Self-Contained, build da UI, execução de testes, limpeza,
    compactação em .zip, restore e diretório de saída.

    Também aceita parâmetros via linha de comando com -NonInteractive para
    execução direta sem abrir o menu.

.EXAMPLE
    .\scripts\publish.ps1

.EXAMPLE
    .\scripts\publish.ps1 -NonInteractive -Runtimes win-x64,linux-x64 -SelfContained -Zip

.EXAMPLE
    .\scripts\publish.ps1 -NonInteractive -Runtime win-x64 -Zip
#>
[CmdletBinding()]
param(
    [Alias('Runtime')]
    [ValidateSet('win-x64', 'win-arm64', 'linux-x64', 'linux-arm64', 'osx-x64', 'osx-arm64')]
    [string[]]$Runtimes = @('win-x64'),

    [ValidateSet('Release', 'Debug')]
    [string]$Configuration = 'Release',

    [switch]$SelfContained,

    [string]$OutputDir,

    [switch]$SkipUiBuild,

    [switch]$RunTests,

    [switch]$Clean,

    [switch]$Zip,

    [switch]$NoRestore,

    [switch]$NonInteractive
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$supportedRuntimes = @('win-x64', 'win-arm64', 'linux-x64', 'linux-arm64', 'osx-x64', 'osx-arm64')
$repoRoot = Split-Path -Parent $PSScriptRoot
$uiDir = Join-Path $repoRoot 'src\Senda.Ui'
$desktopProject = Join-Path $repoRoot 'src\Senda.Desktop\Senda.Desktop.csproj'
$solutionPath = Join-Path $repoRoot 'Senda.slnx'
$defaultOutputDir = Join-Path $repoRoot 'artifacts\publish'

function Resolve-OutputDir {
    param([string]$PathValue)

    if ([string]::IsNullOrWhiteSpace($PathValue)) {
        return $defaultOutputDir
    }
    if (-not [System.IO.Path]::IsPathRooted($PathValue)) {
        return Join-Path $repoRoot $PathValue
    }
    return $PathValue
}

function Format-Bool {
    param(
        [bool]$Value,
        [string]$TrueLabel = 'Sim',
        [string]$FalseLabel = 'Nao'
    )

    if ($Value) { return $TrueLabel }
    return $FalseLabel
}

function Invoke-Step {
    param(
        [Parameter(Mandatory)]
        [string]$Title,

        [Parameter(Mandatory)]
        [scriptblock]$Action
    )

    Write-Host ''
    Write-Host "==> $Title" -ForegroundColor Cyan
    & $Action
    if ($LASTEXITCODE -ne 0) {
        throw "Etapa falhou ($LASTEXITCODE): $Title"
    }
}

function Select-RuntimesMenu {
    param([string[]]$CurrentRuntimes)

    $selected = New-Object 'System.Collections.Generic.List[string]'
    foreach ($rid in $CurrentRuntimes) {
        if (-not $selected.Contains($rid)) {
            $selected.Add($rid)
        }
    }

    while ($true) {
        try { Clear-Host } catch { }

        Write-Host '============================================' -ForegroundColor DarkCyan
        Write-Host '      Selecionar Runtimes (Multi-RID)       ' -ForegroundColor Green
        Write-Host '============================================' -ForegroundColor DarkCyan
        for ($i = 0; $i -lt $supportedRuntimes.Count; $i++) {
            $rid = $supportedRuntimes[$i]
            $mark = if ($selected.Contains($rid)) { '[x]' } else { '[ ]' }
            $color = if ($selected.Contains($rid)) { 'Green' } else { 'Gray' }
            Write-Host ("  [{0}] {1} {2}" -f ($i + 1), $mark, $rid) -ForegroundColor $color
        }
        Write-Host '--------------------------------------------' -ForegroundColor DarkCyan
        Write-Host '  Digite um ou mais numeros (ex: 1 ou 1,3,5)' -ForegroundColor Gray
        Write-Host '  [A] Selecionar todos   [N] Limpar selecao' -ForegroundColor Gray
        Write-Host '  [Enter/0] Confirmar e voltar' -ForegroundColor Cyan
        Write-Host '============================================' -ForegroundColor DarkCyan

        $raw = (Read-Host 'Opcao').Trim().ToUpperInvariant()

        if ($raw -eq '0' -or [string]::IsNullOrWhiteSpace($raw)) {
            if ($selected.Count -eq 0) {
                Write-Host 'Selecione pelo menos um runtime antes de voltar.' -ForegroundColor Yellow
                Start-Sleep -Milliseconds 900
                continue
            }
            return ($selected | Where-Object { $supportedRuntimes -contains $_ })
        }

        if ($raw -eq 'A') {
            $selected.Clear()
            foreach ($rid in $supportedRuntimes) {
                $selected.Add($rid)
            }
            continue
        }

        if ($raw -eq 'N') {
            $selected.Clear()
            continue
        }

        $tokens = $raw -split '[,;\s]+' | Where-Object { -not [string]::IsNullOrWhiteSpace($_) }
        $anyInvalid = $false

        foreach ($token in $tokens) {
            $index = 0
            if ([int]::TryParse($token, [ref]$index) -and $index -ge 1 -and $index -le $supportedRuntimes.Count) {
                $rid = $supportedRuntimes[$index - 1]
                if ($selected.Contains($rid)) {
                    [void]$selected.Remove($rid)
                }
                else {
                    $selected.Add($rid)
                }
            }
            else {
                $anyInvalid = $true
            }
        }

        if ($anyInvalid) {
            Write-Host 'Um ou mais valores informados sao invalidos.' -ForegroundColor Yellow
            Start-Sleep -Milliseconds 800
        }
    }
}

function Invoke-Publish {
    param(
        [hashtable]$Config
    )

    $selectedRuntimes = @($Config.Runtimes | Select-Object -Unique)
    if ($selectedRuntimes.Count -eq 0) {
        throw 'Nenhum runtime selecionado.'
    }

    $resolvedOutDir = Resolve-OutputDir -PathValue $Config.OutputDir
    $modeLabel = if ($Config.SelfContained) { 'self-contained' } else { 'framework-dependent' }

    Write-Host ''
    Write-Host 'Iniciando publish do Senda.Desktop...' -ForegroundColor Green
    Write-Host "  Runtimes       : $($selectedRuntimes -join ', ')"
    Write-Host "  Configuration  : $($Config.Configuration)"
    Write-Host "  Mode           : $modeLabel"
    Write-Host "  Output Base    : $resolvedOutDir"
    Write-Host "  Build da UI    : $(Format-Bool (-not $Config.SkipUiBuild))"
    Write-Host "  Rodar Testes   : $(Format-Bool $Config.RunTests)"
    Write-Host "  Limpar Destino : $(Format-Bool $Config.Clean)"
    Write-Host "  Gerar .zip     : $(Format-Bool $Config.Zip)"
    Write-Host "  No Restore     : $(Format-Bool $Config.NoRestore)"

    if ($Config.RunTests) {
        Invoke-Step -Title 'Executando testes da UI (Vitest)' -Action {
            Push-Location $uiDir
            try {
                npm run test
            }
            finally {
                Pop-Location
            }
        }

        Invoke-Step -Title 'Executando testes .NET' -Action {
            $env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
            dotnet test $solutionPath -c $Config.Configuration --disable-build-servers -m:1
        }
    }

    if (-not $Config.SkipUiBuild) {
        Invoke-Step -Title 'Compilando Senda.Ui (TypeScript + Vite)' -Action {
            Push-Location $uiDir
            try {
                npm run build
            }
            finally {
                Pop-Location
            }
        }
    }
    else {
        $wwwRootIndex = Join-Path $repoRoot 'src\Senda.Desktop\wwwroot\index.html'
        if (-not (Test-Path -LiteralPath $wwwRootIndex)) {
            throw "Build da UI foi pulado, mas '$wwwRootIndex' nao existe."
        }
    }

    $results = @()

    foreach ($rid in $selectedRuntimes) {
        $targetDir = Join-Path $resolvedOutDir $rid
        $zipPath = Join-Path $resolvedOutDir ("senda-$rid-$modeLabel.zip")

        if ($Config.Clean -and (Test-Path -LiteralPath $targetDir)) {
            Write-Host ''
            Write-Host "==> Limpando '$targetDir'" -ForegroundColor Cyan
            Remove-Item -LiteralPath $targetDir -Recurse -Force
        }

        if (-not (Test-Path -LiteralPath $targetDir)) {
            New-Item -ItemType Directory -Path $targetDir -Force | Out-Null
        }

        $publishArgs = @(
            'publish',
            $desktopProject,
            '-c', $Config.Configuration,
            '-r', $rid,
            '--self-contained', $(if ($Config.SelfContained) { 'true' } else { 'false' }),
            '-o', $targetDir,
            '--disable-build-servers',
            '-m:1'
        )

        if ($Config.NoRestore) {
            $publishArgs += '--no-restore'
        }

        Invoke-Step -Title "Publicando Senda.Desktop ($rid, $modeLabel)" -Action {
            $env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
            & dotnet @publishArgs
        }

        $publishedWwwRoot = Join-Path $targetDir 'wwwroot'
        if (-not (Test-Path -LiteralPath $publishedWwwRoot)) {
            throw "Pasta 'wwwroot' esperada nao foi encontrada em '$targetDir'."
        }

        if ($Config.Zip) {
            Write-Host ''
            Write-Host "==> Compactando '$zipPath'" -ForegroundColor Cyan
            if (Test-Path -LiteralPath $zipPath) {
                Remove-Item -LiteralPath $zipPath -Force
            }

            Compress-Archive -Path (Join-Path $targetDir '*') -DestinationPath $zipPath -CompressionLevel Optimal
        }

        $results += [pscustomobject]@{
            Runtime = $rid
            Folder  = $targetDir
            Archive = if ($Config.Zip) { $zipPath } else { $null }
        }
    }

    Write-Host ''
    Write-Host 'Publish concluido com sucesso!' -ForegroundColor Green
    foreach ($item in $results) {
        Write-Host "  [$($item.Runtime)] Pasta  : $($item.Folder)"
        if ($item.Archive) {
            Write-Host "  [$($item.Runtime)] Arquivo: $($item.Archive)"
        }
    }
}

$config = @{
    Runtimes      = @($Runtimes | Select-Object -Unique)
    Configuration = $Configuration
    SelfContained = [bool]$SelfContained
    OutputDir     = $OutputDir
    SkipUiBuild   = [bool]$SkipUiBuild
    RunTests      = [bool]$RunTests
    Clean         = [bool]$Clean
    Zip           = [bool]$Zip
    NoRestore     = [bool]$NoRestore
}

if ($NonInteractive) {
    Invoke-Publish -Config $config
    exit 0
}

while ($true) {
    try { Clear-Host } catch { }

    $resolvedBase = Resolve-OutputDir -PathValue $config.OutputDir
    $runtimesText = (@($config.Runtimes) -join ', ')
    $modeText = if ($config.SelfContained) { 'Sim (self-contained)' } else { 'Nao (framework-dependent)' }

    Write-Host '============================================' -ForegroundColor DarkCyan
    Write-Host '          Senda Desktop - Publish           ' -ForegroundColor Green
    Write-Host '============================================' -ForegroundColor DarkCyan
    Write-Host ("  [1] Runtimes (RID)       : {0}" -f $runtimesText)
    Write-Host ("  [2] Configuration        : {0}" -f $config.Configuration)
    Write-Host ("  [3] Self-Contained       : {0}" -f $modeText)
    Write-Host ("  [4] Build da UI          : {0}" -f (Format-Bool (-not $config.SkipUiBuild)))
    Write-Host ("  [5] Rodar Testes         : {0}" -f (Format-Bool $config.RunTests))
    Write-Host ("  [6] Limpar pasta destino : {0}" -f (Format-Bool $config.Clean))
    Write-Host ("  [7] Compactar em .zip    : {0}" -f (Format-Bool $config.Zip))
    Write-Host ("  [8] Pular restore        : {0}" -f (Format-Bool $config.NoRestore))
    Write-Host ("  [9] Pasta de saida base  : {0}" -f $resolvedBase)
    Write-Host '--------------------------------------------' -ForegroundColor DarkCyan
    Write-Host ("  [P] Publicar agora ({0} runtime(s))" -f @($config.Runtimes).Count) -ForegroundColor Green
    Write-Host '  [Q] Sair' -ForegroundColor Gray
    Write-Host '============================================' -ForegroundColor DarkCyan

    $option = (Read-Host 'Escolha uma opcao').Trim().ToUpperInvariant()

    switch ($option) {
        '1' {
            $config.Runtimes = @(Select-RuntimesMenu -CurrentRuntimes $config.Runtimes)
        }
        '2' {
            $config.Configuration = if ($config.Configuration -eq 'Release') { 'Debug' } else { 'Release' }
        }
        '3' {
            $config.SelfContained = -not $config.SelfContained
        }
        '4' {
            $config.SkipUiBuild = -not $config.SkipUiBuild
        }
        '5' {
            $config.RunTests = -not $config.RunTests
        }
        '6' {
            $config.Clean = -not $config.Clean
        }
        '7' {
            $config.Zip = -not $config.Zip
        }
        '8' {
            $config.NoRestore = -not $config.NoRestore
        }
        '9' {
            Write-Host ''
            Write-Host "Diretorio base atual: $resolvedBase" -ForegroundColor Gray
            $newOut = Read-Host 'Novo diretorio base (Enter para restaurar padrao)'
            $config.OutputDir = if ([string]::IsNullOrWhiteSpace($newOut)) { '' } else { $newOut.Trim() }
        }
        'P' {
            try {
                Invoke-Publish -Config $config
            }
            catch {
                Write-Host ''
                Write-Host "ERRO: $($_.Exception.Message)" -ForegroundColor Red
            }

            Write-Host ''
            $null = Read-Host 'Pressione Enter para voltar ao menu'
        }
        'Q' {
            Write-Host 'Saindo sem publicar.' -ForegroundColor Gray
            exit 0
        }
        default {
            Write-Host 'Opcao invalida.' -ForegroundColor Yellow
            Start-Sleep -Milliseconds 700
        }
    }
}
