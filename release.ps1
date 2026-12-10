# Build the installer and publish it as a GitHub release (the app updates itself from there).
# Usage: powershell -ExecutionPolicy Bypass -File release.ps1 -Notes "plain-English notes"
param([Parameter(Mandatory = $true)][string]$Notes)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$gh = 'C:\Program Files\GitHub CLI\gh.exe'
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
if (Test-Path dist) { Remove-Item dist -Recurse -Force }
npm run dist
if ($LASTEXITCODE -ne 0) { throw 'build failed' }
$exe = "dist\Abyss-Setup-$version.exe"
& $gh release create "v$version" $exe "$exe.blockmap" dist\latest.yml --repo UnluckyPersonForev/abyss --title "Abyss $version" --notes $Notes
if ($LASTEXITCODE -ne 0) { throw 'release failed' }
Write-Host "Released v$version"
