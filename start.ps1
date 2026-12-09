$env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
$env:PYTHONUTF8 = '1'
Set-Location $PSScriptRoot
Write-Host "Starting K STUDIO. at http://localhost:8899" -ForegroundColor Cyan
& "$PSScriptRoot\.venv\Scripts\python.exe" -u -m uvicorn backend.main:app --host 127.0.0.1 --port 8899
