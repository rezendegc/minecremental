# Builds Minecremental.html: index.html with style.css and every js/*.js inlined (single file you can share or host).
# Run from the repo root:  powershell -File tools/build.ps1   (or, if scripts are blocked: see CLAUDE.md)
$root = if ($PSScriptRoot) { Split-Path -Parent $PSScriptRoot } else { (Get-Location).Path }
$html = [IO.File]::ReadAllText("$root\index.html"); $css = [IO.File]::ReadAllText("$root\style.css")
$html = $html.Replace('<link rel="stylesheet" href="style.css">', "<style>`n$css`n</style>")
foreach ($m in [regex]::Matches($html, '<script src="(js/[a-z]+\.js)"></script>')) { $js = [IO.File]::ReadAllText("$root\" + $m.Groups[1].Value); $html = $html.Replace($m.Value, "<script>`n$js`n</script>") }
[IO.File]::WriteAllText("$root\Minecremental.html", $html, (New-Object Text.UTF8Encoding $false))
Write-Output ("Minecremental.html: " + (Get-Item "$root\Minecremental.html").Length + " bytes")
