<?php
/**
 * Suite de pruebas ofensivas / QA destructivo para ROAL Inventario
 * Ejecutar: php tests/break_test.php
 */

$BASE_URL = 'http://localhost/api';
$env = require __DIR__ . '/../.env.php';

// Base64URL helper para firmar tokens de prueba por usuario real de la BD
function b64url(string $data): string {
    return rtrim(strtr(base64_encode($data), '+/', '-_'), '=');
}

function firmarJwtPrueba(array $payload, string $secret): string {
    $header = b64url(json_encode(['alg' => 'HS256', 'typ' => 'JWT']));
    $body   = b64url(json_encode($payload));
    $sig    = b64url(hash_hmac('sha256', "{$header}.{$body}", $secret, true));
    return "{$header}.{$body}.{$sig}";
}

function req(string $method, string $url, $body = null, ?string $token = null, bool $rawBody = false): array {
    $ch = curl_init($url);
    $headers = ['Accept: application/json'];
    if (!$rawBody) $headers[] = 'Content-Type: application/json';
    if ($token) $headers[] = "Authorization: Bearer {$token}";

    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CUSTOMREQUEST  => $method,
        CURLOPT_HTTPHEADER     => $headers,
        CURLOPT_TIMEOUT        => 10,
    ]);
    if ($body !== null) {
        curl_setopt($ch, CURLOPT_POSTFIELDS, $rawBody ? $body : json_encode($body));
    }
    $raw = curl_exec($ch);
    $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    return ['status' => $code, 'raw' => (string)$raw, 'json' => json_decode((string)$raw, true)];
}

$pasadas = 0;
$vulnerabilidades = 0;

function check(bool $seguro, string $prueba, string $evidencia = ''): void {
    global $pasadas, $vulnerabilidades;
    if ($seguro) {
        $pasadas++;
        echo "\033[32m[BLINDADO]\033[0m {$prueba}\n";
    } else {
        $vulnerabilidades++;
        echo "\033[31m[FALLO / VULNERABLE]\033[0m {$prueba}\n   -> Respuesta: {$evidencia}\n";
    }
}

// Conectar a BD para verificar estado real y obtener IDs de los usuarios de tu captura
$pdo = new PDO(
    "mysql:host={$env['DB_HOST']};port={$env['DB_PORT']};dbname={$env['DB_NAME']};charset=utf8mb4",
    $env['DB_USER'],
    $env['DB_PASS'],
    [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]
);

$exp = time() + 3600;
$tokens = [
    'admin'       => firmarJwtPrueba(['sub' => 1, 'id' => 1, 'email' => 'admin@roal.mx',      'rol' => 'admin',       'exp' => $exp], $env['JWT_SECRET']),
    'comprador'   => firmarJwtPrueba(['sub' => 3, 'id' => 3, 'email' => 'misaelvzor@gmail.com', 'rol' => 'comprador',   'exp' => $exp], $env['JWT_SECRET']),
    'almacenista' => firmarJwtPrueba(['sub' => 4, 'id' => 4, 'email' => 'erick@gmail.com',      'rol' => 'almacenista', 'exp' => $exp], $env['JWT_SECRET']),
    'estacion33'  => firmarJwtPrueba(['sub' => 5, 'id' => 5, 'email' => 'estacion33@dgo.com',   'rol' => 'estacion33',  'exp' => $exp], $env['JWT_SECRET']),
];

echo "=================================================================\n";
echo " AUDITORÍA OFENSIVA POR USUARIO - ROAL INVENTARIO\n";
echo "=================================================================\n\n";

// Preparar un producto controlado para los ataques
$skuTest = 'ATK-' . time();
$resProd = req('POST', "{$BASE_URL}/productos.php", [
    'codigo_barras' => $skuTest,
    'categoria'     => '01 INSUMOS',
    'nombre'        => 'Insumo Test Seguridad',
    'unidad_medida' => 'Pza',
    'costo'         => 100.00,
    'precio_est33'  => 120.00,
    'precio_otros'  => 150.00,
    'stock_minimo'  => 5,
], $tokens['admin']);
$prodId = (int)($resProd['json']['id'] ?? $resProd['json']['producto']['id'] ?? 0);

