@echo off
REM Windows: nhap dup file nay de cai thu vien (neu thieu), build app, copy build sang api va chay server.
REM Dat file nay trong thu muc goc chua api\ va app\ (cung cho voi run.command).
setlocal
cd /d "%~dp0"
set "ROOT=%CD%"
set "API=%ROOT%\api"
set "APP=%ROOT%\app"

REM ---- Kiem tra moi truong
where node >nul 2>nul || (set "MSG=Chua cai Node.js (can ban LTS 18/20). Tai tai nodejs.org." & goto :die)
where npm  >nul 2>nul || (set "MSG=Chua cai npm." & goto :die)
if not exist "%API%\server.js"   (set "MSG=Khong thay %API%\server.js" & goto :die)
if not exist "%APP%\package.json" (set "MSG=Khong thay %APP%\package.json" & goto :die)

REM ---- Cai thu vien neu thieu
if not exist "%API%\node_modules" (
  echo.
  echo ==^> Cai thu vien API
  pushd "%API%"
  call npm install
  if errorlevel 1 (popd & set "MSG=npm install cho API that bai." & goto :die)
  popd
)
if not exist "%APP%\node_modules" (
  echo.
  echo ==^> Cai thu vien app
  pushd "%APP%"
  call npm install
  if errorlevel 1 (popd & set "MSG=npm install cho app that bai." & goto :die)
  popd
)

REM ---- Build app
echo.
echo ==^> Build app (npm run build)
pushd "%APP%"
call npm run build
if errorlevel 1 (popd & set "MSG=Build app that bai." & goto :die)
popd
if not exist "%APP%\build\index.html" (set "MSG=Build khong tao ra %APP%\build\index.html" & goto :die)

REM ---- Copy build sang api\build
echo.
echo ==^> Copy build sang api\build
if exist "%API%\build" rmdir /s /q "%API%\build"
xcopy "%APP%\build" "%API%\build" /E /I /Y /Q >nul
if not exist "%API%\build\index.html" (set "MSG=Copy build that bai." & goto :die)

REM ---- Kiem tra server.js co khoi giao dien React
findstr /C:"APP_BUILD" "%API%\server.js" >nul 2>nul
if errorlevel 1 (set "MSG=api\server.js chua co khoi giao dien React." & goto :die)

REM ---- Chay server
echo.
echo ==^> Chay server tai http://localhost (dong cua so hoac Ctrl+C de dung)
cd /d "%API%"
node server.js
echo.
echo Server da dung (ma %ERRORLEVEL%).
pause
exit /b 0

:die
echo.
echo LOI: %MSG%
echo Nhan phim bat ky de dong cua so.
pause >nul
exit /b 1
