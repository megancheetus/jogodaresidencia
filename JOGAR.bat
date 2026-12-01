@echo off
chcp 65001 >nul
title Jogo da Residencia (servidor)
cd /d "%~dp0"
rem Liga o servidor local e abre o jogo no navegador.
rem Para encerrar, feche esta janela. A versao de terminal esta em JOGAR_TERMINAL.bat
python servidor.py
