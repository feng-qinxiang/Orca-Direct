; Keep the one-click install folder. Otherwise assisted upgrades append a second product directory.
!define /redef APP_FILENAME "orca-direct"

!macro customInit
  ${IfNot} ${UAC_IsInnerInstance}
    SetSilent normal
  ${EndIf}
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

; The relocated terminal host has the same executable name. Probe only the files being replaced.
!macro directCheckFile PATH
  StrCpy $R5 "${PATH}"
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
    ${If} $LANGUAGE == 2052
    ${OrIf} $LANGUAGE == 1028
      StrCpy $R4 "无法更新下列文件（Windows 错误 $R6）。$\r$\n$R5$\r$\n$\r$\n请保存工作并退出 Orca Direct，包括系统托盘中的程序，然后点重试。若仍失败，请检查目录写入权限，或重启 Windows 后先运行安装器。"
    ${Else}
      StrCpy $R4 "Cannot update this file (Windows error $R6).$\r$\n$R5$\r$\n$\r$\nSave your work, quit Orca Direct from the tray and retry. If this persists, check folder permissions or restart Windows and run setup first."
    ${EndIf}
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$R4" /SD IDCANCEL IDRETRY +3
    SetErrorLevel 2
    Quit
  ${Loop}
!macroend

!macro directCheckFolder DIR
  !insertmacro directCheckFile "${DIR}\${APP_EXECUTABLE_FILENAME}"
  !insertmacro directCheckFile "${DIR}\resources\app.asar"
!macroend

!macro customCheckAppRunning
  Push $R4
  Push $R5
  Push $R6
  Push $R7
  !insertmacro directCheckFolder "$INSTDIR"
  !ifndef BUILD_UNINSTALLER
    ; Changing the target directory still invokes the previous uninstaller.
    ReadRegStr $R7 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
    ${If} $R7 != ""
    ${AndIf} $R7 != $INSTDIR
      !insertmacro directCheckFolder "$R7"
    ${EndIf}
  !endif
  Pop $R7
  Pop $R6
  Pop $R5
  Pop $R4
  ClearErrors
!macroend
