@echo off
rem Convenience wrapper for Windows: runs the tool without remembering the path.
rem
rem   gdisk                      interactive mode
rem   gdisk <url>                one document
rem   gdisk --file queue.txt     everything from the queue
rem
setlocal
node "%~dp0bin\gdisk-saver.mjs" %*
