@echo off
setlocal
set "ROOT=%~dp0"
if not exist "%ROOT%runtime\node\node.exe" (
  echo لم تكتمل الحزمة: Node.js المحلي غير موجود.
  pause
  exit /b 1
)
start "Family Tree Local" /min "%ROOT%runtime\node\node.exe" "%ROOT%scripts\offline-start.mjs"
timeout /t 3 /nobreak >nul
start "" "http://localhost:8090"
echo شجرة العائلة تعمل محلياً على http://localhost:8090
echo لإيقافها شغّل stop-local.cmd
