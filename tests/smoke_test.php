<?php
/**
 * Suite de pruebas automáticas de integración para ROAL Inventario (PHP + MySQL)
 * Ejecutar desde terminal de Laragon: php tests/smoke_test.php
 */

$BASE_URL = 'http://roal.test/api';
$ADMIN_EMAIL = 'admin@roal.mx';
$ADMIN_PASS  = 'RoalAdmin2026!';

$pasadas = 0;
$fallidas = 0;

function req(string $method, string $url, ?array $body = null, ?string $token = null): array {
    $ch = curl_init($url);
    $headers = ['Content-Type: application/json', 'Accept: application/json'];
    if ($token) {
        $headers[] = "Authorization: Bearer {$token}";
    }
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CUSTOMREQUEST  => $method,
        CURLOPT_HTTPHEADER     => $headers,
        CURLOPT_TIMEOUT        => 10,
    ]);
    if ($body !== null) {
        curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($body));
    }
    $raw = curl_exec($ch);
    $code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $err = curl_error($ch);
    curl_close($ch);

    return [
        'status' => $code,
        'error'  => $err,
        'raw'    => $raw,
        'json'   => json_decode((string)$raw, true),
    ];
}

function check(bool $condicion, string $nombre, string $detalle = ''): void {
    global $pasadas, $fallidas;
    if ($condicion) {
        $pasadas++;
        echo "\033[32m[PASS]\033[0m {$nombre}\n";
    } else {
        $fallidas++;
        echo "\033[31m[FAIL]\033[0m {$nombre}" . ($detalle ? " -> {$detalle}" : '') . "\n";
    }
}

echo "=== INICIANDO PRUEBAS DE OPERACIÓN ROAL ===\n\n";

// 1. Login Admin y verificación de token JWT
$resLogin = req('POST', "{$BASE_URL}/auth.php?action=login", [
    'email' => $ADMIN_EMAIL,
    'password' => $ADMIN_PASS,
]);
$tokenAdmin = $resLogin['json']['token'] ?? null;
check($resLogin['status'] === 200 && !empty($tokenAdmin), '1. Login Admin y generación de JWT', $resLogin['raw']);
if (!$tokenAdmin) exit(1);

// 2. Acceso denegado sin token
$resSinAuth = req('GET', "{$BASE_URL}/productos.php");
check(in_array($resSinAuth['status'], [401, 403], true), '2. Bloqueo de endpoints sin Authorization header', "HTTP {$resSinAuth['status']}");

// 3. Crear producto de prueba
$sku = 'TEST-' . time();
$resProd = req('POST', "{$BASE_URL}/productos.php", [
    'codigo_barras' => $sku,
    'categoria'     => '01 INSUMOS',
    'nombre'        => 'Producto Prueba Automática',
    'unidad_medida' => 'Pza',
    'costo'         => 50.00,
    'precio_est33'  => 75.00,
    'precio_otros'  => 90.00,
    'stock_minimo'  => 5,
], $tokenAdmin);
$prodId = $resProd['json']['id'] ?? ($resProd['json']['producto']['id'] ?? null);
check(in_array($resProd['status'], [200, 201], true) && !empty($prodId), '3. Alta de producto en catálogo', $resProd['raw']);

// 4. Verificar Trigger de historial de precios al insertar
$resHist = req('GET', "{$BASE_URL}/reportes.php?tipo=historial_precios&producto_id={$prodId}", null, $tokenAdmin);
$listaHist = $resHist['json']['historial'] ?? ($resHist['json'] ?? []);
check($resHist['status'] === 200 && is_array($listaHist) && count($listaHist) >= 1, '4. Trigger MySQL registró precio inicial', $resHist['raw']);

// 5. Crear y validar ENTRADA (+20 unidades) -> debe sumar stock_actual
$resEntrada = req('POST', "{$BASE_URL}/operaciones.php", [
    'tipo'            => 'ENTRADA',
    'cliente_destino' => 'Proveedor Prueba',
    'lineas'          => [
        ['producto_id' => $prodId, 'cantidad_demanda' => 20, 'cantidad_hecha' => 20, 'costo_unitario' => 50]
    ]
], $tokenAdmin);
$entradaId = $resEntrada['json']['id'] ?? ($resEntrada['json']['transferencia']['id'] ?? null);
$resValEntrada = req('PUT', "{$BASE_URL}/operaciones.php", [
    'id'     => $entradaId,
    'estado' => 'Hecho',
    'lineas' => [
        ['producto_id' => $prodId, 'cantidad_hecha' => 20]
    ]
], $tokenAdmin);
check($resValEntrada['status'] === 200, '5. Validación de ENTRADA (+20 unidades)', $resValEntrada['raw']);

// 6. Crear y validar SALIDA (-6 unidades) -> stock esperado: 14
$resSalida = req('POST', "{$BASE_URL}/operaciones.php", [
    'tipo'            => 'SALIDA',
    'tipo_cliente'    => 'ESTACION_33',
    'cliente_destino' => 'Sucursal Prueba',
    'lineas'          => [
        ['producto_id' => $prodId, 'cantidad_demanda' => 6, 'cantidad_hecha' => 6, 'precio_unitario' => 75]
    ]
], $tokenAdmin);
$salidaId = $resSalida['json']['id'] ?? ($resSalida['json']['transferencia']['id'] ?? null);
$resValSalida = req('PUT', "{$BASE_URL}/operaciones.php", [
    'id'     => $salidaId,
    'estado' => 'Hecho',
    'lineas' => [
        ['producto_id' => $prodId, 'cantidad_hecha' => 6]
    ]
], $tokenAdmin);
check($resValSalida['status'] === 200, '6. Validación de SALIDA (-6 unidades)', $resValSalida['raw']);

// 7. Consultar producto y confirmar stock_actual === 14
$resProds = req('GET', "{$BASE_URL}/productos.php", null, $tokenAdmin);
$items = $resProds['json']['productos'] ?? ($resProds['json'] ?? []);
$prodActual = null;
foreach ($items as $it) {
    if ((int)($it['id'] ?? 0) === (int)$prodId) {
        $prodActual = $it;
        break;
    }
}
$stockFinal = (float)($prodActual['stock_actual'] ?? -1);
check($stockFinal === 14.0, "7. Consistencia matemática de stock (Esperado: 14, Actual: {$stockFinal})");

// 8. Limpieza de datos de prueba en BD (opcional: elimina movimientos y producto test)
if ($prodId) {
    req('DELETE', "{$BASE_URL}/productos.php?id={$prodId}", null, $tokenAdmin);
}

echo "\n=== RESUMEN: {$pasadas} pasaron | {$fallidas} fallaron ===\n";
exit($fallidas > 0 ? 1 : 0);