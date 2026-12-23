#requires -Version 7.0
param(
    [string]$SdkPath,
    [switch]$WithUi,
    [string]$Python = 'python'
)
$ErrorActionPreference = 'Stop'
if (!$IsWindows) { throw '需要在 Windows 上运行。' }

$root = Split-Path $PSScriptRoot -Parent
$src = Join-Path $root 'src'
$tests = Join-Path $src '测试'
$qa = Join-Path $root '构建\验证'
$release = Join-Path $root '发布'
$exe = Join-Path $release '记忆终端.exe'
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (!(Test-Path -LiteralPath $csc)) { $csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe' }
if ($SdkPath) { $SdkPath = (Resolve-Path -LiteralPath $SdkPath).Path }
if ($WithUi) { $Python = (Get-Command -Name $Python -CommandType Application | Select-Object -First 1).Source }

function Invoke-Checked([string]$Program, [string[]]$Arguments) {
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Program 退出码 $LASTEXITCODE" }
}

function Test-Native([string]$Name, [string[]]$Sources, [string[]]$Arguments = @()) {
    $file = Join-Path $qa "$Name.exe"
    Invoke-Checked $csc (@('/nologo', '/codepage:65001', "/out:$file", "测试\$($Name)测试.cs") + $Sources)
    Invoke-Checked $file $Arguments
}

function Test-Release {
    $source = Get-Content -LiteralPath (Join-Path $src '独立版.cs') -Raw -Encoding utf8
    if ($source -cnotmatch 'public const string Version\s*=\s*"(\d+\.\d+\.\d+)"') { throw '未找到程序版本号。' }
    $version = $Matches[1]
    $info = [Diagnostics.FileVersionInfo]::GetVersionInfo($exe)
    if ($info.ProductName -cne '记忆终端' -or $info.FileDescription -cne '记忆终端' -or
        $info.ProductVersion -cne $version -or $info.FileVersion -cne $version) {
        throw "EXE 属性不符，预期记忆终端 $version，实际为 $info"
    }
    $assembly = [Reflection.Assembly]::Load([IO.File]::ReadAllBytes($exe))
    foreach ($pair in @(@('WebView2.LICENSE.txt', 'licenses\WebView2-LICENSE.txt'), @('WebView2.NOTICE.txt', 'licenses\WebView2-NOTICE.txt'))) {
        $embedded = $assembly.GetManifestResourceStream($pair[0])
        if (!$embedded) { throw "程序缺少 $($pair[0])。" }
        try {
            if ((Get-FileHash -InputStream $embedded).Hash -ne (Get-FileHash -LiteralPath (Join-Path $root $pair[1])).Hash) {
                throw "$($pair[0]) 与仓库许可文件不一致。"
            }
        } finally { $embedded.Dispose() }
    }
    # 上游 MIT LICENSE 随发行包附上；改版 EXE 不再内嵌根许可文件。
    Write-Host "PASS $exe $version"
    return $assembly
}

function Test-Interface([Reflection.Assembly]$assembly) {
    # 直接测试发布文件内嵌的两个页面，不启动桌面应用。
    foreach ($page in 'memo.html', 'document.html') {
        $stream = $assembly.GetManifestResourceStream($page)
        if (!$stream) { throw "缺少内嵌页面 $page" }
        try {
            $file = [IO.File]::Create((Join-Path $qa $page))
            try { $stream.CopyTo($file) } finally { $file.Dispose() }
        } finally { $stream.Dispose() }
    }
    $memo = Join-Path $qa 'memo.html'
    $doc = Join-Path $qa 'document.html'
    $docTests = '文档窗口','文档标签','文档查找','文档导航','文档拖放','文档性能',
                '表格交互','表格行列','表格插入','表格图片','图片缩放','图片调度'
    $cases = Get-ChildItem -LiteralPath $tests -File -Filter '*.py' | Where-Object BaseName -ne '桌面模拟' | Sort-Object Name
    foreach ($case in $cases) {
        Write-Host "Playwright $($case.Name)"
        $pages = if ($case.BaseName -in '图片插入','主题同步') { $doc, $memo }
                 elseif ($case.BaseName -in $docTests) { $doc }
                 else { $memo }
        Invoke-Checked $Python (@('-B', $case.FullName) + $pages)
    }
    Write-Host "PASS Playwright $($cases.Count)"
}

New-Item -ItemType Directory -Force -Path $qa | Out-Null
$oldTemp, $oldTmp, $oldTmpDir, $oldUtf8 = $env:TEMP, $env:TMP, $env:TMPDIR, $env:PYTHONUTF8
Push-Location -LiteralPath $src
try {
    $env:TEMP = $env:TMP = $env:TMPDIR = $qa
    $env:PYTHONUTF8 = '1'
    $nodeTests = @(Get-ChildItem -LiteralPath $tests -File -Filter '*.cjs' | Sort-Object Name | Select-Object -ExpandProperty FullName)
    if (!$nodeTests.Count) { throw '未找到 Node 测试。' }
    Invoke-Checked 'node' (@('--test') + $nodeTests)

    & .\构建独立版.ps1 -SdkPath $SdkPath -OutputFolder $release | Out-Host
    $assembly = Test-Release
    Test-Native 'Markdown文件' @('Markdown文件.cs')
    Test-Native '文档链接' @('文档链接.cs')
    Test-Native '文档入口' @() @($exe)
    Test-Native '自动备份' @('/r:System.Web.Extensions.dll','/r:System.Security.dll','自动备份.cs','数据文件.cs','账密保护.cs')
    Test-Native '图片剪贴板' @('/r:System.Drawing.dll','/r:System.Windows.Forms.dll','图片剪贴板.cs')
    if ($WithUi) { Test-Interface $assembly }
} finally {
    Pop-Location
    $env:TEMP, $env:TMP, $env:TMPDIR, $env:PYTHONUTF8 = $oldTemp, $oldTmp, $oldTmpDir, $oldUtf8
}
