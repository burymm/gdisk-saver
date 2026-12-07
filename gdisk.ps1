# Convenience wrapper for PowerShell on Windows.
#
#   .\gdisk.ps1                    interactive mode
#   .\gdisk.ps1 <url>              one document
#   .\gdisk.ps1 --file queue.txt   everything from the queue
#
$ErrorActionPreference = 'Stop'
node (Join-Path $PSScriptRoot 'bin\gdisk-saver.mjs') @args