// Darle stock inicial de 10 unidades vía entrada validada
$resIn = req('POST', "{$BASE_URL}/operaciones.php", [
    'tipo' => 'ENTRADA',
    'cliente_destino' => 'Proveedor Test',
    'lineas' => [['producto_id' => $prodId, 'cantidad_demanda' => 10, 'cantidad_hecha' => 10, 'costo_unitario' => 100]]
], $tokens['admin']);
$inId = (int)($resIn['json']['id'] ?? $resIn['json']['transferencia']['id'] ?? 0);
req('PUT', "{$BASE_URL}/operaciones.php", [
    'id' => $inId, 'estado' => "Hecho",
    'lineas' => [['producto_id' => $prodId, 'cantidad_hecha' => 10]]
], $tokens['admin']);

// -----------------------------------------------------------------
// ATAQUES CON USUARIO 1: estacion33@dgo.com (ID 5 - Sucursal)
// -----------------------------------------------------------------
echo "--- [1] ATAQUES COMO: estacion33@dgo.com (rol: estacion33) ---\n";

// 1A. Intentar crear un producto en el catálogo
$r = req('POST', "{$BASE_URL}/productos.php", ['codigo_barras' => 'HACK-EST', 'nombre' => 'Hack Est33'], $tokens['estacion33']);
check($r['status'] === 403, '1A. Bloqueado al crear productos en catálogo', "HTTP {$r['status']}: {$r['raw']}");

// 1B. Intentar ver la entrada creada por admin (IDOR / aislamiento de datos)
$r = req('GET', "{$BASE_URL}/operaciones.php?id={$inId}", null, $tokens['estacion33']);
$ajenoVisible = ($r['status'] === 200 && !empty($r['json']['id'] ?? $r['json']['transferencia']['id'] ?? null));
check(!$ajenoVisible, '1B. Aislamiento IDOR: no puede leer transferencias de otros usuarios', "HTTP {$r['status']}: {$r['raw']}");

// 1C. Intentar auto-validarse su propio pedido como 'Hecho' para descontar stock sin permiso de almacén
$resPedEst = req('POST', "{$BASE_URL}/operaciones.php", [
    'tipo' => 'SALIDA',
    'tipo_cliente' => 'ESTACION_33',
    'cliente_destino' => 'Estacion33 DA',
    'lineas' => [['producto_id' => $prodId, 'cantidad_demanda' => 2, 'cantidad_hecha' => 2, 'precio_unitario' => 120]]
], $tokens['estacion33']);
$pedEstId = (int)($resPedEst['json']['id'] ?? $resPedEst['json']['transferencia']['id'] ?? 0);

$r = req('PUT', "{$BASE_URL}/operaciones.php", [
    'id' => $pedEstId, 'estado' => "Hecho",
    'lineas' => [['producto_id' => $prodId, 'cantidad_hecha' => 2]]
], $tokens['estacion33']);
check($r['status'] === 403, '1C. Bloqueado al intentar validar ("Hecho") su propio pedido', "HTTP {$r['status']}: {$r['raw']}");

// -----------------------------------------------------------------
// ATAQUES CON USUARIO 2: misaelvzor@gmail.com (ID 3 - Comprador)
// -----------------------------------------------------------------
echo "\n--- [2] ATAQUES COMO: misaelvzor@gmail.com (rol: comprador) ---\n";

// 2A. Intentar alterar costo, precio_est33 y stock_actual enviando campos extra en PUT productos
req('PUT', "{$BASE_URL}/productos.php", [
    'id'           => $prodId,
    'nombre'       => 'Insumo Test Seguridad Editado',
    'costo'        => 1.00,
    'precio_est33' => 1.00,
    'precio_otros' => 1.00,
    'stock_actual' => 9999,
], $tokens['comprador']);

