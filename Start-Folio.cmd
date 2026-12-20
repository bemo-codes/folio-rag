@echo off
setlocal DisableDelayedExpansion
pushd "%~dp0" || exit /b 1
for %%D in (RAGenv venv .venv) do (
    if exist "%%D\Scripts\python.exe" (
        "%%D\Scripts\python.exe" start_folio.py
        goto finish
    )
)
py -3.11 -V >nul 2>&1
if errorlevel 1 goto fallback
py -3.11 start_folio.py
goto finish
:fallback
python -c "import sys; sys.exit(sys.version_info[:2] != (3, 11))" >nul 2>&1
if errorlevel 1 (
    echo Install Python 3.11 with the Python launcher, then reopen Start-Folio.cmd.
    popd
    pause
    exit /b 1
)
python start_folio.py
:finish
set "result=%errorlevel%"
popd
if not "%result%"=="0" pause
exit /b %result%
