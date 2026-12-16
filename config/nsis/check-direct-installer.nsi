; Exercise the shipping guard without installing or uninstalling anything.
Unicode true
RequestExecutionLevel user
SilentInstall silent
Name "Direct file check"
OutFile "${PROBE_OUT}"
!include LogicLib.nsh
!define DIRECT_EXIT_POLLS 10
!define APP_FILENAME "orca-direct"
!define APP_EXECUTABLE_FILENAME "Orca Direct.exe"
!define INSTALL_REGISTRY_KEY "Software\OrcaDirectInstallerTest"
!include "direct-installer.nsh"
Section
  StrCpy $INSTDIR "$EXEDIR\test install"
  !insertmacro customCheckAppRunning
  SetErrorLevel 0
SectionEnd
