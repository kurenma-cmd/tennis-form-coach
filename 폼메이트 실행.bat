@echo off
chcp 65001 >nul
title 폼메이트 서버
cd /d "%~dp0"

echo ==============================================
echo   폼메이트 - 기준 영상과 내 스윙 비교
echo ==============================================
echo.

rem --- Node.js 확인 ---
where node >nul 2>nul
if errorlevel 1 (
  echo [오류] Node.js가 설치되어 있지 않아요. https://nodejs.org 에서 설치한 뒤 다시 실행해 주세요.
  pause
  exit /b 1
)

rem --- 처음 실행이면 필요한 패키지 설치 ---
if not exist node_modules (
  echo [1/3] 처음 한 번만 필요한 패키지를 설치하고 있어요... 잠시만 기다려 주세요.
  call npm install
  if errorlevel 1 (
    echo [오류] 패키지 설치에 실패했어요. 인터넷 연결을 확인해 주세요.
    pause
    exit /b 1
  )
)

rem --- 유튜브 다운로더 확인 ---
if not exist tools\yt-dlp.exe (
  echo [2/3] 유튜브 다운로더^(yt-dlp^)를 내려받고 있어요...
  if not exist tools mkdir tools
  powershell -NoProfile -Command "Invoke-WebRequest -Uri 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe' -OutFile 'tools\yt-dlp.exe'"
  if not exist tools\yt-dlp.exe (
    echo [경고] yt-dlp를 받지 못했어요. 유튜브 주소 입력은 쓸 수 없지만 파일 선택은 가능해요.
  )
)

rem --- 휴대폰 접속용 주소(같은 Wi-Fi) 찾기 ---
set "IP="
for /f "usebackq delims=" %%i in (`powershell -NoProfile -Command "(Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notmatch '^(127|169)' -and $_.InterfaceAlias -match 'Wi-Fi|Ethernet|이더넷' } | Select-Object -First 1).IPAddress"`) do set "IP=%%i"

rem --- 방화벽 규칙이 없으면 (휴대폰 접속용) 추가할지 물어보기 ---
netsh advfirewall firewall show rule name="FormMate dev" >nul 2>nul
if errorlevel 1 (
  echo.
  echo 휴대폰에서 접속하려면 Windows 방화벽에서 5173 포트를 열어야 해요. ^(한 번만, 관리자 승인 필요^)
  choice /c YN /n /m "지금 열까요? [Y/N] "
  if not errorlevel 2 (
    powershell -NoProfile -Command "Start-Process netsh -Verb RunAs -Wait -ArgumentList 'advfirewall firewall add rule name=\"FormMate dev\" dir=in action=allow protocol=TCP localport=5173 profile=private'"
  )
)

rem --- 이미 서버가 켜져 있으면 브라우저만 열기 ---
powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort 5173 -State Listen -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }"
if not errorlevel 1 (
  echo.
  echo 서버가 이미 실행 중이에요. 브라우저를 열게요.
  start "" "http://localhost:5173/"
  timeout /t 3 >nul
  exit /b 0
)

echo.
echo [3/3] 서버를 시작해요.
echo.
echo   노트북에서 :  http://localhost:5173/
if defined IP (
  echo   휴대폰에서 :  http://%IP%:5173/   ^(같은 Wi-Fi에 연결^)
)
echo.
echo   * 이 창을 닫으면 서버가 꺼져요. 사용이 끝나면 닫아 주세요.
echo   * 유튜브 영상은 이 폴더의 downloads 폴더에 저장돼요.
echo.

rem 서버가 뜰 시간을 주고 브라우저 열기
start "" cmd /c "timeout /t 4 >nul & start http://localhost:5173/"

call npm run dev -- --port 5173 --strictPort

echo.
echo 서버가 종료되었어요.
pause
