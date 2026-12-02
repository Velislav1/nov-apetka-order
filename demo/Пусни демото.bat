@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Демо – Заявки за аптеки
if not exist "pocketbase.exe" (
  echo Разархивирам сървъра - само първия път...
  powershell -NoProfile -Command "Expand-Archive -Force 'pocketbase-windows.zip' '.'"
)
if not exist "demo_data\data.db" (
  echo Подготвям демо аптеката...
  robocopy "demo_data_chisto" "demo_data" /E >nul
)
echo.
echo  Демото работи. НЕ затваряйте този прозорец, докато показвате програмата.
echo  Програмата се отваря в браузъра: http://127.0.0.1:8090/?a=demo
echo.
echo  Вход:  Иван  / demo123   (Поръчващ – вижда таблото)
echo         Елена / demo123   (Помощник)
echo         Мария / demo123   (Служител – изпраща заявки)
echo.
echo  За край: затворете този прозорец.
echo.
start "" cmd /c "timeout /t 3 >nul & start http://127.0.0.1:8090/?a=demo"
pocketbase.exe serve --dir=demo_data --hooksDir=..\pb_hooks --migrationsDir=..\pb_migrations --publicDir=..\pb_public --http=127.0.0.1:8090
