<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
if ($method !== 'GET') {
    responderError('Método no permitido en reportes.php.', 405);
}

$pdo = obtenerPDO();
$tipoReporte = $_GET['tipo'] ?? 'movimientos';

if ($tipoReporte === 'precios') {
    requerirAuth(['admin']);
    $productoId = isset($_GET['producto_id']) ? (int)$_GET['producto_id'] : 0;

    $sql = 'SELECT h.*, p.nombre AS prod_nombre, p.codigo_barras AS prod_codigo,
                   p.unidad_medida AS prod_unidad, p.categoria AS prod_categoria
            FROM productos_historial_precios h
            LEFT JOIN productos p ON p.id = h.producto_id';
    $params = [];
    if ($productoId > 0) {
        $sql .= ' WHERE h.producto_id = ?';
        $params[] = $productoId;
    }
    $sql .= ' ORDER BY h.created_at DESC, h.id DESC LIMIT 300';

    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);

    $historial = array_map(static function (array $r): array {
        return [
            'id'                   => (int)$r['id'],
            'producto_id'          => (int)$r['producto_id'],
            'costo_anterior'       => $r['costo_anterior'] !== null ? (float)$r['costo_anterior'] : null,
            'costo_nuevo'          => (float)$r['costo_nuevo'],
            'precio_est33_anterior'=> $r['precio_est33_anterior'] !== null ? (float)$r['precio_est33_anterior'] : null,
            'precio_est33_nuevo'   => (float)$r['precio_est33_nuevo'],
            'precio_otros_anterior'=> $r['precio_otros_anterior'] !== null ? (float)$r['precio_otros_anterior'] : null,
            'precio_otros_nuevo'   => (float)$r['precio_otros_nuevo'],
            'motivo'               => (string)($r['motivo'] ?? 'Actualización de catálogo'),
            'usuario_email'        => (string)($r['usuario_email'] ?? 'Sistema'),
            'created_at'           => (string)$r['created_at'],
            'productos'            => [
                'nombre'        => (string)($r['prod_nombre'] ?? 'Producto'),
                'codigo_barras' => (string)($r['prod_codigo'] ?? 'S/C'),
                'unidad_medida' => (string)($r['prod_unidad'] ?? 'Pza'),
                'categoria'     => (string)($r['prod_categoria'] ?? '01 INSUMOS'),
            ],
        ];
    }, $stmt->fetchAll());

    responderJson([
        'ok'        => true,
        'historial' => $historial,
    ]);
}

// Movimientos planos para análisis y gráficas
requerirAuth(['admin', 'almacenista']);

$sql = 'SELECT tl.id, tl.transferencia_id, tl.producto_id, tl.cantidad_demanda,
               tl.cantidad_hecha, tl.costo_unitario, tl.precio_unitario,
               p.nombre AS prod_nombre, p.codigo_barras AS prod_codigo,
               p.categoria AS prod_categoria, p.unidad_medida AS prod_unidad,
               p.costo AS prod_costo, p.precio_est33 AS prod_precio_est33,
               p.precio_otros AS prod_precio_otros,
               t.folio AS tr_folio, t.tipo AS tr_tipo, t.tipo_cliente AS tr_tipo_cliente,
               t.cliente_destino AS tr_contacto, t.estado AS tr_estado,
               t.fecha_programada AS tr_fecha_programada, t.created_at AS tr_created_at
        FROM transferencia_lineas tl
        INNER JOIN transferencias t ON t.id = tl.transferencia_id
        LEFT JOIN productos p ON p.id = tl.producto_id
        ORDER BY tl.id DESC';

$stmt = $pdo->query($sql);

$movimientos = array_map(static function (array $r): array {
    $estadoRaw = $r['tr_estado'] === 'Listo' ? 'Disponible' : (string)$r['tr_estado'];
    return [
        'id'               => (int)$r['id'],
        'transferencia_id' => (int)$r['transferencia_id'],
        'producto_id'      => (int)$r['producto_id'],
        'demanda'          => (float)$r['cantidad_demanda'],
        'cantidad_real'    => (float)$r['cantidad_hecha'],
        'costo_unitario'   => (float)$r['costo_unitario'],
        'precio_unitario'  => (float)$r['precio_unitario'],
        'productos'        => [
            'nombre'        => (string)($r['prod_nombre'] ?? 'Producto'),
            'codigo_barras' => (string)($r['prod_codigo'] ?? 'S/C'),
            'categoria'     => (string)($r['prod_categoria'] ?? '01 INSUMOS'),
            'unidad_medida' => (string)($r['prod_unidad'] ?? 'Pza'),
            'costo'         => (float)($r['prod_costo'] ?? 0),
            'precio_est33'  => (float)($r['prod_precio_est33'] ?? 0),
            'precio_otros'  => (float)($r['prod_precio_otros'] ?? 0),
        ],
        'transferencias'   => [
            'id'               => (int)$r['transferencia_id'],
            'folio'            => (string)$r['tr_folio'],
            'tipo'             => (string)$r['tr_tipo'],
            'tipo_cliente'     => (string)$r['tr_tipo_cliente'],
            'contacto'         => (string)($r['tr_contacto'] ?? ''),
            'estado'           => $estadoRaw,
            'fecha_programada' => $r['tr_fecha_programada'] ?: $r['tr_created_at'],
            'created_at'       => (string)$r['tr_created_at'],
        ],
    ];
}, $stmt->fetchAll());

responderJson([
    'ok'          => true,
    'movimientos' => $movimientos,
]);
