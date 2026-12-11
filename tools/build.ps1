# Builds Minecremental.html: index.html with style.css and every js/*.js inlined (single file you can share or host).
# Also stamps GAME_VERSION (js/data.js) into index.html's "?v=" script links, so browsers fetch fresh scripts after a deploy.
# Run from the repo root:  powershell -File tools/build.ps1   (or, if scripts are blocked: see CLAUDE.md)
$root = if ($PSScriptRoot) { Split-Path -Parent $PSScriptRoot } else { (Get-Location).Path }
$utf8 = New-Object Text.UTF8Encoding $false
$ver = [regex]::Match([IO.File]::ReadAllText("$root\js\data.js"), 'const GAME_VERSION = (\d+);').Groups[1].Value
$index = [IO.File]::ReadAllText("$root\index.html")
$index = [regex]::Replace($index, '<script src="(js/[a-z]+\.js)(\?v=\d+)?"></script>', { param($m) '<script src="' + $m.Groups[1].Value + '?v=' + $ver + '"></script>' })
[IO.File]::WriteAllText("$root\index.html", $index, $utf8)
$html = $index; $css = [IO.File]::ReadAllText("$root\style.css")
$html = $html.Replace('<link rel="stylesheet" href="style.css">', "<style>`n$css`n</style>")
foreach ($m in [regex]::Matches($html, '<script src="(js/[a-z]+\.js)(\?v=\d+)?"></script>')) { $js = [IO.File]::ReadAllText("$root\" + $m.Groups[1].Value); $html = $html.Replace($m.Value, "<script>`n$js`n</script>") }
[IO.File]::WriteAllText("$root\Minecremental.html", $html, $utf8)
Write-Output ("Minecremental.html: " + (Get-Item "$root\Minecremental.html").Length + " bytes, version " + $ver)