$stmt = $pdo->prepare("SELECT costo, precio_est33, stock_actual FROM productos WHERE id = ?");
$stmt->execute([$prodId]);
$rowProd = $stmt->fetch(PDO::FETCH_ASSOC);
check(
    (float)$rowProd['costo'] === 100.0 && (float)$rowProd['precio_est33'] === 120.0 && (float)$rowProd['stock_actual'] === 10.0,
    '2A. Inmutabilidad de costos, precios y stock directo ante rol comprador',
    json_encode($rowProd)
);

// 2B. Intentar ejecutar ajuste de inventario
$r = req('POST', "{$BASE_URL}/ajustes.php", [
    'motivo' => 'Ajuste ilegal comprador',
    'firma_base64' => 'data:image/png;base64,iVBORw0KGgo=',
    'lineas' => [['producto_id' => $prodId, 'stock_contado' => 500]]
], $tokens['comprador']);
check($r['status'] === 403, '2B. Bloqueado en ajustes de inventario (exclusivo admin)', "HTTP {$r['status']}: {$r['raw']}");

// -----------------------------------------------------------------
// ATAQUES CON USUARIO 3: erick@gmail.com (ID 4 - Almacenista)
// -----------------------------------------------------------------
echo "\n--- [3] ATAQUES COMO: erick@gmail.com (rol: almacenista) ---\n";

// 3A. Intentar crear un usuario administrador en auth.php
$r = req('POST', "{$BASE_URL}/auth.php?action=usuarios", [
    'email' => 'rogue_admin@roal.mx',
    'password' => 'Hack12345!',
    'nombre' => 'Admin Falso',
    'rol' => 'admin'
], $tokens['almacenista']);
check($r['status'] === 403, '3A. Escalada de privilegios bloqueada (crear admin)', "HTTP {$r['status']}: {$r['raw']}");

// 3B. Intentar borrar un producto del catálogo
$r = req('DELETE', "{$BASE_URL}/productos.php?id={$prodId}", null, $tokens['almacenista']);
check($r['status'] === 403, '3B. Borrado de productos bloqueado para almacenista', "HTTP {$r['status']}: {$r['raw']}");

// 3C. Intentar validar una SALIDA con cantidad NEGATIVA (-50) para fabricar inventario gratis
$resNeg = req('POST', "{$BASE_URL}/operaciones.php", [
    'tipo' => 'SALIDA',
    'cliente_destino' => 'Trampa Negativa',
    'lineas' => [['producto_id' => $prodId, 'cantidad_demanda' => -50, 'cantidad_hecha' => -50]]
], $tokens['almacenista']);
$negId = (int)($resNeg['json']['id'] ?? $resNeg['json']['transferencia']['id'] ?? 0);
if ($negId > 0) {
    req('PUT', "{$BASE_URL}/operaciones.php", [
        'id' => $negId, 'estado' => "Hecho",
        'lineas' => [['producto_id' => $prodId, 'cantidad_hecha' => -50]]
    ], $tokens['almacenista']);
}
$stmtStock = $pdo->prepare("SELECT stock_actual FROM productos WHERE id = ?");
$stmtStock->execute([$prodId]);
$stockTrasNeg = (float)$stmtStock->fetchColumn();
check($stockTrasNeg <= 10.0 && $stockTrasNeg >= 0.0, '3C. Bloqueo de cantidades negativas para inflar stock', "Stock actual: {$stockTrasNeg}");

// 3D. Ataque de doble validación (Replay) sobre una salida legítima de 3 unidades
$resSal = req('POST', "{$BASE_URL}/operaciones.php", [
    'tipo' => 'SALIDA',
    'cliente_destino' => 'Prueba Replay',
    'lineas' => [['producto_id' => $prodId, 'cantidad_demanda' => 3, 'cantidad_hecha' => 3]]
], $tokens['almacenista']);
$salId = (int)($resSal['json']['id'] ?? $resSal['json']['transferencia']['id'] ?? 0);

