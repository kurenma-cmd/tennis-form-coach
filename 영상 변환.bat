@echo off
chcp 65001 >nul
title 영상 변환 (H.264)
setlocal enabledelayedexpansion

echo ==============================================
echo   영상 변환 - 스마트폰 영상(HEVC)을 H.264 MP4로
echo ==============================================
echo.
echo  사용법: 변환할 영상 파일을 이 파일(영상 변환.bat) 위로 끌어다 놓으세요.
echo          (여러 개를 한꺼번에 놓아도 돼요)
echo  결과:   원본과 같은 폴더에 "원본이름_h264.mp4" 로 저장돼요. 원본은 그대로 둬요.
echo.

rem --- ffmpeg 찾기 ---
set "FFMPEG="
where ffmpeg >nul 2>nul && set "FFMPEG=ffmpeg"
if not defined FFMPEG if exist "%LOCALAPPDATA%\Microsoft\WinGet\Links\ffmpeg.exe" set "FFMPEG=%LOCALAPPDATA%\Microsoft\WinGet\Links\ffmpeg.exe"

if not defined FFMPEG (
  echo 변환 프로그램^(ffmpeg^)이 필요해요. 아직 설치되어 있지 않아요.
  choice /c YN /n /m "지금 설치할까요? (winget 사용, 약 100MB) [Y/N] "
  if errorlevel 2 (
    echo 설치하지 않아 종료해요.
    pause
    exit /b 1
  )
  winget install --id Gyan.FFmpeg -e --silent --accept-package-agreements --accept-source-agreements
  where ffmpeg >nul 2>nul && set "FFMPEG=ffmpeg"
  if not defined FFMPEG if exist "%LOCALAPPDATA%\Microsoft\WinGet\Links\ffmpeg.exe" set "FFMPEG=%LOCALAPPDATA%\Microsoft\WinGet\Links\ffmpeg.exe"
  if not defined FFMPEG (
    echo.
    echo 설치는 끝났지만 이 창에서 바로 찾지 못했어요. 이 창을 닫고 영상 변환.bat 을 다시 실행해 주세요.
    pause
    exit /b 1
  )
)

rem --- 파일이 안 끌려왔으면 직접 입력 ---
set "COUNT=0"
set "OK=0"
if "%~1"=="" (
  set "INPUT="
  set /p "INPUT=변환할 영상 파일을 이 창에 끌어다 놓고 Enter: "
  if not defined INPUT (
    echo 파일이 없어 종료해요.
    pause
    exit /b 1
  )
  set "INPUT=!INPUT:"=!"
  call :convert "!INPUT!"
) else (
  for %%F in (%*) do call :convert "%%~F"
)

echo.
echo ==============================================
echo   완료: !OK! / !COUNT! 개 변환
echo ==============================================
echo 변환된 "_h264.mp4" 파일을 앱의 '내 영상'(또는 기준 영상)으로 고르세요.
echo.
pause
exit /b 0

:convert
set /a COUNT+=1
set "SRC=%~1"
if not exist "%~1" (
  echo [건너뜀] 파일을 찾을 수 없어요: %~1
  exit /b 0
)
set "DST=%~dpn1_h264.mp4"
echo.
echo [변환 중] %~nx1
rem 소리는 분석에 필요 없어 제외(-an), 10비트/HDR 영상도 일반 8비트(yuv420p)로 변환
call "%FFMPEG%" -hide_banner -loglevel error -stats -y -i "%~1" -c:v libx264 -crf 23 -preset medium -pix_fmt yuv420p -an -movflags +faststart "%DST%"
if errorlevel 1 (
  echo [실패] %~nx1 - 변환 중 오류가 났어요.
  exit /b 0
)
echo [완료] %DST%
set /a OK+=1
exit /b 0
