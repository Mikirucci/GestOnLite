@echo off
rem Fa partire il gestionale all'accensione del computer (dopo l'accesso dell'utente).
powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Startup')+'\Gestionale.lnk'); $s.TargetPath=(Resolve-Path '%~dp0..\Avvia (Windows).bat').Path; $s.WorkingDirectory=(Resolve-Path '%~dp0..').Path; $s.Save()"
echo Fatto. Il gestionale partira' a ogni accensione.
pause
