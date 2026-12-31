@echo off
setlocal
cd /d "%~dp0"
echo CalculatorAgent - DeepSeek Flash
echo This session checks model access. Your prompts go to DeepSeek in model mode.
echo Enter a NEW key. It is hidden and will not be saved to disk.
powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop'; $secret=Read-Host 'New DeepSeek API key' -AsSecureString; try { $env:MODEL_KEY=([System.Net.NetworkCredential]::new('', $secret)).Password.Trim(); node deepseek.ts; exit $LASTEXITCODE } finally { $env:MODEL_KEY=$null; $secret.Dispose() }"
if errorlevel 1 pause
endlocal
