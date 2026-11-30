param(
    [Parameter(Mandatory)]
    [ValidateSet('Verify', 'Integration', 'E2E', 'Serve')]
    [string]$Mode
)

$node = Get-Command node.exe -CommandType Application -ErrorAction Stop | Select-Object -First 1
$credential = Get-Credential -Message 'PostgreSQL login for qnext_safwan_rehearsal_d79205d on port 5433'
if (-not $credential) {
    return
}

$settings = @('QNEXT_SAFWAN_DATABASE_URL', 'QNEXT_SAFWAN_GUARD', 'NODE_OPTIONS', 'NODE_PATH')
$previous = @{}
foreach ($setting in $settings) {
    $previous[$setting] = [Environment]::GetEnvironmentVariable($setting, 'Process')
}

try {
    $dbUser = [Uri]::EscapeDataString($credential.UserName)
    $dbPassword = [Uri]::EscapeDataString($credential.GetNetworkCredential().Password)
    $env:QNEXT_SAFWAN_DATABASE_URL = 'postgresql://{0}:{1}@127.0.0.1:5433/qnext_safwan_rehearsal_d79205d' -f $dbUser, $dbPassword
    Remove-Item Env:QNEXT_SAFWAN_GUARD, Env:NODE_OPTIONS, Env:NODE_PATH -ErrorAction SilentlyContinue
    & $node.Source (Join-Path $PSScriptRoot 'safwan-rehearsal.cjs') ($Mode.ToLowerInvariant())
    if ($LASTEXITCODE -ne 0) {
        throw 'The QNext Safwan rehearsal command failed. See the launcher result above.'
    }
} finally {
    foreach ($setting in $settings) {
        [Environment]::SetEnvironmentVariable($setting, $previous[$setting], 'Process')
    }
    Remove-Variable credential, dbUser, dbPassword, previous -ErrorAction SilentlyContinue
}
