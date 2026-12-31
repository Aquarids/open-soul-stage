!macro customInstallMode
  !ifndef BUILD_UNINSTALLER
    ${IfNot} ${UAC_IsAdmin}
      ${If} $hasPerMachineInstallation == "1"
      ${AndIf} $hasPerUserInstallation == "0"
        MessageBox MB_OK|MB_ICONINFORMATION "请右键点击安装包，选择“以管理员身份运行”以更新所有用户的安装。$\r$\nRun Setup as administrator to update the installation for all users." /SD IDOK
        SetErrorLevel 740
        Quit
      ${EndIf}
      StrCpy $isForceCurrentInstall "1"
    ${EndIf}
  !endif
!macroend
