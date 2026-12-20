$ErrorActionPreference = 'Stop'
$env:JAVA_HOME = Split-Path (Split-Path (Get-Command javac.exe).Source)
$tools = Join-Path $env:ANDROID_HOME 'build-tools\35.0.0'
$android = Join-Path $env:ANDROID_HOME 'platforms\android-35\android.jar'
$build = Join-Path $PSScriptRoot '..\build'
$work = Join-Path $build 'dvr'
New-Item -ItemType Directory -Force -Path $work | Out-Null
function Invoke-CheckedTool($Executable, [string[]]$ToolArguments) {
    & $Executable @ToolArguments
    if ($LASTEXITCODE -ne 0) {throw "$Executable failed"}
}
Push-Location $work
try {
    Invoke-CheckedTool javac.exe @('-encoding','UTF-8','--release','8','-cp',$android,'-d','.',"$PSScriptRoot\Main.java","$PSScriptRoot\Ring.java","$PSScriptRoot\Recorder.java","$PSScriptRoot\Channel.java")
    $classes=Get-ChildItem -LiteralPath local\roadlab\dvr -Filter "*.class"
    Invoke-CheckedTool "$tools\d8.bat" (@("--lib",$android,"--min-api","23","--output",".") + $classes.FullName)
    Invoke-CheckedTool "$tools\aapt2.exe" @('link','-I',$android,'--manifest',"$PSScriptRoot\AndroidManifest.xml",'-o','base.apk')
    Invoke-CheckedTool "$tools\aapt.exe" @('add','base.apk','classes.dex')
    Invoke-CheckedTool "$tools\zipalign.exe" @('-f','4','base.apk','aligned.apk')
    # Isolated test signing identity. No vehicle or existing app credentials.
    if (-not (Test-Path -LiteralPath '.\local-test.jks')) {
        Invoke-CheckedTool keytool.exe @('-genkeypair','-keystore','local-test.jks','-alias','test','-keyalg','RSA','-keysize','2048','-validity','3650','-dname','CN=RoadLab local test','-storepass','android','-keypass','android')
    }
    $apk = Join-Path $build 'RoadLab-DVR.apk'
    Invoke-CheckedTool "$tools\apksigner.bat" @('sign','--ks','local-test.jks','--ks-pass','pass:android','--out',$apk,'aligned.apk')
    Invoke-CheckedTool "$tools\apksigner.bat" @('verify','--verbose',$apk)
    Invoke-CheckedTool "$tools\aapt.exe" @('dump','permissions',$apk)
} finally {
    Pop-Location
}


