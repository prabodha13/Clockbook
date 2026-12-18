#define AppName "ClockBook Quick Switch"
#ifndef AppVersion
#define AppVersion "1.1.0"
#endif
[Setup]
AppId={{C359B592-6B5D-4776-9AAE-C8597144BAD9}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher=ClockBook
DefaultDirName={localappdata}\Programs\ClockBookQuickSwitch
DefaultGroupName=ClockBook
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=..\out
OutputBaseFilename=ClockBookQuickSwitchSetup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes
RestartApplications=no
UninstallDisplayIcon={app}\ClockBookQuickSwitch.exe

[Tasks]
Name: "startup"; Description: "Start Quick Switch when I sign in to Windows"; Flags: checkedonce

[Files]
Source: "..\publish\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\ClockBook Quick Switch"; Filename: "{app}\ClockBookQuickSwitch.exe"

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "ClockBookQuickSwitch"; ValueData: """{app}\ClockBookQuickSwitch.exe"""; Tasks: startup; Flags: uninsdeletevalue

[Run]
Filename: "{app}\ClockBookQuickSwitch.exe"; Description: "Launch ClockBook Quick Switch"; Flags: nowait postinstall skipifsilent
Filename: "{app}\ClockBookQuickSwitch.exe"; Flags: nowait skipifnotsilent
