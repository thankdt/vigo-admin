@echo off
title Vigo Signer - Ky so USB Token HTX
chcp 65001 >nul
echo Dang khoi dong Vigo Signer (http://127.0.0.1:17890)...
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0VigoSigner.ps1"
if errorlevel 1 (
    echo.
    echo [LOI] Khong the khoi dong Vigo Signer. Vui long kiem tra lai xem cong 17890 co dang duoc chay o cua so khac khong.
    pause
)
