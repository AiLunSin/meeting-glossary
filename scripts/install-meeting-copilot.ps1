<#
.SYNOPSIS
    下载并静默安装会议副驾（Meeting Copilot）Windows 安装包。

.DESCRIPTION
    默认安装 v0.1.4 完整版（自带识别模型与内嵌 Python，装完即可转写）。
    下载后会用 Release 里的 SHA256SUMS.txt 校验，校验不过直接中止，不安装。

.PARAMETER Variant
    full = 完整版（约 60 MB，装完能直接转写）
    lite = 精简版（约 5 MB，转写要自备 Python 3 + vosk + 模型）

.PARAMETER Version
    要装的版本号，默认 0.1.4。

.PARAMETER InstallDir
    安装目录。不填就用安装包默认位置（当前用户的 LocalAppData）。
    路径含空格也可以，脚本会按 NSIS 的 /D 规则传参。

.PARAMETER SetupPath
    已经有安装包时直接指向它，跳过下载和校验。

.PARAMETER DownloadDir
    安装包存放目录，默认 %TEMP%\meeting-copilot-setup。

.EXAMPLE
    .\install-meeting-copilot.ps1
    装 v0.1.4 完整版到默认位置。

.EXAMPLE
    .\install-meeting-copilot.ps1 -Variant lite
    装精简版。

.EXAMPLE
    .\install-meeting-copilot.ps1 -InstallDir 'D:\Apps\MeetingCopilot'
    指定安装目录。

.EXAMPLE
    .\install-meeting-copilot.ps1 -SetupPath 'D:\下载\MeetingCopilot-0.1.4-full-x64-setup.exe'
    装本地已有的安装包。
