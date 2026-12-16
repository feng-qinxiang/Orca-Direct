; Keep the one-click install folder. Otherwise assisted upgrades append a second product directory.
!include FileFunc.nsh
!define /redef APP_FILENAME "orca-direct"
!define /ifndef DIRECT_EXIT_POLLS 150

!macro customInit
  ${IfNot} ${UAC_IsInnerInstance}
  ${AndIfNot} ${isUpdated}
    SetSilent normal
  ${EndIf}
  ${If} ${Silent}
    ; Assisted setup may otherwise uninstall a different per-machine or per-user copy.
    ReadRegStr $R7 HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation
    ReadRegStr $R8 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
    ${If} $R7 != ""
    ${AndIf} $R7 != $INSTDIR
      SetErrorLevel 2
      Quit
    ${EndIf}
    ${If} $R8 != ""
    ${AndIf} $R8 != $INSTDIR
      SetErrorLevel 2
      Quit
    ${EndIf}
    ${If} ${UAC_IsInnerInstance}
      !insertmacro customCheckAppRunning
    ${EndIf}
  ${EndIf}
  ClearErrors
!macroend

; electron-builder skips its section check in the elevated all-users wizard.
!macro customPageAfterChangeDir
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW directElevatedCheck
  Function directElevatedCheck
    ${If} ${UAC_IsInnerInstance}
      !insertmacro customCheckAppRunning
    ${EndIf}
  FunctionEnd
!macroend

; The relocated terminal host has the same name. Match only top-level windows of this exact image.
!macro directNotifyApp DIR
  StrCpy $7 0
  StrCpy $9 ""
  ${If} ${Silent}
    ${GetParameters} $R0
    ${GetOptions} $R0 "/DirectPID=" $9
  ${EndIf}
  ${If} ${FileExists} "${DIR}\resources\app.asar"
    StrCpy $0 0
    StrCpy $1 0
    StrCpy $2 0
    ${Do}
      FindWindow $0 "Chrome_WidgetWin_1" "" "" $0
      ${If} $0 == 0
        ${ExitDo}
      ${EndIf}
      System::Call 'user32::GetWindowThreadProcessId(p r0, *i .r3) i .r4'
      ${If} $4 == 0
        ${Continue}
      ${EndIf}
      System::Call 'kernel32::OpenProcess(i 0x1000, i 0, i r3) p .r4'
      ${If} $4 == 0
        ${Continue}
      ${EndIf}
      System::Call 'kernel32::QueryFullProcessImageNameW(p r4, i 0, w .r5, *i ${NSIS_MAX_STRLEN}) i .r6'
      System::Call 'kernel32::CloseHandle(p r4)'
      ${If} $6 == 0
      ${OrIf} $5 != "${DIR}\${APP_EXECUTABLE_FILENAME}"
        ${Continue}
      ${EndIf}
      ${If} ${Silent}
        ; Signal only this updater's waiting desktop after elevation and destination checks.
        ${If} $3 == $9
          System::Call 'user32::PostMessageW(p r0, i 0x8d12, p r3, p 0) i .r4'
          ${If} $4 != 0
            StrCpy $7 1
          ${EndIf}
        ${EndIf}
        ${Continue}
      ${EndIf}
      ; Only the main window handles this and checks its PID. Don't close projects individually.
      System::Call 'user32::PostMessageW(p r0, i 0x8d11, p r3, p 0) i'
      System::Call 'user32::GetWindow(p r0, i 4) p .r4'
      ${If} $4 == 0
        IntOp $1 $1 + 1
        StrCpy $2 $0
        StrCpy $8 $3
      ${EndIf}
    ${Loop}
    ; Pre-protocol releases can only close a single window through the normal Alt+F4 path.
    ${If} $1 == 1
      ReadRegStr $4 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
      ReadRegStr $5 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" DirectQuitMessage
      ${If} $4 == "${DIR}"
      ${AndIf} $5 == ""
        System::Call 'user32::GetWindowThreadProcessId(p r2, *i .r3) i .r4'
        ${If} $4 != 0
        ${AndIf} $3 == $8
          System::Call 'user32::PostMessageW(p r2, i 0x0010, p 0, p 0) i'
        ${EndIf}
      ${EndIf}
    ${EndIf}
  ${EndIf}
  ${If} $9 != ""
  ${AndIf} $7 == 0
    SetErrorLevel 2
    Quit
  ${EndIf}
!macroend

!macro customInstall
  WriteRegStr SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" DirectQuitMessage "1"
!macroend

!macro directCheckFile PATH
  StrCpy $R5 "${PATH}"
  StrCpy $R8 ${DIRECT_EXIT_POLLS}
  ${Do}
    ; OPEN_EXISTING with write/delete access and no sharing. Never modify the file.
    System::Call "kernel32::CreateFileW(w R5, i 0x10002, i 0, p 0, i 3, i 0x80, p 0) p .R4 ?e"
    Pop $R6
    ${If} $R4 != -1
      System::Call "kernel32::CloseHandle(p R4)"
      ${ExitDo}
    ${ElseIf} $R6 == 2
    ${OrIf} $R6 == 3
      ${ExitDo}
    ${EndIf}
    ${If} $R6 == 32
    ${OrIf} $R6 == 33
    ${OrIf} $R6 == 5
      ${If} $R8 > 0
        IntOp $R8 $R8 - 1
        Sleep 200
        ${Continue}
      ${EndIf}
    ${EndIf}
    ${If} $LANGUAGE == 2052
    ${OrIf} $LANGUAGE == 1028
      StrCpy $R4 "无法更新下列文件（Windows 错误 $R6）。$\r$\n$R5$\r$\n$\r$\n请检查 Orca Direct 的保存提示，必要时从系统托盘退出后重试。若仍失败，请检查目录写入权限。"
    ${Else}
      StrCpy $R4 "Cannot update this file (Windows error $R6).$\r$\n$R5$\r$\n$\r$\nCheck Orca Direct for save prompts. If needed, quit it from the tray and retry. If this persists, check folder permissions."
    ${EndIf}
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$R4" /SD IDCANCEL IDRETRY +3
    SetErrorLevel 2
    Quit
    StrCpy $R8 ${DIRECT_EXIT_POLLS}
  ${Loop}
!macroend

!macro directCheckFolder DIR
  !ifndef BUILD_UNINSTALLER
    !insertmacro directNotifyApp "${DIR}"
  !endif
  !insertmacro directCheckFile "${DIR}\${APP_EXECUTABLE_FILENAME}"
  !insertmacro directCheckFile "${DIR}\resources\app.asar"
!macroend

!macro customCheckAppRunning
  System::Store "s"
  !insertmacro directCheckFolder "$INSTDIR"
  !ifndef BUILD_UNINSTALLER
    ; Changing the target directory still invokes the previous uninstaller.
    ReadRegStr $R7 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
    ${If} $R7 != ""
    ${AndIf} $R7 != $INSTDIR
      !insertmacro directCheckFolder "$R7"
    ${EndIf}
  !endif
  System::Store "l"
  ClearErrors
!macroend
