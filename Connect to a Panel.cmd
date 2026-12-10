@echo off
rem Opens a remote E_DX SCREEN TERMINAL PLUS panel in its own window.
set "EDX_HOME=%~dp0"
set "NODE=node"
if exist "%EDX_HOME%node\node.exe" set "NODE=%EDX_HOME%node\node.exe"
set /p URL=Panel address (e.g. https://192.168.1.20:25580/): 
"%NODE%" "%EDX_HOME%bin\edx-terminal.js" --connect "%URL%"
