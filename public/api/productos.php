<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$pdo = obtenerPDO();

function formatearProducto(array $row): array
{
    return [
        'id'            => (int)$row['id'],
        'codigo_barras' => (string)$row['codigo_barras'],
        'categoria'     => (string)$row['categoria'],
        'nombre'        => (string)$row['nombre'],
        'descripcion'   => (string)($row['descripcion'] ?? ''),
        'unidad_medida' => (string)$row['unidad_medida'],
        'proveedor'     => (string)($row['proveedor'] ?? ''),
        'costo'         => (float)$row['costo'],
        'precio_est33'  => (float)$row['precio_est33'],
        'precio_otros'  => (float)$row['precio_otros'],
        'precio_venta'  => (float)$row['precio_venta'],
        'stock_actual'  => (float)$row['stock_actual'],
        'stock_minimo'  => (float)$row['stock_minimo'],
        'activo'        => (int)$row['activo'],
        'updated_at'    => $row['updated_at'] ?? null,
    ];
}

if ($method === 'GET') {
    requerirAuth();

    $stmt = $pdo->query(
        'SELECT id, codigo_barras, categoria, nombre, descripcion, unidad_medida, proveedor,
                costo, precio_est33, precio_otros, precio_venta, stock_actual, stock_minimo,
                activo, updated_at
         FROM productos
         WHERE activo = 1
         ORDER BY categoria ASC, nombre ASC'
    );
    $filas = $stmt->fetchAll();

    responderJson([
        'ok'        => true,
        'productos' => array_map('formatearProducto', $filas),
    ]);
}

if ($method === 'POST') {
    $usuario = requerirAuth(['admin', 'almacenista']);
    $body = leerJsonBody();

    $codigoBarras = trim((string)($body['codigo_barras'] ?? ''));
    $nombre = trim((string)($body['nombre'] ?? ''));
    $categoria = trim((string)($body['categoria'] ?? '01 INSUMOS')) ?: '01 INSUMOS';
    $unidad = trim((string)($body['unidad_medida'] ?? 'Pza')) ?: 'Pza';
    $proveedor = trim((string)($body['proveedor'] ?? ''));
    $stockMinimo = max(0, (float)($body['stock_minimo'] ?? 0));
    $descripcion = trim((string)($body['descripcion'] ?? ''));

    if ($codigoBarras === '' || $nombre === '') {
        responderError('El código de referencia y el nombre del producto son obligatorios.', 400);
    }

    $dup = $pdo->prepare('SELECT id FROM productos WHERE codigo_barras = ? LIMIT 1');
    $dup->execute([$codigoBarras]);
    if ($dup->fetch()) {
        responderError('Ya existe un producto con el código de referencia "' . $codigoBarras . '".', 409);
    }

    // Regla estricta: solo admin fija precios/costos; almacenista los crea en 0.
    // stock_actual siempre inicia en 0 (solo se incrementa con Recepciones o Ajustes de Inventario).
    $esAdmin = $usuario['rol'] === 'admin';
    $costo = $esAdmin ? max(0, (float)($body['costo'] ?? 0)) : 0.0;
    $precioEst33 = $esAdmin ? max(0, (float)($body['precio_est33'] ?? 0)) : 0.0;
    $precioOtros = $esAdmin ? max(0, (float)($body['precio_otros'] ?? 0)) : 0.0;
    $precioVenta = $esAdmin ? max(0, (float)($body['precio_venta'] ?? $precioEst33)) : 0.0;

    fijarUsuarioTrigger($pdo, $usuario['email']);

    $ins = $pdo->prepare(
        'INSERT INTO productos (
            codigo_barras, categoria, nombre, unidad_medida, proveedor,
            costo, precio_est33, precio_otros, precio_venta,
            stock_actual, stock_minimo, descripcion, activo
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0.00, ?, ?, 1)'
    );
    $ins->execute([
        $codigoBarras,
        $categoria,
        $nombre,
        $unidad,
        $proveedor,
        $costo,
        $precioEst33,
        $precioOtros,
        $precioVenta,
        $stockMinimo,
        $descripcion,
    ]);

    $nuevoId = (int)$pdo->lastInsertId();
    $sel = $pdo->prepare('SELECT * FROM productos WHERE id = ? LIMIT 1');
    $sel->execute([$nuevoId]);
    $creado = $sel->fetch();

    responderJson([
        'ok'       => true,
        'producto' => $creado ? formatearProducto($creado) : null,
    ], 201);
}

