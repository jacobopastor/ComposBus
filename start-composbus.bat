@echo off
setlocal
cd /d "%~dp0"

set "URL=http://127.0.0.1:5174/"
set "PORT=5174"

curl.exe --silent --fail --output NUL "%URL%" >nul 2>nul
if errorlevel 1 (
  if exist "%LocalAppData%\Python\pythoncore-3.14-64\python.exe" (
    start "ComposBus local server" /min /d "%~dp0" "%LocalAppData%\Python\pythoncore-3.14-64\python.exe" "%~dp0scripts\serve.py"
  ) else (
    where py.exe >nul 2>nul
    if not errorlevel 1 (
      start "ComposBus local server" /min /d "%~dp0" py.exe -3 "%~dp0scripts\serve.py"
    ) else (
      where python.exe >nul 2>nul
      if not errorlevel 1 (
        start "ComposBus local server" /min /d "%~dp0" python.exe "%~dp0scripts\serve.py"
      ) else (
        where node.exe >nul 2>nul
        if not errorlevel 1 (
          start "ComposBus local server" /min /d "%~dp0" node.exe "%~dp0scripts\serve.mjs"
        ) else (
          echo Neither Python nor Node.js was found. Install one of them to run ComposBus.
          pause
          exit /b 1
        )
      )
    )
  )
  timeout /t 2 /nobreak >nul
  curl.exe --silent --fail --output NUL "%URL%" >nul 2>nul
  if errorlevel 1 (
    echo ComposBus did not respond at %URL%.
    pause
    exit /b 1
  )
)

start "" "%URL%"
endlocal