#>
#Requires -Version 5.1
[CmdletBinding()]
param(
    [ValidateSet('full', 'lite')]
    [string]$Variant = 'full',

    [string]$Version = '0.1.4',

    [string]$InstallDir,

    [string]$SetupPath,

    [string]$DownloadDir = (Join-Path $env:TEMP 'meeting-copilot-setup'),

    [switch]$SkipVerify,

    [switch]$KeepDownload,

    # 只下载和校验，不执行安装。想先确认网络和校验值对不对时用。
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
# 进度条会让 Invoke-WebRequest 慢好几倍，下载期间关掉。
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Repo = 'AiLunSin/meeting-glossary'
$Tag = "v$Version"
$FileName = "MeetingCopilot-$Version-$Variant-x64-setup.exe"
$BaseUrl = "https://github.com/$Repo/releases/download/$Tag"

function Write-Step {
    param([string]$Text)
    Write-Host ''
    Write-Host "== $Text" -ForegroundColor Cyan
}

function Write-Info {
    param([string]$Text)
    Write-Host "   $Text"
}

# 取 Release 里的小文本（SHA256SUMS.txt）。和下载一样优先走 curl，避开
# Invoke-WebRequest 在受限网络下的各种毛病。
function Get-ReleaseText {
    param([string]$Url)

    $curl = Get-Command curl.exe -ErrorAction SilentlyContinue
    if ($curl) {
        # 不加 --show-error：失败提示由退出码给出，免得 stderr 撞上 Stop 偏好。
        $lines = & $curl.Source '-L' '--fail' '--silent' '--ssl-no-revoke' '--connect-timeout' '30' $Url
        if ($LASTEXITCODE -ne 0) {
            throw "取 $Url 失败（curl 退出码 $LASTEXITCODE）"
        }
        return ($lines -join "`n")
    }

    $response = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 60
    return $response.Content
}

# 下载安装包。优先用系统自带的 curl.exe：有进度条、会重试，比 PS 5.1 的
# Invoke-WebRequest 可靠（后者下大文件既没进度也不一定抛得出错）。
function Save-RemoteFile {
    param([string]$Url, [string]$OutFile)

    $curl = Get-Command curl.exe -ErrorAction SilentlyContinue
    if ($curl) {
        $curlArgs = @(
            '-L',
            '--fail',
            '--retry', '3',
            '--retry-delay', '2',
            '--connect-timeout', '30',
            # 代理或受限网络下 Windows 的 schannel 常报 CRYPT_E_NO_REVOCATION_CHECK，
            # 跳过吊销检查；证书链仍然验证，完整性另有 SHA256 兜底。
            '--ssl-no-revoke',
            '--progress-bar',
            '-o', $OutFile,
            $Url
        )
        # 进度条走 stderr，而脚本把 $ErrorActionPreference 设成了 Stop，
        # 那样每刷一行进度都会被当成终止错误。调用期间临时放宽。
        $savedPreference = $ErrorActionPreference
        $ErrorActionPreference = 'Continue'
        try {
            & $curl.Source @curlArgs
            $exitCode = $LASTEXITCODE
        }
        finally {
            $ErrorActionPreference = $savedPreference
        }
        if ($exitCode -ne 0) {
            throw "下载失败：curl 退出码 $exitCode（网络不通或代理拦截）。"
        }
        return
    }

    Write-Warning '没找到 curl.exe，改用 WebClient 下载，过程中没有进度显示。'
    $client = New-Object System.Net.WebClient
    $client.Headers.Add('User-Agent', 'meeting-copilot-installer')
    try {
        $client.DownloadFile($Url, $OutFile)
    }
    catch {
        throw "下载失败：$($_.Exception.Message)"
    }
    finally {
        $client.Dispose()
    }
}

# 从 SHA256SUMS.txt 里取出目标文件那一行。格式是 "<hash>  <文件名>"。
function Get-ExpectedHash {
    param([string]$SumsText, [string]$Name)
    foreach ($line in $SumsText -split "`n") {
        $trimmed = $line.Trim()
        if ($trimmed.Length -eq 0) { continue }
        $parts = $trimmed -split '\s+', 2
        if ($parts.Count -eq 2 -and $parts[1].Trim() -eq $Name) {
            return $parts[0].ToLowerInvariant()
        }
    }
    return $null
}

# 安装完成后从卸载项里找安装位置，找不到再退回默认目录。
# 注意：卸载项的 InstallLocation 可能是带引号的旧值，也可能指向已经不存在的位置，
# 所以统一去引号、用 Combine 拼路径，单条坏数据不能把整个脚本带崩。
function Find-InstalledExe {
    $exeName = 'meeting-copilot-desktop.exe'
    $roots = @()

    $uninstallKeys = @(
        'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
        'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*'
    )
    foreach ($key in $uninstallKeys) {
        $entries = Get-ItemProperty -Path $key -ErrorAction SilentlyContinue |
            Where-Object { $_.DisplayName -like '*Meeting*Copilot*' }
        foreach ($entry in $entries) {
            $location = "$($entry.InstallLocation)".Trim().Trim('"')
            if (-not [string]::IsNullOrWhiteSpace($location)) {
                $roots += $location
            }
        }
    }

    if ($InstallDir) { $roots += $InstallDir }
    $roots += (Join-Path $env:LOCALAPPDATA 'Meeting Copilot')
    $roots += (Join-Path $env:LOCALAPPDATA '会议副驾 Meeting Copilot')
    $roots += (Join-Path $env:ProgramFiles 'Meeting Copilot')

    foreach ($root in $roots) {
        if ([string]::IsNullOrWhiteSpace($root)) { continue }
        try {
            $candidate = [System.IO.Path]::Combine($root, $exeName)
        }
        catch {
            continue
        }
        if (Test-Path -LiteralPath $candidate) { return $candidate }
    }
    return $null
}

# 默认装到当前用户的标准位置。这里显式给出 /D，是为了不被卸载项里残留的旧
# InstallLocation 带偏——曾经有个值带引号、还指向项目的 .tmp 测试目录，
# 安装器照着那个值把包装进了临时目录。
if (-not $InstallDir) {
    $InstallDir = Join-Path $env:LOCALAPPDATA 'Meeting Copilot'
}

Write-Host '会议副驾安装脚本' -ForegroundColor Green
Write-Host "版本 v$Version / 变体 $Variant / 目标 $InstallDir"

if (-not [Environment]::Is64BitOperatingSystem) {
    throw '这个安装包只有 64 位版本，当前系统不是 64 位。'
}

$existing = Find-InstalledExe
if ($existing) {
    $existingVersion = (Get-Item -LiteralPath $existing).VersionInfo.ProductVersion
    Write-Host ''
    Write-Host "   检测到已有安装：$existing（$existingVersion）" -ForegroundColor Yellow
    Write-Host "   这次装到：$InstallDir；旧的那份建议装完手动卸载，免得两份并存。" -ForegroundColor Yellow
}

# ---------- 1. 准备安装包 ----------
if ($SetupPath) {
    if (-not (Test-Path -LiteralPath $SetupPath)) {
        throw "找不到安装包：$SetupPath"
    }
    $SetupFile = (Resolve-Path -LiteralPath $SetupPath).Path
    Write-Step "使用本地安装包"
    Write-Info $SetupFile
}
else {
    New-Item -ItemType Directory -Force -Path $DownloadDir | Out-Null
    $SetupFile = Join-Path $DownloadDir $FileName
    $Url = "$BaseUrl/$FileName"

    if (Test-Path -LiteralPath $SetupFile) {
        # 上次下载被中断会留下半截文件，明显偏小就直接丢掉重下。
        $leftover = (Get-Item -LiteralPath $SetupFile).Length
        if ($leftover -lt 1MB) {
            Write-Step '上次留下的文件不完整，重新下载'
            Remove-Item -LiteralPath $SetupFile -Force
        }
        else {
            Write-Step '发现上次下载的安装包，先校验再决定是否复用'
            Write-Info "$SetupFile（$([math]::Round($leftover / 1MB, 1)) MB）"
        }
    }
    if (-not (Test-Path -LiteralPath $SetupFile)) {
        Write-Step "下载 $FileName"
        Write-Info $Url
        if ($Variant -eq 'full') {
            Write-Host '   完整版约 60 MB，视网络情况可能要几分钟；下面是进度条，卡住不动才算异常。'
        }
        else {
            Write-Host '   精简版约 5 MB。'
        }
        $clock = [Diagnostics.Stopwatch]::StartNew()
        try {
            Save-RemoteFile -Url $Url -OutFile $SetupFile
        }
        catch {
            if (Test-Path -LiteralPath $SetupFile) { Remove-Item -LiteralPath $SetupFile -Force }
            throw "$($_.Exception.Message)`n可以手动从 $BaseUrl 下载，再用 -SetupPath 指定本地文件。"
        }
        $clock.Stop()
        $mb = [math]::Round((Get-Item -LiteralPath $SetupFile).Length / 1MB, 1)
        Write-Info "下载完成：$mb MB，用时 $([math]::Round($clock.Elapsed.TotalSeconds, 0)) 秒"
    }
}

# ---------- 2. 校验 ----------
if (-not $SkipVerify) {
    Write-Step '校验 SHA256'
    $actual = (Get-FileHash -LiteralPath $SetupFile -Algorithm SHA256).Hash.ToLowerInvariant()
    $expected = $null

    if ($SetupPath) {
        Write-Info '本地安装包没有随包校验值，跳过比对'
        Write-Info "实际 SHA256：$actual"
    }
    else {
        try {
            $sumsText = Get-ReleaseText -Url "$BaseUrl/SHA256SUMS.txt"
            $expected = Get-ExpectedHash -SumsText $sumsText -Name $FileName
        }
        catch {
            Write-Warning "取不到 SHA256SUMS.txt（$($_.Exception.Message)），本次只记录实际值"
        }

        if ($expected) {
            if ($expected -ne $actual) {
                # 下到一半断网会留下坏文件，留着下次还会被复用，直接删掉。
                if (-not $SetupPath -and (Test-Path -LiteralPath $SetupFile)) {
                    Remove-Item -LiteralPath $SetupFile -Force
                }
                throw "校验不通过，已停止安装。`n期望：$expected`n实际：$actual`n不完整的文件已删除，重新运行脚本会再下一次。"
            }
            Write-Info '校验通过'
        }
        else {
            Write-Info "没有可比的期望值，实际 SHA256：$actual"
        }
    }
}

# ---------- 3. 安装 ----------
if ($DryRun) {
    Write-Step '试运行：跳过安装'
    Write-Info "安装包：$SetupFile"
    Write-Info "将要执行：$SetupFile /S$(if ($InstallDir) { " /D=$InstallDir" })"
    Write-Host ''
    Write-Host '下载与校验都正常，去掉 -DryRun 就会开始安装。' -ForegroundColor Green
    exit 0
}

Write-Step '静默安装'
# 解开「来自网络」的标记，减少 SmartScreen 的额外拦截。
try { Unblock-File -LiteralPath $SetupFile -ErrorAction Stop } catch { }

$argumentLine = '/S'
if ($InstallDir) {
    # NSIS 的 /D 必须是最后一个参数，且不加引号、直到底行尾。
    $argumentLine = "$argumentLine /D=$InstallDir"
}

$process = Start-Process -FilePath $SetupFile -ArgumentList $argumentLine -Wait -PassThru
$code = $process.ExitCode

if ($code -ne 0) {
    Write-Host ''
    Write-Host "安装程序返回 $code，没有装成。" -ForegroundColor Red
    if ($code -eq 2) {
        Write-Info '退出码 2 通常是被 SmartScreen、Defender 或企业策略拦下，也可能是安装程序被取消。'
        Write-Info '可以手动双击这个安装包试一次，点「更多信息 → 仍要运行」；'
        Write-Info '或者先看 Windows 安全中心的「保护历史记录」里有没有这次的拦截记录。'
        Write-Info "安装包还在：$SetupFile"
    }
    else {
        Write-Info "安装包：$SetupFile"
    }
    exit $code
}

# ---------- 4. 确认结果 ----------
Write-Step '确认安装结果'
# 这一步只是核对，出任何岔子都不该让整个安装看起来像失败。
try {
    $exe = Find-InstalledExe
}
catch {
    $exe = $null
    Write-Warning "找安装位置时出错：$($_.Exception.Message)"
}

if (-not $exe) {
    Write-Warning "安装程序返回成功，但没在预期位置找到主程序。可以直接看：$InstallDir"
}
else {
    $version = (Get-Item -LiteralPath $exe).VersionInfo.ProductVersion
    Write-Info "主程序：$exe"
    Write-Info "版本：$version"
    if ($version -and $version -ne $Version) {
        Write-Warning "装上的版本是 $version，和预期的 $Version 不一致。"
    }

    Write-Host ''
    Write-Host '装好了。启动方式：' -ForegroundColor Green
    Write-Info "直接运行：& '$exe'"
    Write-Info '或在开始菜单搜「会议副驾」。'
    if ($Variant -eq 'lite') {
        Write-Host ''
        Write-Host '精简版没有识别模型：转写要自备 Python 3、vosk 和模型；' -ForegroundColor Yellow
        Write-Host '只想查词的话不影响。要装完整版：' -ForegroundColor Yellow
        Write-Info '.\install-meeting-copilot.ps1 -Variant full'
    }
}

# ---------- 5. 收尾 ----------
if (-not $KeepDownload -and -not $SetupPath) {
    try {
        Remove-Item -LiteralPath $SetupFile -Force
        Write-Host ''
        Write-Info '已删除下载的安装包（加 -KeepDownload 可保留）。'
    }
    catch { }
}
