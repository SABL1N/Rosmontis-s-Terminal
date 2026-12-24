# 使用 PowerShell 7 编译。运行时不需要 SDK、PowerShell 或此目录。
param([string]$SdkPath='', [string]$OutputFolder='')
$ErrorActionPreference='Stop'
$appName='记忆终端'
$version='1.0.4402.50'
$expected='CE932A5FC2E49A050839434EEC3D31F8FF0B7CB8E2FFCC79CB541B256F4B1F2B'
$root=Split-Path $PSScriptRoot -Parent
$buildDir=Join-Path $root '构建'
if(!$OutputFolder){$OutputFolder=Join-Path $root '发布'}
# 优先使用随源码保存的运行库和许可文件。若缺失，回退到固定版本的 NuGet 包。
if(!$SdkPath){
    $local=Join-Path (Split-Path $PSScriptRoot -Parent) ("依赖\WebView2-"+$version)
    if(Test-Path -LiteralPath (Join-Path $local 'lib\net462\Microsoft.Web.WebView2.Core.dll')){$SdkPath=$local}
}
if(!$SdkPath){
    $SdkPath=Join-Path $buildDir ('WebView2-'+$version)
    New-Item -ItemType Directory -Force -Path $SdkPath | Out-Null
    $package=Join-Path $SdkPath 'webview.zip'
    if(!(Test-Path -LiteralPath $package)){
        Invoke-WebRequest -Uri "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg" -OutFile $package
    }
    if((Get-FileHash -LiteralPath $package).Hash -ne $expected){throw 'WebView2 SDK 校验失败。'}
    Expand-Archive -LiteralPath $package -DestinationPath $SdkPath -Force
}
$compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if(!(Test-Path -LiteralPath $compiler)){$compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe'}
$stage=Join-Path $buildDir ('中间文件\MemoBuild-'+[guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $OutputFolder | Out-Null
New-Item -ItemType Directory -Path $stage -Force | Out-Null
function Write-EmbeddedPage([string]$source,[string]$target) {
    # 按引用顺序分别打包两个页面，启动时只加载当前模式所需的资源。
    $html=Get-Content -LiteralPath (Join-Path $PSScriptRoot $source) -Encoding utf8 -Raw
    $assetPattern='<link rel="stylesheet" href="(?<file>[\w.-]+\.css)">|<script src="(?<file>[\w.-]+\.js)"></script>'
    $html=$html -creplace $assetPattern,{
        $file=$_.Groups['file'].Value
        $content=Get-Content -LiteralPath (Join-Path $PSScriptRoot $file) -Encoding utf8 -Raw
        if($file.EndsWith('.css')){"<style>$content</style>"}else{"<script>$content</script>"}
    }
    if($html -match '<script\s+src=|<link\s+rel="stylesheet"'){throw '仍有未嵌入的界面文件，请检查资源列表。'}
    [IO.File]::WriteAllText($target,$html,[Text.UTF8Encoding]::new($false))
}
$entry=Join-Path $stage 'memo.html'
$document=Join-Path $stage 'document.html'
$out=Join-Path $stage "$appName.exe"
$oldTemp,$oldTmp=$env:TEMP,$env:TMP
try {
    # 编译器的中间文件也放到本次构建目录，退出时恢复当前进程环境。
    $env:TEMP=$env:TMP=$stage
    Write-EmbeddedPage "$appName.html" $entry
    Write-EmbeddedPage '文档.html' $document
    $flags=@('/nologo','/target:winexe','/platform:anycpu','/codepage:65001','/optimize+','/r:System.Web.Extensions.dll','/r:System.Security.dll','/r:System.Drawing.dll','/r:System.Windows.Forms.dll',
        "/win32manifest:$PSScriptRoot\app.manifest","/win32icon:$PSScriptRoot\悬浮窗.ico","/out:$out","/resource:$entry,memo.html","/resource:$document,document.html")
    foreach($lib in 'Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll'){
        $path=Join-Path $SdkPath "lib\net462\$lib"
        $flags+="/r:$path"
        $flags+="/resource:$path,$lib"
    }
    foreach($arch in 'x64','x86','arm64'){
        $path=Join-Path $SdkPath "runtimes\win-$arch\native\WebView2Loader.dll"
        $flags+="/resource:$path,loader.$arch"
    }
    foreach($name in 'LICENSE.txt','NOTICE.txt'){$flags+="/resource:$SdkPath\$name,WebView2.$name"}
    foreach($skin in 'collab','school','casual'){
        $pose=Join-Path $PSScriptRoot "小人\$skin.motion"
        $flags+="/resource:$pose,$skin.motion"
    }
    $flags+="/resource:$PSScriptRoot\龙泡泡\dragon.motion,dragon.motion"
    foreach($demo in 'walk','nap','spice'){
        $flags+="/resource:$PSScriptRoot\龙泡泡\dragon.$demo.webp,dragon.$demo.webp"
    }
    $sources='独立版.cs','嵌入页面.cs','文档入口.cs','文档主题.cs','文档窗口.cs','文档链接.cs','Markdown文件.cs',
        '数据文件.cs','自动备份.cs','账密保护.cs','本地图片.cs','图片剪贴板.cs',
        '桌面悬浮.cs','全屏检测.cs','龙泡泡.cs','龙泡泡互动.cs','全局快捷键.cs',
        '探头小人.cs','本地模型.cs','动画播放.cs','帧调度.cs','小人悬浮.cs','小人行走.cs'
    foreach($file in $sources){$flags+=(Join-Path $PSScriptRoot $file)}
    & $compiler @flags
    if($LASTEXITCODE){throw '编译失败。'}
    $result=Join-Path $OutputFolder "$appName.exe"
    Copy-Item -LiteralPath $out -Destination $result -Force
    Get-Item -LiteralPath $result | Select-Object FullName,Length
} finally {
    $env:TEMP,$env:TMP=$oldTemp,$oldTmp
    foreach($file in $entry,$document,$out){if(Test-Path -LiteralPath $file){Remove-Item -LiteralPath $file}}
    Remove-Item -LiteralPath $stage
}
