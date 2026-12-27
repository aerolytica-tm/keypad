# Runs write-firmware.py as administrator (one Windows prompt) and shows its log.
# powershell -File tools/install-elevated.ps1 -Drive E -Image build/keypad-firmware.bin
param([Parameter(Mandatory)][ValidatePattern('^[D-Z]$')][string]$Drive, [Parameter(Mandatory)][string]$Image, [ValidateSet('--check', '--write')][string]$Mode = '--check')
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$orig = (Get-ChildItem "$root\backups\firmware\*-original-firmware.bin")[0].FullName
$img = (Resolve-Path $Image).Path
$python = (Get-Command python -CommandType Application)[0].Source
$log = "$root\backups\write-log-$(Get-Date -Format 'yyyy-MM-dd-HHmmss').txt"
$cmd = "& '$python' -u '$root\tools\write-firmware.py' $Mode ${Drive}: '$root\firmware\loader\bd19loader.bin' '$img' '$orig' *>&1 | Out-File -Encoding utf8 '$log'"
$enc = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($cmd))
Start-Process powershell.exe -Verb RunAs -WindowStyle Hidden -Wait -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', $enc
if (Test-Path $log) { Get-Content $log } else { 'No log: it did not run.' }
