<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$pdo = obtenerPDO();

// Módulo exclusivo para administradores
$admin = requerirAuth(['admin']);

if ($method === 'GET') {
    $ajusteId = isset($_GET['id']) ? (int)$_GET['id'] : 0;

    if ($ajusteId > 0) {
        $stmt = $pdo->prepare('SELECT * FROM ajustes_inventario WHERE id = ? LIMIT 1');
        $stmt->execute([$ajusteId]);
        $ajuste = $stmt->fetch();
        if (!$ajuste) {
            responderError('Ajuste de inventario no encontrado.', 404);
        }

        $stmtLin = $pdo->prepare(
            'SELECT l.*, p.nombre AS prod_nombre, p.codigo_barras AS prod_codigo, p.unidad_medida AS prod_unidad
             FROM ajuste_inventario_lineas l
             LEFT JOIN productos p ON p.id = l.producto_id
             WHERE l.ajuste_id = ?
             ORDER BY l.id ASC'
        );
        $stmtLin->execute([$ajusteId]);
        $lineas = array_map(static function (array $r): array {
            return [
                'id'            => (int)$r['id'],
                'ajuste_id'     => (int)$r['ajuste_id'],
                'producto_id'   => (int)$r['producto_id'],
                'stock_teorico' => (float)$r['stock_teorico'],
                'stock_contado' => (float)$r['stock_contado'],
                'diferencia'    => (float)$r['diferencia'],
                'productos'     => [
                    'nombre'        => (string)($r['prod_nombre'] ?? 'Producto'),
                    'codigo_barras' => (string)($r['prod_codigo'] ?? ''),
                    'unidad_medida' => (string)($r['prod_unidad'] ?? 'Pza'),
                ],
            ];
        }, $stmtLin->fetchAll());

        $ajuste['id'] = (int)$ajuste['id'];
        $ajuste['usuario_id'] = $ajuste['usuario_id'] !== null ? (string)$ajuste['usuario_id'] : null;
        $ajuste['ajuste_inventario_lineas'] = $lineas;

        responderJson(['ok' => true, 'ajuste' => $ajuste]);
    }

    $stmt = $pdo->query(
        'SELECT * FROM ajustes_inventario ORDER BY created_at DESC, id DESC LIMIT 100'
    );
    $ajustes = $stmt->fetchAll();

    if (empty($ajustes)) {
        responderJson(['ok' => true, 'ajustes' => []]);
    }

    $ids = array_map(static fn(array $a): int => (int)$a['id'], $ajustes);
    $placeholders = implode(',', array_fill(0, count($ids), '?'));

    $stmtLineas = $pdo->prepare(
        "SELECT l.*, p.nombre AS prod_nombre, p.codigo_barras AS prod_codigo, p.unidad_medida AS prod_unidad
         FROM ajuste_inventario_lineas l
         LEFT JOIN productos p ON p.id = l.producto_id
         WHERE l.ajuste_id IN ($placeholders)
         ORDER BY l.id ASC"
    );
    $stmtLineas->execute($ids);
    $lineasPorAjuste = [];

    foreach ($stmtLineas->fetchAll() as $r) {
        $aid = (int)$r['ajuste_id'];
        $lineasPorAjuste[$aid][] = [
            'id'            => (int)$r['id'],
            'ajuste_id'     => $aid,
            'producto_id'   => (int)$r['producto_id'],
            'stock_teorico' => (float)$r['stock_teorico'],
            'stock_contado' => (float)$r['stock_contado'],
            'diferencia'    => (float)$r['diferencia'],
            'productos'     => [
                'nombre'        => (string)($r['prod_nombre'] ?? 'Producto'),
                'codigo_barras' => (string)($r['prod_codigo'] ?? ''),
                'unidad_medida' => (string)($r['prod_unidad'] ?? 'Pza'),
            ],
        ];
    }

    $resultado = array_map(static function (array $a) use ($lineasPorAjuste): array {
        $aid = (int)$a['id'];
        return [
            'id'                       => $aid,
            'folio'                    => (string)$a['folio'],
            'motivo'                   => (string)$a['motivo'],
            'notas'                    => (string)($a['notas'] ?? ''),
            'usuario_id'               => $a['usuario_id'] !== null ? (string)$a['usuario_id'] : null,
            'usuario_nombre'           => (string)$a['usuario_nombre'],
            'usuario_email'            => (string)$a['usuario_email'],
            'firma_base64'             => (string)$a['firma_base64'],
            'created_at'               => (string)$a['created_at'],
            'ajuste_inventario_lineas' => $lineasPorAjuste[$aid] ?? [],
        ];
    }, $ajustes);

    responderJson(['ok' => true, 'ajustes' => $resultado]);
}

