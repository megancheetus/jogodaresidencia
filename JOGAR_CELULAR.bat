@echo off
chcp 65001 >nul
title Jogo da Residencia (servidor - modo rede)
cd /d "%~dp0"
rem Igual ao JOGAR.bat, mas o celular no mesmo Wi-Fi tambem consegue abrir o jogo.
rem O endereco para digitar no celular aparece nesta janela. Para encerrar, feche esta janela.
python servidor.py --rede
