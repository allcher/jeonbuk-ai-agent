!include "FileFunc.nsh"
!include "LogicLib.nsh"
!include "school-directory.nsh"

!macro customInit
  !insertmacro SCHOOL_INIT_INSTALL_DIRECTORY
!macroend

!macro customUnWelcomePage
  !define MUI_WELCOMEPAGE_TEXT "학교 컴퓨터라면 먼저 프로그램의 연결 끊기를 눌러 전북AI 키를 지워 주세요. 작업실과 설정은 그대로 남습니다"
  !insertmacro MUI_UNPAGE_WELCOME
!macroend

!macro customCheckAppRunning
  Push $0
  Push $1
  StrCpy $0 "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  ${If} ${FileExists} "$0"
    System::Call "kernel32::CreateFileW(w r0, i 0x10002, i 0, p 0, i 3, i 0x80, p 0) p .r1"
    ${If} $1 == -1
      MessageBox MB_OK|MB_ICONEXCLAMATION "실행 중인 ${PRODUCT_NAME}을 닫은 뒤 다시 시도해 주세요." /SD IDOK
      SetErrorLevel 2
      Quit
    ${EndIf}
    System::Call "kernel32::CloseHandle(p r1)"
  ${EndIf}
  Pop $1
  Pop $0
!macroend

!macro customUnInit
  SetShellVarContext current
  ReadRegStr $0 HKCU "${INSTALL_REGISTRY_KEY}" "InstallLocation"
  ${If} $0 == ""
  ${OrIf} $0 != $INSTDIR
  ${OrIfNot} ${FileExists} "$INSTDIR\resources\app\installed.cjs"
    SetErrorLevel 2
    Quit
  ${EndIf}
!macroend

!ifdef BUILD_UNINSTALLER
  Function un.schoolCheckDirectory
    Exch $0
    Push $1
    ${Do}
      System::Call 'kernel32::GetFileAttributesW(w r0) i .r1'
      ${If} $1 != -1
        IntOp $1 $1 & 0x400
        ${If} $1 != 0
          MessageBox MB_OK|MB_ICONEXCLAMATION "연결된 폴더가 있어 지우기를 멈췄습니다." /SD IDOK
          SetErrorLevel 2
          Quit
        ${EndIf}
      ${EndIf}
      ${If} $0 == $INSTDIR
        ${ExitDo}
      ${EndIf}
      ${GetParent} "$0" $0
      ${If} $0 == ""
        SetErrorLevel 2
        Quit
      ${EndIf}
    ${Loop}
    Pop $1
    Pop $0
  FunctionEnd
!endif

!macro customRemoveFiles
  SetOutPath $TEMP
  !include "school-files.nsh"
  Delete "$INSTDIR\${UNINSTALL_FILENAME}"
  RMDir "$INSTDIR"
!macroend
