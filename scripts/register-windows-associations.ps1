param(
  [string]$ExePath = "",
  [switch]$Unregister
)

$ErrorActionPreference = "Stop"

$ProgId = "LibreOffice.Document"
$AppName = "Libre-Office"
$CapRelPath = "Software\Libre-Office\Capabilities"

$Extensions = @(
  ".docx", ".docm", ".dotx", ".doc", ".odt", ".rtf",
  ".md", ".markdown", ".html", ".htm", ".txt", ".log",
  ".json", ".xml", ".yaml", ".yml", ".epub",
  ".xlsx", ".xlsm", ".xls", ".xlsb", ".ods", ".csv", ".tsv",
  ".pptx", ".pptm", ".ppt", ".odp", ".odg", ".svg", ".pdf"
)

if (-not ("Win32.ShellNotify" -as [type])) {
  Add-Type -Namespace Win32 -Name ShellNotify -MemberDefinition @"
[System.Runtime.InteropServices.DllImport("shell32.dll")]
public static extern void SHChangeNotify(int wEventId, uint uFlags, System.IntPtr dwItem1, System.IntPtr dwItem2);
"@
}

function Invoke-AssocChanged {
  [Win32.ShellNotify]::SHChangeNotify(0x08000000, 0x0000, [System.IntPtr]::Zero, [System.IntPtr]::Zero)
}

if ($Unregister) {
  if (Test-Path "HKCU:\Software\RegisteredApplications") {
    Remove-ItemProperty -Path "HKCU:\Software\RegisteredApplications" -Name $AppName -ErrorAction SilentlyContinue
  }
  Remove-Item -Path "HKCU:\Software\Libre-Office" -Recurse -Force -ErrorAction SilentlyContinue
  Remove-Item -Path "HKCU:\Software\Classes\$ProgId" -Recurse -Force -ErrorAction SilentlyContinue
  Remove-Item -Path "HKCU:\Software\Classes\Applications\libre-office.exe" -Recurse -Force -ErrorAction SilentlyContinue
  foreach ($ext in $Extensions) {
    $owPath = "HKCU:\Software\Classes\$ext\OpenWithProgids"
    if (Test-Path $owPath) {
      Remove-ItemProperty -Path $owPath -Name $ProgId -ErrorAction SilentlyContinue
    }
  }
  Invoke-AssocChanged
  Write-Output "Unregistered per-user Windows file associations for Libre-Office."
  exit 0
}

if ([string]::IsNullOrWhiteSpace($ExePath)) {
  $localExe = Join-Path $PSScriptRoot "libre-office.exe"
  $releaseExe = Join-Path $PSScriptRoot "..\target\release\libre-office.exe"
  if (Test-Path $localExe) {
    $ExePath = (Resolve-Path $localExe).Path
  } elseif (Test-Path $releaseExe) {
    $ExePath = (Resolve-Path $releaseExe).Path
  } else {
    throw "Cannot locate libre-office.exe. Pass -ExePath <path-to-libre-office.exe>."
  }
} else {
  $ExePath = (Resolve-Path $ExePath).Path
}

$ExeName = [System.IO.Path]::GetFileName($ExePath)
$OpenCmd = "`"$ExePath`" `"%1`""
$IconSpec = "`"$ExePath`",0"

$ProgKey = "HKCU:\Software\Classes\$ProgId"
New-Item -Path $ProgKey -Force | Out-Null
Set-ItemProperty -Path $ProgKey -Name "(Default)" -Value "Libre-Office Document"
Set-ItemProperty -Path $ProgKey -Name "FriendlyTypeName" -Value "Libre-Office Document"

New-Item -Path "$ProgKey\Application" -Force | Out-Null
Set-ItemProperty -Path "$ProgKey\Application" -Name "ApplicationName" -Value $AppName
Set-ItemProperty -Path "$ProgKey\Application" -Name "ApplicationDescription" -Value "Universal sandbox-isolated document viewer, editor, and converter"

New-Item -Path "$ProgKey\DefaultIcon" -Force | Out-Null
Set-ItemProperty -Path "$ProgKey\DefaultIcon" -Name "(Default)" -Value $IconSpec

New-Item -Path "$ProgKey\shell\open\command" -Force | Out-Null
Set-ItemProperty -Path "$ProgKey\shell\open\command" -Name "(Default)" -Value $OpenCmd

$AppKey = "HKCU:\Software\Classes\Applications\$ExeName"
New-Item -Path $AppKey -Force | Out-Null
Set-ItemProperty -Path $AppKey -Name "FriendlyAppName" -Value $AppName

New-Item -Path "$AppKey\DefaultIcon" -Force | Out-Null
Set-ItemProperty -Path "$AppKey\DefaultIcon" -Name "(Default)" -Value $IconSpec

New-Item -Path "$AppKey\shell\open\command" -Force | Out-Null
Set-ItemProperty -Path "$AppKey\shell\open\command" -Name "(Default)" -Value $OpenCmd

$SupportedKey = "$AppKey\SupportedTypes"
New-Item -Path $SupportedKey -Force | Out-Null

$CapKey = "HKCU:\$CapRelPath"
New-Item -Path $CapKey -Force | Out-Null
Set-ItemProperty -Path $CapKey -Name "ApplicationName" -Value $AppName
Set-ItemProperty -Path $CapKey -Name "ApplicationDescription" -Value "Universal sandbox-isolated document viewer, editor, and converter for 31 office, PDF, vector, and text formats."

New-Item -Path "HKCU:\Software\Libre-Office\DefaultIcon" -Force | Out-Null
Set-ItemProperty -Path "HKCU:\Software\Libre-Office\DefaultIcon" -Name "(Default)" -Value $IconSpec

$FileAssocKey = "$CapKey\FileAssociations"
New-Item -Path $FileAssocKey -Force | Out-Null

New-Item -Path "HKCU:\Software\RegisteredApplications" -Force | Out-Null
Set-ItemProperty -Path "HKCU:\Software\RegisteredApplications" -Name $AppName -Value $CapRelPath

foreach ($ext in $Extensions) {
  $owKey = "HKCU:\Software\Classes\$ext\OpenWithProgids"
  New-Item -Path $owKey -Force | Out-Null
  Set-ItemProperty -Path $owKey -Name $ProgId -Value ""
  Set-ItemProperty -Path $SupportedKey -Name $ext -Value ""
  Set-ItemProperty -Path $FileAssocKey -Name $ext -Value $ProgId
}

Invoke-AssocChanged
Write-Output "Registered Libre-Office ($ExePath) for $($Extensions.Count) extensions in Windows Open With & Default Apps."
