@echo off
rem E_DX SCREEN TERMINAL PLUS - double-click to start.
rem Uses the Node.js bundled in the "node" folder if there is one, otherwise the installed one.
title E_DX SCREEN TERMINAL PLUS
set "EDX_HOME=%~dp0"
set "NODE=node"
if exist "%EDX_HOME%node\node.exe" set "NODE=%EDX_HOME%node\node.exe"
"%NODE%" --version >nul 2>&1 || (echo Node.js was not found. Download the Windows zip that includes it, or install Node.js. & pause & exit /b 1)
"%NODE%" "%EDX_HOME%bin\edx-terminal.js" %* --app
if errorlevel 1 pause