if ($method === 'PUT') {
    $usuario = requerirAuth(['admin', 'almacenista']);
    $body = leerJsonBody();
    $id = (int)($body['id'] ?? ($_GET['id'] ?? 0));

    if ($id <= 0) {
        responderError('Falta el ID del producto a actualizar.', 400);
    }

    $selActual = $pdo->prepare('SELECT * FROM productos WHERE id = ? LIMIT 1');
    $selActual->execute([$id]);
    $actual = $selActual->fetch();
    if (!$actual) {
        responderError('Producto no encontrado.', 404);
    }

    $codigoBarras = trim((string)($body['codigo_barras'] ?? $actual['codigo_barras']));
    $nombre = trim((string)($body['nombre'] ?? $actual['nombre']));
    $categoria = trim((string)($body['categoria'] ?? $actual['categoria'])) ?: '01 INSUMOS';
    $unidad = trim((string)($body['unidad_medida'] ?? $actual['unidad_medida'])) ?: 'Pza';
    $proveedor = array_key_exists('proveedor', $body)
        ? trim((string)$body['proveedor'])
        : (string)$actual['proveedor'];
    $stockMinimo = array_key_exists('stock_minimo', $body)
        ? max(0, (float)$body['stock_minimo'])
        : (float)$actual['stock_minimo'];
    $descripcion = array_key_exists('descripcion', $body)
        ? trim((string)$body['descripcion'])
        : (string)($actual['descripcion'] ?? '');

    if ($codigoBarras === '' || $nombre === '') {
        responderError('El código de referencia y el nombre del producto son obligatorios.', 400);
    }

    $dup = $pdo->prepare('SELECT id FROM productos WHERE codigo_barras = ? AND id <> ? LIMIT 1');
    $dup->execute([$codigoBarras, $id]);
    if ($dup->fetch()) {
        responderError('Otro producto ya utiliza el código "' . $codigoBarras . '".', 409);
    }

    $esAdmin = $usuario['rol'] === 'admin';
    fijarUsuarioTrigger($pdo, $usuario['email']);

    // Regla estricta:
    // - Si NO es admin (almacenista): ignora por completo costo, precio_est33, precio_otros, precio_venta y stock_actual.
    // - Incluso si es admin: stock_actual nunca se altera directamente desde productos.php.
    if ($esAdmin) {
        $costo = array_key_exists('costo', $body) ? max(0, (float)$body['costo']) : (float)$actual['costo'];
        $precioEst33 = array_key_exists('precio_est33', $body)
            ? max(0, (float)$body['precio_est33'])
            : (float)$actual['precio_est33'];
        $precioOtros = array_key_exists('precio_otros', $body)
            ? max(0, (float)$body['precio_otros'])
            : (float)$actual['precio_otros'];
        $precioVenta = array_key_exists('precio_venta', $body)
            ? max(0, (float)$body['precio_venta'])
            : $precioEst33;

        $upd = $pdo->prepare(
            'UPDATE productos
             SET codigo_barras = ?, categoria = ?, nombre = ?, unidad_medida = ?, proveedor = ?,
                 costo = ?, precio_est33 = ?, precio_otros = ?, precio_venta = ?,
                 stock_minimo = ?, descripcion = ?
             WHERE id = ?'
        );
        $upd->execute([
            $codigoBarras,
            $categoria,
            $nombre,
            $unidad,
            $proveedor,
            $costo,
            $precioEst33,
            $precioOtros,
            $precioVenta,
            $stockMinimo,
            $descripcion,
            $id,
        ]);
    } else {
        $upd = $pdo->prepare(
            'UPDATE productos
             SET codigo_barras = ?, categoria = ?, nombre = ?, unidad_medida = ?, proveedor = ?,
                 stock_minimo = ?, descripcion = ?
             WHERE id = ?'
        );
        $upd->execute([
            $codigoBarras,
            $categoria,
            $nombre,
            $unidad,
            $proveedor,
            $stockMinimo,
            $descripcion,
            $id,
        ]);
    }

    $selActual->execute([$id]);
    $actualizado = $selActual->fetch();

    responderJson([
        'ok'       => true,
        'producto' => $actualizado ? formatearProducto($actualizado) : null,
    ]);
}

if ($method === 'DELETE') {
    requerirAuth(['admin']);
    $body = leerJsonBody();
    $id = (int)($_GET['id'] ?? ($body['id'] ?? 0));

    if ($id <= 0) {
        responderError('Falta el ID del producto a eliminar.', 400);
    }

    try {
        $del = $pdo->prepare('DELETE FROM productos WHERE id = ?');
        $del->execute([$id]);
        responderJson(['ok' => true]);
    } catch (PDOException $e) {
        if ((string)$e->getCode() === '23000') {
            responderError(
                'No se puede eliminar este producto porque ya tiene movimientos o ajustes registrados.',
                409
            );
        }
        responderError('Error al eliminar el producto.', 500);
    }
}

responderError('Método no permitido en productos.php.', 405);
