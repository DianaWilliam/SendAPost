<#
.SYNOPSIS
    Menu interativo e CLI multiplataforma para build da UI e publicacao do Senda.Desktop e Senda.Cli.

.DESCRIPTION
    Configura um ou multiplos Runtimes (RIDs), alvos (desktop e/ou cli), versao,
    Configuration, Self-Contained, build da UI, execucao de testes, limpeza,
    empacotamento (.zip no Windows e .tar.gz no Linux/macOS), restore e diretorio de saida.

    Tambem aceita parametros via linha de comando com -NonInteractive para
    execucao direta em pipelines de CI/CD.

.EXAMPLE
    .\scripts\publish.ps1

.EXAMPLE
    .\scripts\publish.ps1 -NonInteractive -Runtimes win-x64,linux-x64 -Targets desktop,cli -Version 1.0.0 -SelfContained -Zip

.EXAMPLE
    .\scripts\publish.ps1 -NonInteractive -Runtime win-x64 -Zip
#>
[CmdletBinding()]
param(
    [Alias('Runtime')]
    [ValidateSet('win-x64', 'win-arm64', 'linux-x64', 'linux-arm64', 'osx-x64', 'osx-arm64')]
    [string[]]$Runtimes = @('win-x64'),

    [Alias('Target')]
    [ValidateSet('desktop', 'cli')]
    [string[]]$Targets = @('desktop', 'cli'),

    [string]$Version = '0.1.0',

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

function Join-PathParts {
    param(
        [Parameter(Mandatory)]
        [string[]]$Parts
    )

    $result = $Parts[0]
    for ($i = 1; $i -lt $Parts.Length; $i++) {
        $result = Join-Path $result $Parts[$i]
    }
    return $result
}

$supportedRuntimes = @('win-x64', 'win-arm64', 'linux-x64', 'linux-arm64', 'osx-x64', 'osx-arm64')
$repoRoot = Split-Path -Parent $PSScriptRoot
$uiDir = Join-PathParts @($repoRoot, 'src', 'Senda.Ui')
$desktopProject = Join-PathParts @($repoRoot, 'src', 'Senda.Desktop', 'Senda.Desktop.csproj')
$cliProject = Join-PathParts @($repoRoot, 'src', 'Senda.Cli', 'Senda.Cli.csproj')
$wwwRootIndexPath = Join-PathParts @($repoRoot, 'src', 'Senda.Desktop', 'wwwroot', 'index.html')
$solutionPath = Join-Path $repoRoot 'Senda.slnx'
$defaultOutputDir = Join-PathParts @($repoRoot, 'artifacts', 'publish')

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

function Normalize-Version {
    param([string]$RawVersion)

    if ([string]::IsNullOrWhiteSpace($RawVersion)) {
        return '0.1.0'
    }

    $trimmed = $RawVersion.Trim()
    if ($trimmed.StartsWith('v', [System.StringComparison]::OrdinalIgnoreCase) -and $trimmed.Length -gt 1 -and [char]::IsDigit($trimmed[1])) {
        return $trimmed.Substring(1)
    }

    return $trimmed
}

function Get-NumericSemVer {
    param([string]$ResolvedVersion)

    if ($ResolvedVersion -match '^(\d+\.\d+\.\d+)(?:[-+].*)?$') {
        return $Matches[1]
    }

    return $null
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
    $global:LASTEXITCODE = 0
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

    $selectedTargets = @($Config.Targets | ForEach-Object { $_.ToLowerInvariant() } | Select-Object -Unique)
    if ($selectedTargets.Count -eq 0) {
        throw 'Nenhum target selecionado.'
    }

    $resolvedVersion = Normalize-Version -RawVersion $Config.Version
    $numericSemVer = Get-NumericSemVer -ResolvedVersion $resolvedVersion
    $resolvedOutDir = Resolve-OutputDir -PathValue $Config.OutputDir
    $modeLabel = if ($Config.SelfContained) { 'self-contained' } else { 'framework-dependent' }
    $includeDesktop = $selectedTargets -contains 'desktop'

    Write-Host ''
    Write-Host 'Iniciando publish do SendAPost...' -ForegroundColor Green
    Write-Host "  Runtimes       : $($selectedRuntimes -join ', ')"
    Write-Host "  Targets        : $($selectedTargets -join ', ')"
    Write-Host "  Version        : $resolvedVersion"
    Write-Host "  Configuration  : $($Config.Configuration)"
    Write-Host "  Mode           : $modeLabel"
    Write-Host "  Output Base    : $resolvedOutDir"
    Write-Host "  Build da UI    : $(Format-Bool ($includeDesktop -and (-not $Config.SkipUiBuild)))"
    Write-Host "  Rodar Testes   : $(Format-Bool $Config.RunTests)"
    Write-Host "  Limpar Destino : $(Format-Bool $Config.Clean)"
    Write-Host "  Empacotar      : $(Format-Bool $Config.Zip)"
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

    if ($includeDesktop) {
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
        elseif (-not (Test-Path -LiteralPath $wwwRootIndexPath)) {
            throw "Build da UI foi pulado, mas '$wwwRootIndexPath' nao existe."
        }
    }

    $results = @()

    foreach ($rid in $selectedRuntimes) {
        $ridBaseDir = Join-Path $resolvedOutDir $rid

        foreach ($target in $selectedTargets) {
            $targetDir = Join-Path $ridBaseDir $target
            $projectPath = if ($target -eq 'desktop') { $desktopProject } else { $cliProject }
            $projectLabel = if ($target -eq 'desktop') { 'Senda.Desktop' } else { 'Senda.Cli' }
            $archivePrefix = if ($target -eq 'desktop') { 'sendapost-desktop' } else { 'senda-cli' }
            $isWindowsRid = $rid.StartsWith('win-', [System.StringComparison]::OrdinalIgnoreCase)
            $archiveExt = if ($isWindowsRid) { 'zip' } else { 'tar.gz' }
            $archivePath = Join-Path $resolvedOutDir ("$archivePrefix-$resolvedVersion-$rid.$archiveExt")

            if ($Config.Clean -and (Test-Path -LiteralPath $targetDir)) {
                Write-Host ''
                Write-Host "==> Limpando '$targetDir'" -ForegroundColor Cyan
                Remove-Item -LiteralPath $targetDir -Recurse -Force
            }

            if (-not (Test-Path -LiteralPath $targetDir)) {
                New-Item -ItemType Directory -Path $targetDir -Force | Out-Null
            }

            # Senda.Desktop depende de Photino.NET + pasta wwwroot/ no diretorio de saida (nao usar single-file).
            $publishArgs = @(
                'publish',
                $projectPath,
                '-c', $Config.Configuration,
                '-r', $rid,
                '--self-contained', $(if ($Config.SelfContained) { 'true' } else { 'false' }),
                '-o', $targetDir,
                "-p:InformationalVersion=$resolvedVersion",
                '--disable-build-servers',
                '-m:1'
            )

            if ($null -ne $numericSemVer) {
                $publishArgs += "-p:Version=$numericSemVer"
            }

            if ($Config.NoRestore) {
                $publishArgs += '--no-restore'
            }

            Invoke-Step -Title "Publicando $projectLabel ($rid, $modeLabel)" -Action {
                $env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
                & dotnet @publishArgs
            }

            if ($target -eq 'desktop') {
                $publishedWwwRoot = Join-Path $targetDir 'wwwroot'
                if (-not (Test-Path -LiteralPath $publishedWwwRoot)) {
                    throw "Pasta 'wwwroot' esperada nao foi encontrada em '$targetDir'."
                }
            }

            if ($Config.Zip) {
                if (Test-Path -LiteralPath $archivePath) {
                    Remove-Item -LiteralPath $archivePath -Force
                }

                if ($isWindowsRid) {
                    Write-Host ''
                    Write-Host "==> Compactando '$archivePath'" -ForegroundColor Cyan
                    Compress-Archive -Path (Join-Path $targetDir '*') -DestinationPath $archivePath -CompressionLevel Optimal
                }
                else {
                    Invoke-Step -Title "Compactando '$archivePath'" -Action {
                        & tar -czf $archivePath -C $targetDir .
                    }
                }
            }

            $results += [pscustomobject]@{
                Runtime = $rid
                Target  = $target
                Folder  = $targetDir
                Archive = if ($Config.Zip) { $archivePath } else { $null }
            }
        }
    }

    Write-Host ''
    Write-Host 'Publish concluido com sucesso!' -ForegroundColor Green
    foreach ($item in $results) {
        Write-Host "  [$($item.Runtime) / $($item.Target)] Pasta  : $($item.Folder)"
        if ($item.Archive) {
            Write-Host "  [$($item.Runtime) / $($item.Target)] Arquivo: $($item.Archive)"
        }
    }
}

$config = @{
    Runtimes      = @($Runtimes | Select-Object -Unique)
    Targets       = @($Targets | ForEach-Object { $_.ToLowerInvariant() } | Select-Object -Unique)
    Version       = Normalize-Version -RawVersion $Version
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
    $targetsText = (@($config.Targets) -join ', ')
    $modeText = if ($config.SelfContained) { 'Sim (self-contained)' } else { 'Nao (framework-dependent)' }

    Write-Host '============================================' -ForegroundColor DarkCyan
    Write-Host '          SendAPost - Publish               ' -ForegroundColor Green
    Write-Host '============================================' -ForegroundColor DarkCyan
    Write-Host ("  [1]  Runtimes (RID)       : {0}" -f $runtimesText)
    Write-Host ("  [2]  Configuration        : {0}" -f $config.Configuration)
    Write-Host ("  [3]  Self-Contained       : {0}" -f $modeText)
    Write-Host ("  [4]  Build da UI          : {0}" -f (Format-Bool (-not $config.SkipUiBuild)))
    Write-Host ("  [5]  Rodar Testes         : {0}" -f (Format-Bool $config.RunTests))
    Write-Host ("  [6]  Limpar pasta destino : {0}" -f (Format-Bool $config.Clean))
    Write-Host ("  [7]  Compactar pacote     : {0}" -f (Format-Bool $config.Zip))
    Write-Host ("  [8]  Pular restore        : {0}" -f (Format-Bool $config.NoRestore))
    Write-Host ("  [9]  Pasta de saida base  : {0}" -f $resolvedBase)
    Write-Host ("  [10] Targets              : {0}" -f $targetsText)
    Write-Host ("  [11] Versao               : {0}" -f $config.Version)
    Write-Host '--------------------------------------------' -ForegroundColor DarkCyan
    Write-Host ("  [P]  Publicar agora ({0} runtime(s), {1} target(s))" -f @($config.Runtimes).Count, @($config.Targets).Count) -ForegroundColor Green
    Write-Host '  [Q]  Sair' -ForegroundColor Gray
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
        '10' {
            if ($config.Targets.Count -eq 2) {
                $config.Targets = @('desktop')
            }
            elseif ($config.Targets[0] -eq 'desktop') {
                $config.Targets = @('cli')
            }
            else {
                $config.Targets = @('desktop', 'cli')
            }
        }
        '11' {
            Write-Host ''
            Write-Host "Versao atual: $($config.Version)" -ForegroundColor Gray
            $newVersion = Read-Host 'Nova versao semver (ex: 1.0.0 ou 1.0.0-rc.1)'
            if (-not [string]::IsNullOrWhiteSpace($newVersion)) {
                $config.Version = Normalize-Version -RawVersion $newVersion
            }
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
