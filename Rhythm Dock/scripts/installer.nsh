!include nsDialogs.nsh
!include WordFunc.nsh

!macro customInit
  ; The custom WPF installer invokes the payload silently, skipping directory pages.
  ${If} ${Silent}
    Call RhythmValidateInstallFolder
  ${EndIf}
  ; Warn when reinstalling the same version or downgrading to an older version.
  ; Upgrading to a higher version proceeds without interruption.
  ${IfNot} ${Silent}
    ${IfNot} ${UAC_IsInnerInstance}
      StrCpy $R0 ""
      ReadRegStr $R0 HKCU "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion"
      ${If} $R0 == ""
        ReadRegStr $R0 HKLM "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion"
      ${EndIf}
      ${If} $R0 != ""
        ${VersionCompare} "${VERSION}" "$R0" $R1
        ${If} $R1 == 0
          MessageBox MB_ICONEXCLAMATION|MB_YESNO|MB_DEFBUTTON2 "Rhythm Dock $R0 is already installed (the same version as this installer).$\r$\n$\r$\nDo you want to reinstall it anyway?" IDYES +2
          Quit
        ${ElseIf} $R1 == 2
          MessageBox MB_ICONEXCLAMATION|MB_YESNO|MB_DEFBUTTON2 "A newer version of Rhythm Dock ($R0) is already installed, while this installer is an older version (${VERSION}).$\r$\n$\r$\nDowngrading is not recommended. Do you want to continue anyway?" IDYES +2
          Quit
        ${EndIf}
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend

!macro customWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "Welcome to Rhythm Dock Setup"
  !define MUI_WELCOMEPAGE_TEXT "This wizard will guide you through installing Rhythm Dock.$\r$\n$\r$\nChoose who can use the app and where its program files are installed.$\r$\n$\r$\nYour library, playlists, lyrics and settings are stored separately from the program files. They are kept during upgrades and by default during uninstall.$\r$\n$\r$\nClose Rhythm Dock before continuing."
  !insertmacro MUI_PAGE_WELCOME
!macroend

!macro RhythmCheckDataFolder NAME
  StrCpy $1 "$APPDATA\${NAME}\"
  StrLen $2 $1
  StrCpy $3 $0 $2
  StrCmp $3 $1 unsafeDataFolder
  StrLen $2 $0
  StrCpy $3 $1 $2
  StrCmp $3 $0 unsafeDataFolder
!macroend

!macro customPageAfterChangeDir
  Page custom RhythmSetupGuide

Function RhythmSetupGuide
  Call RhythmValidateInstallFolder
  ${If} ${isUpdated}
    Abort
  ${EndIf}
  !insertmacro MUI_HEADER_TEXT "Ready to install" "Your music and library stay separate from the application."
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}
  ${NSD_CreateLabel} 0 0 100% 28u "Program folder:$\r$\n$INSTDIR"
  Pop $0
  ${NSD_CreateLabel} 0 36u 100% 72u "After installation:$\r$\n1. Open Settings > Library and add your music folders.$\r$\n2. Choose Rhythm Dock as your default player in Windows Settings if desired.$\r$\n3. Enable Close to Tray to keep playing when the window closes."
  Pop $0
  ${NSD_CreateLabel} 0 116u 100% 40u "Existing databases, playlists and settings are kept in AppData. Uninstall keeps them by default; you may choose to remove them."
  Pop $0
  nsDialogs::Show
FunctionEnd

Function RhythmValidateInstallFolder
  ; Never let the installer/uninstaller own a folder containing user databases.
  IfFileExists "$INSTDIR\lyrics.db" unsafeDataFolder
  IfFileExists "$INSTDIR\data\lyrics.db" unsafeDataFolder
  IfFileExists "$INSTDIR\RhythmDockData\*.*" unsafeDataFolder
  SetShellVarContext current
  GetFullPathName $0 "$INSTDIR"
  StrCpy $3 $0 1 -1
  ${If} $3 != "\"
    StrCpy $0 "$0\"
  ${EndIf}
  !insertmacro RhythmCheckDataFolder "RhythmDock"
  !insertmacro RhythmCheckDataFolder "Rhythm Dock"
  !insertmacro RhythmCheckDataFolder "rhythm-dock-electron"
  ${If} $installMode == "all"
    SetShellVarContext all
  ${EndIf}
  Return
  unsafeDataFolder:
    MessageBox MB_ICONSTOP|MB_OK "This folder contains Rhythm Dock user data. Setup will stop to protect your database. Run Setup again and choose a separate folder for the application." /SD IDOK
    SetErrorLevel 1
    Quit
FunctionEnd
!macroend

