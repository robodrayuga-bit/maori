@echo off
setlocal
cd /d "%~dp0"
title Maori

where javac >nul 2>nul
if errorlevel 1 (
    echo [Maori] javac was not found on Windows.
    echo.
    echo Please install a Windows JDK 17 or newer, then run this file again.
    echo Recommended: Microsoft Build of OpenJDK or Eclipse Temurin.
    echo.
    echo Note: a JDK installed inside WSL cannot be used by this file.
    echo If you do not want to install Java, open Maori.html in your browser instead.
    echo.
    pause
    exit /b 1
)

echo [Maori] Compiling...
javac -encoding UTF-8 Main.java
if errorlevel 1 (
    echo.
    echo [Maori] Compile failed. Please check the error above.
    pause
    exit /b 1
)

echo [Maori] Starting the game...
java Main
if errorlevel 1 (
    echo.
    echo [Maori] The game exited with an error. Please check the message above.
    pause
    exit /b 1
)

endlocal
