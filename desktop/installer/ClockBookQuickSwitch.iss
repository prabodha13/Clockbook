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
#ifdef QuickUpgrade
OutputDir=..\out-update
OutputBaseFilename=ClockBookQuickSwitchUpdate
DisableDirPage=yes
UsePreviousAppDir=yes
UsePreviousTasks=yes
AppMutex=Local\ClockBookQuickSwitch-v1
#else
OutputDir=..\out
OutputBaseFilename=ClockBookQuickSwitchSetup
#endif
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes
RestartApplications=no
UninstallDisplayIcon={app}\ClockBookQuickSwitch.exe

[Tasks]
Name: "startup"; Description: "Start Quick Switch when I sign in to Windows"; Flags: checkedonce

[Files]
#ifdef QuickUpgrade
; Completely separate artifact; never downloaded in the full installer ZIP.
; Every file omitted from this installer must exist and match its exact hash.
Source: "quick-switch-runtime-compatibility.txt"; Flags: dontcopy
Source: "..\publish\ClockBookQuickSwitch.*"; DestDir: "{app}"; Flags: ignoreversion
#else
Source: "..\publish\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
#endif

[Icons]
Name: "{group}\ClockBook Quick Switch"; Filename: "{app}\ClockBookQuickSwitch.exe"

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "ClockBookQuickSwitch"; ValueData: """{app}\ClockBookQuickSwitch.exe"""; Tasks: startup; Flags: uninsdeletevalue

[UninstallDelete]
Type: files; Name: "{localappdata}\ClockBookQuickSwitch\remembered-device.dat"
Type: files; Name: "{localappdata}\ClockBookQuickSwitch\remembered-device.dat.*.tmp"

[Run]
Filename: "{app}\ClockBookQuickSwitch.exe"; Description: "Launch ClockBook Quick Switch"; Flags: nowait postinstall skipifsilent
Filename: "{app}\ClockBookQuickSwitch.exe"; Flags: nowait skipifnotsilent


#ifdef QuickUpgrade
[Code]
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Root, PreviousDir, Line, RelativeName, ExpectedHash, ActualHash: String;
  InstalledVersion, NewVersion: Int64;
  Lines: TArrayOfString;
  I: Integer;
begin
  NeedsRestart := False;
  Result := 'This fast update requires an existing compatible ClockBook Quick Switch installation. Please download the full Windows installer instead.';
  Root := AddBackslash(ExpandConstant('{app}'));
  { Refuse accidentally installing an incomplete application or changing directories. }
  if not RegQueryStringValue(HKCU, 'Software\Microsoft\Windows\CurrentVersion\Uninstall\{C359B592-6B5D-4776-9AAE-C8597144BAD9}_is1', 'InstallLocation', PreviousDir) then Exit;
  if CompareText(AddBackslash(PreviousDir), Root) <> 0 then Exit;
  if not FileExists(Root + 'ClockBookQuickSwitch.exe') then Exit;
  if not GetPackedVersion(Root + 'ClockBookQuickSwitch.dll', InstalledVersion) then Exit;
  if not StrToVersion('{#AppVersion}', NewVersion) then Exit;
  if ComparePackedVersion(InstalledVersion, NewVersion) > 0 then
  begin
    Result := 'A newer version of ClockBook Quick Switch is already installed. No changes were made.';
    Exit;
  end;
  try
    ExtractTemporaryFile('quick-switch-runtime-compatibility.txt');
    if not LoadStringsFromFile(ExpandConstant('{tmp}\quick-switch-runtime-compatibility.txt'), Lines) then Exit;
    if GetArrayLength(Lines) = 0 then Exit;
    for I := 0 to GetArrayLength(Lines) - 1 do
    begin
      Line := Lines[I];
      if (Length(Line) < 66) or (Line[65] <> '|') then Exit;
      ExpectedHash := Copy(Line, 1, 64);
      RelativeName := Copy(Line, 66, Length(Line));
      if (Pos('..', RelativeName) > 0) or (Pos(':', RelativeName) > 0) or (RelativeName[1] = '\') then Exit;
      if not FileExists(Root + RelativeName) then Exit;
      ActualHash := GetSHA256OfFile(Root + RelativeName);
      if CompareText(ActualHash, ExpectedHash) <> 0 then Exit;
    end;
    Result := '';
  except
    Log('ClockBook fast update compatibility check failed.');
  end;
end;
#endif
