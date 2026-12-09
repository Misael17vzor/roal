<?php
declare(strict_types=1);

/**
 * Configuración central del API PHP 8 para ROAL Inventario.
 * Incluye conexión PDO a MySQL/MariaDB, carga de `.env.php`,
 * helpers JSON/CORS y autenticación JWT pura con HMAC-SHA256.
 */

function cargarEnvRoal(): array
{
    static $envCache = null;
    if ($envCache !== null) {
        return $envCache;
    }

    $rutasPosibles = [
        dirname(__DIR__, 2) . '/.env.php', // Raíz del proyecto o un nivel arriba de public_html
        dirname(__DIR__, 3) . '/.env.php', // Dos niveles arriba si public/ está anidado
        __DIR__ . '/.env.php',             // Fallback dentro de api/ (no recomendado en producción)
    ];

    $cargado = [];
    foreach ($rutasPosibles as $ruta) {
        if (is_file($ruta) && is_readable($ruta)) {
            $datos = require $ruta;
            if (is_array($datos)) {
                $cargado = $datos;
                break;
            }
        }
    }

    $envCache = $cargado;
    return $envCache;
}

function envRoal(string $clave, string $default = ''): string
{
    $env = cargarEnvRoal();
    if (array_key_exists($clave, $env) && $env[$clave] !== null && $env[$clave] !== '') {
        return (string)$env[$clave];
    }
    $val = getenv($clave);
    if ($val !== false && $val !== '') {
        return (string)$val;
    }
    return $default;
}

function configurarCabecerasApi(): void
{
    header('Content-Type: application/json; charset=utf-8');

    $origenPermitido = envRoal('CORS_ALLOW_ORIGIN', '*');
    $originHeader = $_SERVER['HTTP_ORIGIN'] ?? '';
    if ($origenPermitido === '*') {
        header('Access-Control-Allow-Origin: ' . ($originHeader !== '' ? $originHeader : '*'));
    } else {
        $lista = array_map('trim', explode(',', $origenPermitido));
        if ($originHeader !== '' && in_array($originHeader, $lista, true)) {
            header('Access-Control-Allow-Origin: ' . $originHeader);
            header('Vary: Origin');
        } elseif (!empty($lista[0])) {
            header('Access-Control-Allow-Origin: ' . $lista[0]);
        }
    }

    header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS');
    header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Requested-With');
    header('Cache-Control: no-store, no-cache, must-revalidate');

    if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') {
        http_response_code(204);
        exit;
    }
}

configurarCabecerasApi();

function responderJson(array $data, int $status = 200): void
{
    http_response_code($status);
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function responderError(string $mensaje, int $status = 400, array $extra = []): void
{
    responderJson(array_merge(['ok' => false, 'error' => $mensaje], $extra), $status);
}

function leerJsonBody(): array
{
    $raw = file_get_contents('php://input');
    if ($raw === false || trim($raw) === '') {
        return [];
    }
    $decoded = json_decode($raw, true);
    if (!is_array($decoded)) {
        responderError('Cuerpo JSON inválido.', 400);
    }
    return $decoded;
}

function obtenerPDO(): PDO
{
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }

    $host = envRoal('DB_HOST', 'localhost');
    $port = envRoal('DB_PORT', '3306');
    $db   = envRoal('DB_NAME', 'roal_inventario');
    $user = envRoal('DB_USER', 'root');
    $pass = envRoal('DB_PASS', '');

    $dsn = sprintf('mysql:host=%s;port=%s;dbname=%s;charset=utf8mb4', $host, $port, $db);

    try {
        $pdo = new PDO($dsn, $user, $pass, [
            PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES   => false,
        ]);
    } catch (PDOException $e) {
        responderError('Error de conexión a la base de datos MySQL.', 500);
    }

    return $pdo;
}

function base64UrlEncode(string $data): string
{
    return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
}

function base64UrlDecode(string $data): string|false
{
    $remainder = strlen($data) % 4;
    if ($remainder > 0) {
        $data .= str_repeat('=', 4 - $remainder);
    }
    return base64_decode(strtr($data, '-_', '+/'), true);
}

function obtenerJwtSecret(): string
{
    $secret = envRoal('JWT_SECRET', '');
    if ($secret === '') {
        // Fallback determinístico basado en credenciales DB si no se definió JWT_SECRET en pruebas
        $secret = hash('sha256', envRoal('DB_NAME', 'roal') . '|' . envRoal('DB_USER', 'roal') . '|roal_fallback_secret');
    }
    return $secret;
}