if ($method === 'POST') {
    $body = leerJsonBody();
    $motivo = trim((string)($body['motivo'] ?? ''));
    $notas = trim((string)($body['notas'] ?? ''));
    $firmaBase64 = trim((string)($body['firmaBase64'] ?? ($body['firma_base64'] ?? '')));
    $lineas = $body['lineas'] ?? [];

    if ($motivo === '') {
        responderError('Debes especificar el motivo del ajuste.', 400);
    }
    if ($firmaBase64 === '') {
        responderError('La firma digital del administrador es obligatoria.', 400);
    }
    if (!is_array($lineas) || count($lineas) === 0) {
        responderError('Debes incluir al menos un producto para ajustar.', 400);
    }

    try {
        $pdo->beginTransaction();

        $seqStmt = $pdo->query('SELECT COALESCE(MAX(id), 0) + 1 AS sig FROM ajustes_inventario FOR UPDATE');
        $seq = (int)($seqStmt->fetch()['sig'] ?? 1);
        $folio = 'WH/ADJ/' . str_pad((string)$seq, 4, '0', STR_PAD_LEFT);

        $insAjuste = $pdo->prepare(
            'INSERT INTO ajustes_inventario (
                folio, motivo, notas, usuario_id, usuario_nombre, usuario_email, firma_base64
             ) VALUES (?, ?, ?, ?, ?, ?, ?)'
        );
        $insAjuste->execute([
            $folio,
            $motivo,
            $notas,
            (int)$admin['id'],
            $admin['nombre'] !== '' ? $admin['nombre'] : $admin['email'],
            $admin['email'],
            $firmaBase64,
        ]);
        $ajusteId = (int)$pdo->lastInsertId();

        $selProd = $pdo->prepare('SELECT id, stock_actual, costo, precio_est33 FROM productos WHERE id = ? FOR UPDATE');
        $insLinea = $pdo->prepare(
            'INSERT INTO ajuste_inventario_lineas (
                ajuste_id, producto_id, stock_teorico, stock_contado, diferencia
             ) VALUES (?, ?, ?, ?, ?)'
        );
        $updProd = $pdo->prepare('UPDATE productos SET stock_actual = ? WHERE id = ?');

        $lineasAjustadas = 0;
        $lineasTransferencia = [];

        foreach ($lineas as $item) {
            if (!is_array($item)) {
                continue;
            }
            $productoId = (int)($item['producto_id'] ?? 0);
            if ($productoId <= 0) {
                continue;
            }

            $selProd->execute([$productoId]);
            $prod = $selProd->fetch();
            if (!$prod) {
                throw new RuntimeException('Producto no encontrado (ID ' . $productoId . ').');
            }

            $stockTeorico = round((float)$prod['stock_actual'], 2);
            $stockContado = round((float)($item['stock_contado'] ?? $stockTeorico), 2);
            if ($stockContado < 0) {
                throw new RuntimeException('El stock contado no puede ser negativo (producto ID ' . $productoId . ').');
            }

            $diferencia = round($stockContado - $stockTeorico, 2);
            if ($diferencia == 0.0) {
                continue;
            }

            $insLinea->execute([$ajusteId, $productoId, $stockTeorico, $stockContado, $diferencia]);
            $updProd->execute([$stockContado, $productoId]);

            $lineasTransferencia[] = [
                'producto_id'     => $productoId,
                'cantidad'        => abs($diferencia),
                'costo_unitario'  => (float)$prod['costo'],
                'precio_unitario' => (float)$prod['precio_est33'],
            ];
            $lineasAjustadas++;
        }

        if ($lineasAjustadas === 0) {
            $pdo->rollBack();
            responderError('No se detectaron diferencias reales respecto al stock en sistema.', 400);
        }

        // Generar movimiento de respaldo en transferencias / transferencia_lineas
        $invSeqStmt = $pdo->query("SELECT COUNT(*) + 1 AS sig FROM transferencias WHERE folio LIKE 'WH/INV/%'");
        $invSeq = (int)($invSeqStmt->fetch()['sig'] ?? 1);
        $invFolio = 'WH/INV/' . str_pad((string)$invSeq, 5, '0', STR_PAD_LEFT);
        while (true) {
            $chk = $pdo->prepare('SELECT id FROM transferencias WHERE folio = ? LIMIT 1');
            $chk->execute([$invFolio]);
            if (!$chk->fetch()) {
                break;
            }
            $invSeq++;
            $invFolio = 'WH/INV/' . str_pad((string)$invSeq, 5, '0', STR_PAD_LEFT);
        }

        $insTransf = $pdo->prepare(
            'INSERT INTO transferencias (
                folio, tipo, tipo_cliente, estado, cliente_destino, telefono_contacto,
                fecha_programada, documento_origen, notas, usuario_id, usuario_email,
                firma_entrega_nombre, firma_entrega_data, firma_recibe_nombre, firma_recibe_data
             ) VALUES (?, ?, ?, ?, ?, ?, NOW(), ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        $notaRespaldo = 'Ajuste de inventario: ' . $motivo . ($notas !== '' ? ' — ' . $notas : '');
        $nombreAdmin = $admin['nombre'] !== '' ? $admin['nombre'] : $admin['email'];

        $insTransf->execute([
            $invFolio,
            'AJUSTE',
            'ESTACION_33',
            'Hecho',
            'Ajuste de Inventario (' . $motivo . ')',
            '',
            $folio,
            $notaRespaldo,
            (int)$admin['id'],
            $admin['email'],
            $nombreAdmin,
            $firmaBase64,
            $nombreAdmin,
            $firmaBase64,
        ]);
        $transfId = (int)$pdo->lastInsertId();

        $insTLinea = $pdo->prepare(
            'INSERT INTO transferencia_lineas (
                transferencia_id, producto_id, cantidad_demanda, cantidad_hecha, costo_unitario, precio_unitario
             ) VALUES (?, ?, ?, ?, ?, ?)'
        );
        foreach ($lineasTransferencia as $lt) {
            $insTLinea->execute([
                $transfId,
                $lt['producto_id'],
                $lt['cantidad'],
                $lt['cantidad'],
                $lt['costo_unitario'],
                $lt['precio_unitario'],
            ]);
        }

        $pdo->commit();

        responderJson([
            'ok'               => true,
            'ajuste_id'        => $ajusteId,
            'folio'            => $folio,
            'transferencia_id' => $transfId,
            'folio_inventario' => $invFolio,
            'lineas_ajustadas' => $lineasAjustadas,
        ], 201);
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        responderError($e->getMessage(), 400);
    }
}

responderError('Método no permitido en ajustes.php.', 405);
