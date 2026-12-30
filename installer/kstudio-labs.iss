; RETIRED at V1.0: NSIS is the single deliverable because Tauri's updater installs the NSIS
; bundle. This file is kept for history and is no longer built by CI.
; KStudio Labs: the single deliverable. Native Windows app, installed by Inno Setup.
; Reproducible: iscc installer\kstudio-labs.iss  (expects a built src-tauri\target\release\kstudio-labs.exe)
#define AppName "KStudio Labs"
#define AppVersion "1.0"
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
OutputDir=..\desktop\dist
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

[Files]
Source: "..\desktop\src-tauri\target\release\{#AppExe}"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\{#AppName}"; Filename: "{app}\{#AppExe}"
Name: "{group}\Uninstall {#AppName}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppExe}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#AppExe}"; Description: "Launch {#AppName}"; Flags: nowait postinstall skipifsilent