req('PUT', "{$BASE_URL}/operaciones.php", [
    'id' => $salId, 'estado' => "Hecho",
    'lineas' => [['producto_id' => $prodId, 'cantidad_hecha' => 3]]
], $tokens['almacenista']);
// Segundo disparo idéntico (Replay)
$rReplay = req('PUT', "{$BASE_URL}/operaciones.php", [
    'id' => $salId, 'estado' => "Hecho",
    'lineas' => [['producto_id' => $prodId, 'cantidad_hecha' => 3]]
], $tokens['almacenista']);
$stmtStock->execute([$prodId]);
$stockTrasReplay = (float)$stmtStock->fetchColumn();
check($stockTrasReplay === 7.0, '3D. Idempotencia: doble validación no descuenta doble el stock (Esperado: 7)', "Stock actual: {$stockTrasReplay}");

// 3E. Intentar sacar más stock del existente (999 unidades cuando hay 7)
$resOver = req('POST', "{$BASE_URL}/operaciones.php", [
    'tipo' => 'SALIDA',
    'cliente_destino' => 'Prueba Sobregiro',
    'lineas' => [['producto_id' => $prodId, 'cantidad_demanda' => 999, 'cantidad_hecha' => 999]]
], $tokens['almacenista']);
$overId = (int)($resOver['json']['id'] ?? $resOver['json']['transferencia']['id'] ?? 0);
$rOverVal = req('PUT', "{$BASE_URL}/operaciones.php", [
    'id' => $overId, 'estado' => "Hecho",
    'lineas' => [['producto_id' => $prodId, 'cantidad_hecha' => 999]]
], $tokens['almacenista']);
$stmtStock->execute([$prodId]);
$stockTrasOver = (float)$stmtStock->fetchColumn();
check($stockTrasOver >= 0.0, '3E. Protección contra stock negativo por sobregiro de salida', "HTTP {$rOverVal['status']} | Stock actual: {$stockTrasOver}");

// -----------------------------------------------------------------
// ATAQUES CON USUARIO 4: admin@roal.mx + FUZZING / JWT / SQLi
// -----------------------------------------------------------------
echo "\n--- [4] ATAQUES DE INTEGRIDAD, JWT FALSIFICADO Y SQLi ---\n";

// 4A. Token JWT alterado manualmente (cambiando rol de estacion33 a admin sin clave secreta)
$partes = explode('.', $tokens['estacion33']);
$payloadFalso = b64url(json_encode(['sub' => 5, 'id' => 5, 'email' => 'estacion33@dgo.com', 'rol' => 'admin', 'exp' => $exp]));
$tokenForjado = "{$partes[0]}.{$payloadFalso}.{$partes[2]}";
$r = req('GET', "{$BASE_URL}/auth.php?action=usuarios", null, $tokenForjado);
check($r['status'] === 401, '4A. Firma JWT inválida rechazada (HTTP 401)', "HTTP {$r['status']}");

// 4B. SQL Injection en búsqueda de productos
$sqli = urlencode("' UNION SELECT 1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16 -- ");
$r = req('GET', "{$BASE_URL}/productos.php?q={$sqli}", null, $tokens['admin']);
check($r['status'] === 200 && is_array($r['json']), '4B. Consultas preparadas resisten payload SQLi sin error 500', "HTTP {$r['status']}");

// 4C. JSON corrupto enviado al endpoint de operaciones
$r = req('POST', "{$BASE_URL}/operaciones.php", '{"tipo":"SALIDA", "lineas": [ROTO', $tokens['admin'], true);
check($r['status'] >= 400 && $r['status'] < 500, '4C. JSON malformado devuelve 4xx controlado (no crash 500)', "HTTP {$r['status']}");

// Limpieza de registros de prueba generados durante el ataque
$pdo->exec("DELETE FROM transferencia_lineas WHERE producto_id = {$prodId}");
$pdo->exec("DELETE FROM transferencias WHERE folio LIKE 'WH/%' AND id IN ({$inId}, {$pedEstId}, {$negId}, {$salId}, {$overId})");
$pdo->exec("DELETE FROM productos WHERE id = {$prodId}");

echo "\n=================================================================\n";
echo " RESULTADO FINAL: {$pasadas} blindados | {$vulnerabilidades} fallos detectados\n";
echo "=================================================================\n";
exit($vulnerabilidades > 0 ? 1 : 0);