@echo off
chcp 65001 >nul
title Jogo da Residencia
cd /d "%~dp0"

rem Se o Windows Terminal estiver instalado, abre o jogo nele (mostra emojis).
if not defined WT_SESSION (
    where wt >nul 2>nul && (
        start "" wt -d "%~dp0." cmd /c "chcp 65001 >nul & python jogo.py & pause"
        exit /b
    )
)

python jogo.py
pause
