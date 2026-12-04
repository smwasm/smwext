param(
    [Parameter(Mandatory = $true)]
    [string]$ExtensionId,

    [string]$Configuration = "release"
)

$ErrorActionPreference = "Stop"

$ProjectRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$HostName = "com.smw.native"
$ExeName = "smwext-native.exe"
$HostExe = Join-Path $ProjectRoot "bin\windows-x64\$ExeName"
$TemplatePath = Join-Path $ProjectRoot "native-messaging-hosts\$HostName.json"
$GeneratedDir = Join-Path $ProjectRoot ".generated"
$GeneratedManifest = Join-Path $GeneratedDir "$HostName.json"

if (-not (Test-Path -LiteralPath $HostExe)) {
    throw "Native host executable not found: $HostExe. Run 'cargo build --release' in smwext/native-host first."
}

New-Item -ItemType Directory -Force -Path $GeneratedDir | Out-Null

$EscapedHostExe = $HostExe.Replace('\', '\\')
$manifest = Get-Content -Raw -LiteralPath $TemplatePath
$manifest = $manifest.Replace("REPLACE_WITH_ABSOLUTE_PATH_TO_SMWEXT_NATIVE_EXE", $EscapedHostExe)
$manifest = $manifest.Replace("REPLACE_WITH_EXTENSION_ID", $ExtensionId)
Set-Content -LiteralPath $GeneratedManifest -Value $manifest -Encoding UTF8

$RegistryPath = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$HostName"
New-Item -Path $RegistryPath -Force | Out-Null
Set-ItemProperty -Path $RegistryPath -Name "(default)" -Value $GeneratedManifest

Write-Host "Registered $HostName"
Write-Host "Manifest: $GeneratedManifest"
