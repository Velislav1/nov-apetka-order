@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Връщам демото в началното състояние (всички промени от показването се губят)...
taskkill /im pocketbase.exe /f >nul 2>&1
timeout /t 1 >nul
if exist "demo_data" rmdir /s /q "demo_data"
robocopy "demo_data_chisto" "demo_data" /E >nul
echo Готово. Пуснете „Пусни демото“.
pause
