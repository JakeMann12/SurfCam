@echo off
cd /d "%~dp0"
uv run python surfcams_desktop.py
if errorlevel 1 pause
