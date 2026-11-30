param(
    [Parameter(Mandatory)]
    [ValidateSet('Verify', 'Integration', 'E2E', 'Serve')]
    [string]$Mode
)

$node = Get-Command node.exe -CommandType Application -ErrorAction Stop
$credential = Get-Credential -Message 'PostgreSQL login for qnext_queue_rehearsal_61650a3 on port 5433'
if (-not $credential) {
    return
}

$settings = @('QNEXT_QUEUE_DATABASE_URL', 'QNEXT_QUEUE_GUARD', 'NODE_OPTIONS', 'NODE_PATH')
$previous = @{}
foreach ($setting in $settings) {
    $previous[$setting] = [Environment]::GetEnvironmentVariable($setting, 'Process')
}

try {
    $dbUser = [Uri]::EscapeDataString($credential.UserName)
    $dbPassword = [Uri]::EscapeDataString($credential.GetNetworkCredential().Password)
    $env:QNEXT_QUEUE_DATABASE_URL = 'postgresql://{0}:{1}@127.0.0.1:5433/qnext_queue_rehearsal_61650a3' -f $dbUser, $dbPassword
    Remove-Item Env:QNEXT_QUEUE_GUARD, Env:NODE_OPTIONS, Env:NODE_PATH -ErrorAction SilentlyContinue
    & $node.Source (Join-Path $PSScriptRoot 'queue-rehearsal.cjs') ($Mode.ToLowerInvariant())
    if ($LASTEXITCODE -ne 0) {
        throw 'The QNext queue rehearsal command failed. See the launcher result above.'
    }
} finally {
    foreach ($setting in $settings) {
        [Environment]::SetEnvironmentVariable($setting, $previous[$setting], 'Process')
    }
    Remove-Variable credential, dbUser, dbPassword, previous -ErrorAction SilentlyContinue
}