function generarJWT(array $payload, int $ttlSegundos = 604800): string
{
    $ahora = time();
    $claims = array_merge($payload, [
        'iat' => $ahora,
        'exp' => $ahora + $ttlSegundos,
    ]);

    $headerB64  = base64UrlEncode(json_encode(['alg' => 'HS256', 'typ' => 'JWT'], JSON_UNESCAPED_SLASHES));
    $payloadB64 = base64UrlEncode(json_encode($claims, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
    $firmaRaw   = hash_hmac('sha256', $headerB64 . '.' . $payloadB64, obtenerJwtSecret(), true);
    $firmaB64   = base64UrlEncode($firmaRaw);

    return $headerB64 . '.' . $payloadB64 . '.' . $firmaB64;
}

function verificarJWT(string $token): ?array
{
    $partes = explode('.', trim($token));
    if (count($partes) !== 3) {
        return null;
    }

    [$headerB64, $payloadB64, $firmaB64] = $partes;
    $headerJson = base64UrlDecode($headerB64);
    $payloadJson = base64UrlDecode($payloadB64);
    $firmaRecibida = base64UrlDecode($firmaB64);

    if ($headerJson === false || $payloadJson === false || $firmaRecibida === false) {
        return null;
    }

    $header = json_decode($headerJson, true);
    if (!is_array($header) || ($header['alg'] ?? '') !== 'HS256') {
        return null;
    }

    $firmaEsperada = hash_hmac('sha256', $headerB64 . '.' . $payloadB64, obtenerJwtSecret(), true);
    if (!hash_equals($firmaEsperada, $firmaRecibida)) {
        return null;
    }

    $payload = json_decode($payloadJson, true);
    if (!is_array($payload)) {
        return null;
    }

    if (isset($payload['exp']) && (int)$payload['exp'] < time()) {
        return null;
    }

    return $payload;
}

function obtenerTokenBearer(): ?string
{
    $authHeader = $_SERVER['HTTP_AUTHORIZATION']
        ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION']
        ?? '';

    if ($authHeader === '' && function_exists('getallheaders')) {
        $headers = getallheaders();
        if (is_array($headers)) {
            foreach ($headers as $k => $v) {
                if (strcasecmp((string)$k, 'Authorization') === 0) {
                    $authHeader = (string)$v;
                    break;
                }
            }
        }
    }

    if (preg_match('/^\s*Bearer\s+(.+)$/i', $authHeader, $matches)) {
        return trim($matches[1]);
    }

    return null;
}

function normalizarPerfilRespuesta(array $row): array
{
    return [
        'id'       => (string)$row['id'],
        'email'    => (string)$row['email'],
        'nombre'   => (string)$row['nombre'],
        'usuario'  => (string)($row['usuario'] ?? ''),
        'telefono' => (string)($row['telefono'] ?? ''),
        'rol'      => $row['rol'] === 'usuario' ? 'comprador' : (string)$row['rol'],
        'activo'   => isset($row['activo']) ? (int)$row['activo'] : 1,
        'created_at' => $row['created_at'] ?? null,
    ];
}

/**
 * Valida token Bearer y consulta al usuario activo y su rol actual en MySQL.
 * @param string[] $rolesPermitidos Lista vacía permite cualquier usuario autenticado activo.
 */
function requerirAuth(array $rolesPermitidos = []): array
{
    $token = obtenerTokenBearer();
    if ($token === null || $token === '') {
        responderError('Sesión no autenticada. Inicia sesión nuevamente.', 401);
    }

    $claims = verificarJWT($token);
    if ($claims === null || empty($claims['sub'])) {
        responderError('Token de sesión inválido o expirado.', 401);
    }

    $pdo = obtenerPDO();
    $stmt = $pdo->prepare(
        'SELECT id, email, nombre, usuario, telefono, rol, activo, created_at
         FROM perfiles
         WHERE id = ? AND activo = 1
         LIMIT 1'
    );
    $stmt->execute([(int)$claims['sub']]);
    $usuario = $stmt->fetch();

    if (!$usuario) {
        responderError('Usuario no encontrado o desactivado.', 401);
    }

    $rolReal = (string)$usuario['rol'];
    if (!empty($rolesPermitidos)) {
        $rolEfectivo = $rolReal === 'usuario' ? 'comprador' : $rolReal;
        $permitido = in_array($rolReal, $rolesPermitidos, true)
            || in_array($rolEfectivo, $rolesPermitidos, true);
        if (!$permitido) {
            responderError('Permiso denegado para este rol.', 403);
        }
    }

    return normalizarPerfilRespuesta($usuario);
}

function esStaffRoal(array $perfil): bool
{
    return in_array($perfil['rol'], ['admin', 'almacenista'], true);
}

function fijarUsuarioTrigger(PDO $pdo, string $email): void
{
    $stmt = $pdo->prepare('SET @roal_usuario_email = ?');
    $stmt->execute([$email]);
}
