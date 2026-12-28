# Windows-only test runner. Use the original cluster for disposable databases.
[CmdletBinding()]
param([switch]$ApiOnly, [switch]$LiveNearby, [switch]$LiveLandmarks, [switch]$LiveRegions)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$profilePath = Join-Path $root 'postgres-original.local'
$original = Import-Clixml -LiteralPath $profilePath
if ($original -isnot [System.Management.Automation.PSCredential] -or $original.UserName -ne 'voyanta') {
    throw 'The original development database credential is unavailable.'
}
Push-Location $root
try {
    & pg_isready -h 127.0.0.1 -p 55439 -U voyanta -d postgres
    if ($LASTEXITCODE -ne 0) {
        throw 'Start the original .local-db cluster on 55439 before running the isolated test suite.'
    }
    $start = New-Object System.Diagnostics.ProcessStartInfo
    $start.FileName = Join-Path $root '.venv\Scripts\python.exe'
    $start.UseShellExecute = $false
    $start.WorkingDirectory = $root
    $start.Arguments = '-m backend.verify'
    if ($ApiOnly) { $start.Arguments += ' --api-only' }
    if ($LiveNearby) { $start.Arguments = '-m tests.live_discovery --nearby' }
    if ($LiveLandmarks) {
        $start.Arguments = '-m tests.live_discovery --landmarks Agra Paris Munnar Kyoto'
        $start.EnvironmentVariables['PYTHONIOENCODING'] = 'utf-8'
    }
    if ($LiveRegions) {
        $start.Arguments = '-m tests.live_discovery --regions Rajasthan Kerala Goa Japan "Ernakulam district" Paris Kumbalangi'
        $start.EnvironmentVariables['PYTHONIOENCODING'] = 'utf-8'
    }
    $start.EnvironmentVariables['SQL_HOST'] = '127.0.0.1'
    $start.EnvironmentVariables['SQL_PORT'] = '55439'
    $start.EnvironmentVariables['SQL_DB_NAME'] = 'postgres'
    $start.EnvironmentVariables['SQL_USER'] = $original.UserName
    $start.EnvironmentVariables['SQL_PASSWORD'] = $original.GetNetworkCredential().Password
    $test = [System.Diagnostics.Process]::Start($start)
    $start.EnvironmentVariables.Remove('SQL_PASSWORD')
    $test.WaitForExit()
    if ($test.ExitCode -ne 0) { throw 'Verification failed.' }
} finally {
    Pop-Location
}
