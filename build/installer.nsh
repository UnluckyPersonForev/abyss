!macro customUnInstall
  DeleteRegKey HKCU "Software\Clients\StartMenuInternet\Abyss"
  DeleteRegKey HKCU "Software\Classes\AbyssHTML"
  DeleteRegValue HKCU "Software\RegisteredApplications" "Abyss"
!macroend
