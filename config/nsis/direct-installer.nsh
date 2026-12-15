; Keep the one-click install folder. Otherwise assisted upgrades append a second product directory.
!define /redef APP_FILENAME "orca-direct"

!macro customInit
  ${IfNot} ${UAC_IsInnerInstance}
    SetSilent normal
  ${EndIf}
!macroend

; Let users finish their active terminals rather than terminating an app during an upgrade.
!macro customCheckAppRunning
  directCheckRunning:
    ${nsProcess::FindProcess} "${APP_EXECUTABLE_FILENAME}" $0
    ${nsProcess::Unload}
    ${If} $0 == 0
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(appCannotBeClosed)" /SD IDCANCEL IDRETRY directCheckRunning
      Quit
    ${EndIf}
!macroend
