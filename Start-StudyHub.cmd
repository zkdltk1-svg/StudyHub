@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Starting StudyHub Offline PWA at http://127.0.0.1:8765 ...
python serve.py --host 127.0.0.1 --port 8765 --open
pause
