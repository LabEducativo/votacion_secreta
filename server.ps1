# Servidor Local HTTP para Votaciones Scouts de Aragón
# Ejecuta un servidor web en Windows sin necesidad de instalar Apache, Node ni Python

$port = 3000
$baseDir = $PSScriptRoot

# Detectar IP local en la red Wi-Fi / LAN
$localIp = (Get-NetIPAddress -AddressFamily IPv4 -InterfaceAlias "Wi-Fi*","Ethernet*","vEthernet*" -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -notlike "127.*" -and $_.IPAddress -notlike "169.254.*" } | Select-Object -First 1).IPAddress
if (-not $localIp) { $localIp = "localhost" }

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$port/")
try {
    $listener.Prefixes.Add("http://$localIp`:$port/")
} catch {}

try {
    $listener.Start()
} catch {
    Write-Host "Iniciando solo en localhost..."
    $listener = New-Object System.Net.HttpListener
    $listener.Prefixes.Add("http://localhost:$port/")
    $listener.Start()
}

Clear-Host
Write-Host "=================================================================" -ForegroundColor DarkMagenta
Write-Host "   ⚜️  SISTEMA DE VOTACIÓN SECRETA · SCOUTS DE ARAGÓN (ASDE)" -ForegroundColor Yellow
Write-Host "=================================================================" -ForegroundColor DarkMagenta
Write-Host ""
Write-Host "  💻 Panel de Mesa Electoral (Admin):" -ForegroundColor Cyan
Write-Host "     http://localhost:$port/admin.html" -ForegroundColor White
Write-Host ""
Write-Host "  📱 Acceso para Votantes desde Teléfonos Móviles / Otros Navegadores:" -ForegroundColor Green
Write-Host "     http://$localIp`:$port/" -ForegroundColor Yellow
Write-Host ""
Write-Host "  (Presiona Ctrl+C en esta ventana para detener el servidor)" -ForegroundColor Gray
Write-Host "=================================================================" -ForegroundColor DarkMagenta
Write-Host ""

$dataDir = Join-Path $baseDir "data"
if (-not (Test-Path $dataDir)) { New-Item -ItemType Directory -Path $dataDir -Force | Out-Null }
$dataFile = Join-Path $dataDir "storage.json"
if (-not (Test-Path $dataFile)) {
    '{"polls":[],"tokens":{},"ballots":{}}' | Out-File -FilePath $dataFile -Encoding utf8
}

function Get-Store {
    try {
        $content = Get-Content -Raw -Path $dataFile -Encoding utf8
        return ConvertFrom-Json $content
    } catch {
        return @{ polls = @(); tokens = @{}; ballots = @{} }
    }
}

function Save-Store($obj) {
    try {
        $json = ConvertTo-Json -InputObject $obj -Depth 10
        [System.IO.File]::WriteAllText($dataFile, $json, [System.Text.Encoding]::UTF8)
    } catch {}
}