!macro customUnWelcomePage
  Var RhythmDeleteData
  Var RhythmDeleteDataCheckbox
  UninstPage custom un.RhythmDataOptions un.RhythmDataOptionsLeave

  Function un.RhythmDataOptions
    ${If} ${isUpdated}
      Abort
    ${EndIf}
    !insertmacro MUI_HEADER_TEXT "Uninstall Rhythm Dock" "Choose whether to keep your library and settings."
    nsDialogs::Create 1018
    Pop $0
    ${If} $0 == error
      Abort
    ${EndIf}
    ${NSD_CreateLabel} 0 0 100% 32u "Rhythm Dock will be removed. Your library, playlists, lyrics, backups and settings are kept by default."
    Pop $0
    ${NSD_CreateCheckBox} 0 42u 100% 16u "Delete all Rhythm Dock data for this Windows account"
    Pop $RhythmDeleteDataCheckbox
    ; Data deletion is opt-in on every visit to this page.
    StrCpy $RhythmDeleteData ${BST_UNCHECKED}
    ${NSD_SetState} $RhythmDeleteDataCheckbox ${BST_UNCHECKED}
    ${NSD_OnClick} $RhythmDeleteDataCheckbox un.RhythmConfirmDeleteData
    SetShellVarContext current
    ${NSD_CreateLabel} 0 66u 100% 65u "If selected, saved data in $APPDATA\RhythmDock and older Rhythm Dock app-data folders will be permanently deleted. Your original music files and other Windows accounts' data will be kept."
    Pop $0
    ${If} $installMode == "all"
      SetShellVarContext all
    ${EndIf}
    nsDialogs::Show
  FunctionEnd

  Function un.RhythmConfirmDeleteData
    Pop $0 ; nsDialogs passes the clicked control's handle.
    ${NSD_GetState} $RhythmDeleteDataCheckbox $0
    StrCpy $RhythmDeleteData ${BST_UNCHECKED}
    ${If} $0 == ${BST_CHECKED}
      MessageBox MB_ICONEXCLAMATION|MB_YESNO|MB_DEFBUTTON2 "Permanently delete all Rhythm Dock data for this Windows account?$\r$\n$\r$\nYour database, playlists, saved lyrics, backups, settings and other app data will be lost. This cannot be undone.$\r$\n$\r$\nAre you sure you want to delete everything?" /SD IDNO IDYES confirmDataDeletion
      ${NSD_SetState} $RhythmDeleteDataCheckbox ${BST_UNCHECKED}
      Return
      confirmDataDeletion:
        StrCpy $RhythmDeleteData ${BST_CHECKED}
    ${EndIf}
  FunctionEnd

  Function un.RhythmDataOptionsLeave
    ${NSD_GetState} $RhythmDeleteDataCheckbox $0
    ${If} $0 != ${BST_CHECKED}
      StrCpy $RhythmDeleteData ${BST_UNCHECKED}
    ${EndIf}
  FunctionEnd
!macroend

!macro customUnInit
  ; Keep the existing NSIS command-line contract for updates and unattended uninstall.
  ; Interactive removal opens the matching WPF maintenance window from a temporary copy.
  ${IfNot} ${Silent}
    !ifndef INSTALL_MODE_PER_ALL_USERS
      ; Direct invocation with two registered scopes is ambiguous. Keep the native
      ; scope-selection page in this case; Installed apps supplies the scope explicitly.
      ${If} $hasPerUserInstallation == "1"
      ${AndIf} $hasPerMachineInstallation == "1"
        Goto rhythmNativeUninstaller
      ${EndIf}
    !endif
    IfFileExists "$INSTDIR\resources\RhythmDockMaintenance.exe" 0 rhythmNativeUninstaller
    InitPluginsDir
    ClearErrors
    CopyFiles /SILENT "$INSTDIR\resources\RhythmDockMaintenance.exe" "$PLUGINSDIR\RhythmDockMaintenance.exe"
    IfErrors rhythmNativeUninstaller
    SetOutPath "$PLUGINSDIR"
    StrCpy $R0 ""
    ${If} $installMode == "all"
      StrCpy $R0 "--allusers"
    ${EndIf}
    ExecWait '"$PLUGINSDIR\RhythmDockMaintenance.exe" "--uninstall=$INSTDIR" $R0' $R1
    IfErrors rhythmNativeUninstaller
    SetErrorLevel $R1
    Quit
    rhythmNativeUninstaller:
    SetOutPath $INSTDIR
  ${EndIf}
!macroend

!macro customUnInstall
  ; Upgrades invoke the old uninstaller with --updated /S and must preserve data.
  ${IfNot} ${isUpdated}
    ${GetParameters} $R0
    ClearErrors
    ${GetOptions} $R0 "--delete-app-data" $R1
    ${IfNot} ${Errors}
      StrCpy $RhythmDeleteData ${BST_CHECKED}
    ${EndIf}
    ${If} $RhythmDeleteData == ${BST_CHECKED}
      SetShellVarContext current
      ClearErrors
      RMDir /r "$APPDATA\RhythmDock"
      RMDir /r "$APPDATA\Rhythm Dock"
      RMDir /r "$APPDATA\rhythm-dock-electron"
      RMDir /r "$LOCALAPPDATA\RhythmDock"
      RMDir /r "$LOCALAPPDATA\Rhythm Dock"
      RMDir /r "$LOCALAPPDATA\rhythm-dock-electron"
      IfFileExists "$APPDATA\RhythmDock\*.*" dataRemovalIncomplete
      IfFileExists "$APPDATA\Rhythm Dock\*.*" dataRemovalIncomplete
      IfFileExists "$APPDATA\rhythm-dock-electron\*.*" dataRemovalIncomplete
      IfFileExists "$LOCALAPPDATA\RhythmDock\*.*" dataRemovalIncomplete
      IfFileExists "$LOCALAPPDATA\Rhythm Dock\*.*" dataRemovalIncomplete
      IfFileExists "$LOCALAPPDATA\rhythm-dock-electron\*.*" dataRemovalIncomplete
      Goto dataRemovalComplete
      dataRemovalIncomplete:
        DetailPrint "Some Rhythm Dock data could not be removed. Close any processes using these files and remove the remaining app-data folders."
        MessageBox MB_ICONEXCLAMATION|MB_OK "Some Rhythm Dock data could not be removed. Check the Rhythm Dock folders under $APPDATA and $LOCALAPPDATA." /SD IDOK
        SetErrorLevel 1
      dataRemovalComplete:
      ${If} $installMode == "all"
        SetShellVarContext all
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend
