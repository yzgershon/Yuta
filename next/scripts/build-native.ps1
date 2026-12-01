param([ValidateSet('arm64','x64')][string[]]$Architecture=@('arm64','x64'))
$ErrorActionPreference='Stop'
$projectRoot=Split-Path $PSScriptRoot -Parent
$dotnet=Join-Path $env:USERPROFILE '.dotnet/dotnet.exe'
if (!(Test-Path -LiteralPath $dotnet)) { $dotnet='dotnet' }
$projects=@{native='native/Notch.Native.csproj';darch='darch/Notch.Darch.csproj';hook='agent-hook/Notch.Hook.csproj';flow='vendor/GatedVoice/GatedVoice.csproj'}
foreach($arch in $Architecture) {
 foreach($key in @('native','darch','hook','flow')) {
  $destination=Join-Path $projectRoot "artifacts/payload/win-$arch/$key"
  & $dotnet publish (Join-Path $projectRoot $projects[$key]) -c Release -r "win-$arch" --self-contained true -p:PublishSingleFile=false -o $destination --nologo
  if ($LASTEXITCODE -ne 0) { throw "$key $arch publish failed" }
 }
 if ($arch -eq 'x64' -or [Runtime.InteropServices.RuntimeInformation]::OSArchitecture -eq 'Arm64') {
  foreach($check in @('--audio-self-test','--migration-self-test')) {
   & (Join-Path $projectRoot "artifacts/payload/win-$arch/native/Notch.Native.exe") $check
   if ($LASTEXITCODE -ne 0) { throw "$arch $check failed" }
  }
 } else { Write-Output "ARM64 cross-build: execute native checks on an ARM64 host." }
}
