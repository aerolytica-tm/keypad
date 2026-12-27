# Builds KeyPad into the "app" folder and adds it to the Start menu. Close KeyPad first (right-click its icon by the clock, Exit).
$ErrorActionPreference = 'Stop'
$app = Join-Path (Split-Path $PSScriptRoot) 'app'
dotnet publish "$PSScriptRoot\KeyPad.csproj" -c Release -o $app -v q --nologo
if ($LASTEXITCODE) { throw 'The build failed. Is KeyPad still running?' }
$link = Join-Path ([Environment]::GetFolderPath('Programs')) 'KeyPad.lnk'
$s = (New-Object -ComObject WScript.Shell).CreateShortcut($link)
$s.TargetPath = "$app\KeyPad.exe"; $s.WorkingDirectory = $app; $s.IconLocation = "$app\KeyPad.exe,0"; $s.Description = 'Set up the keypad'; $s.Save()
"Installed: $link"