while ($listener.IsListening) {
    $context = $listener.GetContext()
    $request = $context.Request
    $response = $context.Response

    $response.Headers.Add("Access-Control-Allow-Origin", "*")
    $response.Headers.Add("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
    $response.Headers.Add("Access-Control-Allow-Headers", "Content-Type")

    if ($request.HttpMethod -eq "OPTIONS") {
        $response.StatusCode = 200
        $response.Close()
        continue
    }

    $rawUrl = $request.RawUrl
    $urlPath = $request.Url.AbsolutePath

    # API ENDPOINTS
    if ($urlPath -match "^/api/") {
        $response.ContentType = "application/json; charset=utf-8"
        $action = $request.QueryString["action"]

        if ($request.HttpMethod -eq "GET") {
            $store = Get-Store
            if ($action -eq "get_polls") {
                $out = @{ success = $true; polls = $store.polls }
                $buffer = [System.Text.Encoding]::UTF8.GetBytes((ConvertTo-Json $out -Depth 10))
                $response.OutputStream.Write($buffer, 0, $buffer.Length)
            }
            elseif ($action -eq "get_poll_data") {
                $pollId = $request.QueryString["pollId"]
                $poll = $null
                foreach ($p in $store.polls) {
                    if ($p.id -eq $pollId) { $poll = $p; break }
                }
                $pid = $pollId
                $toks = $store.tokens.$pid
                $blts = $store.ballots.$pid
                $out = @{ success = $true; poll = $poll; tokens = $toks; ballots = $blts }
                $buffer = [System.Text.Encoding]::UTF8.GetBytes((ConvertTo-Json $out -Depth 10))
                $response.OutputStream.Write($buffer, 0, $buffer.Length)
            }
            elseif ($action -eq "verify_token") {
                $token = ($request.QueryString["token"] + "").Trim().ToUpper()
                $foundToken = $null
                $matchingPoll = $null

                foreach ($p in $store.polls) {
                    $pid = $p.id
                    $toks = $store.tokens.$pid
                    if ($toks) {
                        foreach ($t in $toks) {
                            if (($t.token + "").ToUpper() -eq $token) {
                                $foundToken = $t
                                $matchingPoll = $p
                                break
                            }
                        }
                    }
                    if ($foundToken) { break }
                }

                if (-not $foundToken) {
                    $out = @{ success = $false; error = "Código no encontrado en el padrón." }
                } elseif ($foundToken.status -eq "used") {
                    $out = @{ success = $false; error = "Este código ya ha sido consumido." }
                } elseif ($matchingPoll.status -ne "active") {
                    $out = @{ success = $false; error = "La votación se encuentra cerrada." }
                } else {
                    $out = @{ success = $true; valid = $true; poll = $matchingPoll; token = $foundToken.token }
                }
                $buffer = [System.Text.Encoding]::UTF8.GetBytes((ConvertTo-Json $out -Depth 10))
                $response.OutputStream.Write($buffer, 0, $buffer.Length)
            }
            else {
                $buffer = [System.Text.Encoding]::UTF8.GetBytes('{"success":false,"error":"Acción no válida"}')
                $response.OutputStream.Write($buffer, 0, $buffer.Length)
            }
        }
        elseif ($request.HttpMethod -eq "POST") {
            $reader = New-Object System.IO.StreamReader($request.InputStream, $request.ContentEncoding)
            $body = $reader.ReadToEnd()
            $reader.Close()
            $json = ConvertFrom-Json $body

            $store = Get-Store

            if ($action -eq "sync_all") {
                if ($json.polls) { $store.polls = $json.polls }
                if ($json.tokens) { $store.tokens = $json.tokens }
                if ($json.ballots) { $store.ballots = $json.ballots }
                Save-Store $store
                $buffer = [System.Text.Encoding]::UTF8.GetBytes('{"success":true}')
                $response.OutputStream.Write($buffer, 0, $buffer.Length)
            }
            elseif ($action -eq "cast_vote") {
                $pollId = $json.pollId
                $token = ($json.token + "").Trim().ToUpper()
                $selections = $json.selections

                $pid = $pollId
                $toks = $store.tokens.$pid
                $tokIndex = -1
                for ($i=0; $i -lt $toks.Count; $i++) {
                    if (($toks[$i].token + "").ToUpper() -eq $token) {
                        $tokIndex = $i
                        break
                    }
                }

                if ($tokIndex -eq -1) {
                    $buffer = [System.Text.Encoding]::UTF8.GetBytes('{"success":false,"error":"Token no válido"}')
                    $response.OutputStream.Write($buffer, 0, $buffer.Length)
                } elseif ($toks[$tokIndex].status -eq "used") {
                    $buffer = [System.Text.Encoding]::UTF8.GetBytes('{"success":false,"error":"Token ya consumido"}')
                    $response.OutputStream.Write($buffer, 0, $buffer.Length)
                } else {
                    $now = (Get-Date).ToString("o")
                    $toks[$tokIndex].status = "used"
                    $toks[$tokIndex].usedAt = $now

                    # Hash recibo
                    $sha = [System.Security.Cryptography.SHA256]::Create()
                    $hashBytes = $sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes("$pollId`:$token`:$now`:$([System.Guid]::NewGuid())"))
                    $receipt = -join ($hashBytes | ForEach-Object { "{0:x2}" -f $_ })

                    if (-not $store.ballots.$pid) { $store.ballots | Add-Member -MemberType NoteProperty -Name $pid -Value @() }
                    $ballot = @{
                        id = [System.Guid]::NewGuid().ToString()
                        pollId = $pollId
                        selections = $selections
                        castAt = $now
                        receiptHash = $receipt
                    }
                    $store.ballots.$pid += $ballot
                    Save-Store $store

                    $out = @{ success = $true; receiptHash = $receipt; timestamp = $now }
                    $buffer = [System.Text.Encoding]::UTF8.GetBytes((ConvertTo-Json $out -Depth 5))
                    $response.OutputStream.Write($buffer, 0, $buffer.Length)
                }
            }
        }
        $response.Close()
        continue
    }

    # STATIC FILES
    $filePath = $urlPath.TrimStart('/')
    if ([string]::IsNullOrWhiteSpace($filePath)) { $filePath = "index.html" }
    $localFile = Join-Path $baseDir $filePath

    if (Test-Path $localFile -PathType Leaf) {
        $ext = [System.IO.Path]::GetExtension($localFile).ToLower()
        $contentType = "text/plain"
        switch ($ext) {
            ".html" { $contentType = "text/html; charset=utf-8" }
            ".css"  { $contentType = "text/css; charset=utf-8" }
            ".js"   { $contentType = "application/javascript; charset=utf-8" }
            ".json" { $contentType = "application/json; charset=utf-8" }
            ".jpg"  { $contentType = "image/jpeg" }
            ".jpeg" { $contentType = "image/jpeg" }
            ".png"  { $contentType = "image/png" }
            ".svg"  { $contentType = "image/svg+xml" }
            ".ico"  { $contentType = "image/x-icon" }
        }
        $response.ContentType = $contentType
        $bytes = [System.IO.File]::ReadAllBytes($localFile)
        $response.ContentLength64 = $bytes.Length
        $response.OutputStream.Write($bytes, 0, $bytes.Length)
    } else {
        $response.StatusCode = 404
        $buffer = [System.Text.Encoding]::UTF8.GetBytes("Archivo no encontrado")
        $response.OutputStream.Write($buffer, 0, $buffer.Length)
    }
    $response.Close()
}
