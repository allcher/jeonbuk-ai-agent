Unicode true
RequestExecutionLevel user
Name "@PRODUCT@ @VERSION@"
OutFile "@PRODUCT@ 설치.exe"
Icon "classroom.ico"
UninstallIcon "classroom.ico"
SetCompressor lzma
ShowInstDetails show
InstallDir "$LOCALAPPDATA\Programs\JeonbukClassroom02"
VIProductVersion "@VERSION@.0"
VIAddVersionKey "ProductName" "@PRODUCT@"
VIAddVersionKey "FileDescription" "@PRODUCT@ 개인 시험판 설치"
VIAddVersionKey "FileVersion" "@VERSION@"
VIAddVersionKey "LegalCopyright" "Jeonbuk AI Classroom · Orca MIT"
!include "MUI2.nsh"
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Korean"
!define REGISTER "Software\Microsoft\Windows\CurrentVersion\Uninstall\JeonbukClassroom02"
Section
 SetShellVarContext current
 StrCpy $INSTDIR "$LOCALAPPDATA\Programs\JeonbukClassroom02"
 IfFileExists "$INSTDIR\Uninstall.exe" 0 +3
 MessageBox MB_OK "이 판이 이미 있습니다. 앱의 설정과 기록을 보존하려면 프로그램 목록에서 기존 판을 제거한 뒤 다시 설치하세요." /SD IDOK
 Abort
 InitPluginsDir
 SetOutPath "$INSTDIR"
 SetCompress off
 File /oname=$PLUGINSDIR\classroom.7z "classroom.7z"
 SetCompress auto
 Nsis7z::Extract "$PLUGINSDIR\classroom.7z"
 IfFileExists "$INSTDIR\@SHORT@.exe" 0 error
 IfFileExists "$INSTDIR\resources\app\entry.cjs" 0 error
 IfFileExists "$INSTDIR\resources\school-bin\opencode.exe" 0 error
 WriteUninstaller "$INSTDIR\Uninstall.exe"
 CreateShortcut "$SMPROGRAMS\@PRODUCT@.lnk" "$INSTDIR\@SHORT@.exe" "" "$INSTDIR\classroom.ico"
 WinShell::SetLnkAUMI "$SMPROGRAMS\@PRODUCT@.lnk" "kr.jeonbukai.classroom.v02"
 CreateShortcut "$DESKTOP\@PRODUCT@.lnk" "$INSTDIR\@SHORT@.exe" "" "$INSTDIR\classroom.ico"
 WinShell::SetLnkAUMI "$DESKTOP\@PRODUCT@.lnk" "kr.jeonbukai.classroom.v02"
 WriteRegStr HKCU "${REGISTER}" "DisplayName" "@PRODUCT@ @VERSION@"
 WriteRegStr HKCU "${REGISTER}" "DisplayVersion" "@VERSION@"
 WriteRegStr HKCU "${REGISTER}" "DisplayIcon" "$INSTDIR\classroom.ico"
 WriteRegStr HKCU "${REGISTER}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
 Return
 error:
 Abort "설치에 필요한 파일을 풀지 못했습니다. 저장 공간을 확인해 주세요."
SectionEnd

Section "Uninstall"
 SetShellVarContext current
 StrCmp "$INSTDIR" "$LOCALAPPDATA\Programs\JeonbukClassroom02" +2 0
 Abort
 Delete "$SMPROGRAMS\@PRODUCT@.lnk"
 Delete "$DESKTOP\@PRODUCT@.lnk"
 DeleteRegKey HKCU "${REGISTER}"
 !include "files.nsh"
 Delete "$INSTDIR\Uninstall.exe"
 RMDir "$INSTDIR"
SectionEnd
