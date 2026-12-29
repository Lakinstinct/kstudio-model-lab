; KStudio Labs: single-deliverable Inno Setup installer.
; Reproducible: iscc installer\kstudio-labs.iss  (expects a built src-tauri\target\release\kstudio-labs.exe)
#define AppName "KStudio Labs"
#define AppVersion "0.1.0"
#define AppExe "kstudio-labs.exe"
#define AppPublisher "KStudio"

[Setup]
AppId={{7B1F3C52-9A44-4E6B-9E52-2C1D7F0A9B31}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion} (model lab)
AppPublisher={#AppPublisher}
DefaultDirName={autopf}\KStudio Labs
DefaultGroupName=KStudio Labs
UninstallDisplayName={#AppName} {#AppVersion}
UninstallDisplayIcon={app}\{#AppExe}
OutputDir=..\dist
OutputBaseFilename=KStudio-Labs-{#AppVersion}-setup
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
DisableProgramGroupPage=yes
; Per-user install works on a clean machine with no admin rights.
PrivilegesRequiredOverridesAllowed=dialog
MinVersion=10.0

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Shortcuts:"
Name: "portablecopy"; Description: "Also copy a portable exe next to the install (no shortcut, no uninstall entry)"; GroupDescription: "Options:"; Flags: unchecked

[Files]
Source: "..\src-tauri\target\release\{#AppExe}"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\src-tauri\target\release\{#AppExe}"; DestDir: "{code:GetPortableDir}"; DestName: "KStudio-Labs-{#AppVersion}-portable.exe"; Flags: ignoreversion skipifsourcedoesntexist; Tasks: portablecopy

[Icons]
Name: "{group}\{#AppName}"; Filename: "{app}\{#AppExe}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppExe}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#AppExe}"; Description: "Launch {#AppName}"; Flags: nowait postinstall skipifsilent

[Code]
var
  PortablePage: TInputDirWizardPage;
function GetPortableDir(Param: String): String;
begin
  if Assigned(PortablePage) then Result := PortablePage.Values[0] else Result := ExpandConstant('{userdocs}\KStudio Labs');
end;
procedure InitializeWizard;
begin
  PortablePage := CreateInputDirPage(wpSelectTasks, 'Portable copy', 'Where should the portable exe go?', 'Only used if you ticked "Also copy a portable exe".', False, '');
  PortablePage.Add('');
  PortablePage.Values[0] := ExpandConstant('{userdocs}\KStudio Labs');
end;
