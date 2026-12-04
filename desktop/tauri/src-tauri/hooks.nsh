!macro NSIS_HOOK_PREINSTALL
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\7x Intelligence"
  SetOutPath $INSTDIR
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ; Keep the Windows credential target. Retire only the C# executable in the shared install directory.
  IfFileExists "$INSTDIR\7x Intelligence.exe" 0 sevenx_legacy_done
  IfFileExists "$INSTDIR\7x Intelligence.csharp-backup" sevenx_legacy_done
  ClearErrors
  Rename "$INSTDIR\7x Intelligence.exe" "$INSTDIR\7x Intelligence.csharp-backup"
  IfErrors sevenx_legacy_done
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\7xIntelligence" "SystemComponent" 1
  sevenx_legacy_done:
!macroend
