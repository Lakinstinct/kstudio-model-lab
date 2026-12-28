; Inno Setup script for KStudio Labs. Reproducible: iscc installer\kstudio-labs.iss
#define AppName "KStudio Labs"
#define AppVersion "0.1.0"
#define AppExe "kstudio-labs.exe"

[Setup]
AppId={{7B1F3C52-9A44-4E6B-9E52-2C1D7F0A9B31}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher=KStudio
DefaultDirName={autopf}\KStudio Labs
DefaultGroupName=KStudio Labs
UninstallDisplayIcon={app}\{#AppExe}
OutputDir=..\dist
OutputBaseFilename=KStudio-Labs-{#AppVersion}-setup
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
DisableProgramGroupPage=yes

[Files]
Source: "..\src-tauri\target\release\{#AppExe}"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\{#AppName}"; Filename: "{app}\{#AppExe}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppExe}"; Tasks: desktopicon

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Shortcuts:"

[Run]
Filename: "{app}\{#AppExe}"; Description: "Launch {#AppName}"; Flags: nowait postinstall skipifsilent
