<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$action = $_GET['action'] ?? '';
$pdo = obtenerPDO();

function formatearEstadoSalida(string $estado): string
{
    return $estado === 'Listo' ? 'Disponible' : $estado;
}

function normalizarEstadoEntrada(string $estado): string
{
    $limpio = trim($estado);
    if ($limpio === 'Listo') {
        return 'Disponible';
    }
    $validos = ['Borrador', 'Disponible', 'Hecho', 'Cancelado'];
    if (!in_array($limpio, $validos, true)) {
        responderError('Estado de transferencia no válido.', 400);
    }
    return $limpio;
}

function normalizarFechaMysql(?string $valor): string
{
    if ($valor === null || trim($valor) === '') {
        return date('Y-m-d H:i:s');
    }
    $ts = strtotime($valor);
    if ($ts === false) {
        return date('Y-m-d H:i:s');
    }
    return date('Y-m-d H:i:s', $ts);
}

function formatearTransferencia(array $row): array
{
    return [
        'id'                   => (int)$row['id'],
        'folio'                => (string)$row['folio'],
        'tipo'                 => (string)$row['tipo'],
        'tipo_cliente'         => (string)($row['tipo_cliente'] ?? 'ESTACION_33'),
        'contacto'             => (string)($row['cliente_destino'] ?? ''),
        'cliente_destino'      => (string)($row['cliente_destino'] ?? ''),
        'telefono_contacto'    => (string)($row['telefono_contacto'] ?? ''),
        'fecha_programada'     => $row['fecha_programada'] ?: $row['created_at'],
        'documento_origen'     => (string)($row['documento_origen'] ?? ''),
        'estado'               => formatearEstadoSalida((string)$row['estado']),
        'nota'                 => (string)($row['notas'] ?? ''),
        'notas'                => (string)($row['notas'] ?? ''),
        'usuario_id'           => $row['usuario_id'] !== null ? (string)$row['usuario_id'] : null,
        'usuario_email'        => (string)($row['usuario_email'] ?? ''),
        'firma_entrega_nombre' => (string)($row['firma_entrega_nombre'] ?? ''),
        'firma_entrega_data'   => (string)($row['firma_entrega_data'] ?? ''),
        'firma_recibe_nombre'  => (string)($row['firma_recibe_nombre'] ?? ''),
        'firma_recibe_data'    => (string)($row['firma_recibe_data'] ?? ''),
        'created_at'           => (string)$row['created_at'],
    ];
}

function formatearLinea(array $row): array
{
    return [
        'id'               => (int)$row['id'],
        'transferencia_id' => (int)$row['transferencia_id'],
        'producto_id'      => (int)$row['producto_id'],
        'demanda'          => (float)$row['cantidad_demanda'],
        'cantidad_real'    => (float)$row['cantidad_hecha'],
        'cantidad_demanda' => (float)$row['cantidad_demanda'],
        'cantidad_hecha'   => (float)$row['cantidad_hecha'],
        'costo_unitario'   => (float)$row['costo_unitario'],
        'precio_unitario'  => (float)$row['precio_unitario'],
        'productos'        => [
            'nombre'        => (string)($row['prod_nombre'] ?? 'Producto'),
            'unidad_medida' => (string)($row['prod_unidad'] ?? 'Pza'),
            'codigo_barras' => (string)($row['prod_codigo'] ?? ''),
            'costo'         => (float)($row['prod_costo'] ?? 0),
            'precio_est33'  => (float)($row['prod_precio_est33'] ?? 0),
            'precio_otros'  => (float)($row['prod_precio_otros'] ?? 0),
        ],
    ];
}

function generarFolioTransferencia(PDO $pdo, string $tipo): string
{
    $prefijo = $tipo === 'ENTRADA' ? 'WH/IN/' : ($tipo === 'AJUSTE' ? 'WH/INV/' : 'WH/OUT/');
    $like = $prefijo . '%';
    $stmt = $pdo->prepare('SELECT COUNT(*) AS total FROM transferencias WHERE tipo = ?');
    $stmt->execute([$tipo]);
    $seq = (int)($stmt->fetch()['total'] ?? 0) + 1;

    while (true) {
        $folio = $prefijo . str_pad((string)$seq, 5, '0', STR_PAD_LEFT);
        $chk = $pdo->prepare('SELECT id FROM transferencias WHERE folio = ? LIMIT 1');
        $chk->execute([$folio]);
        if (!$chk->fetch()) {
            return $folio;
        }
        $seq++;
    }
}

// ============================================================================
// GET: Listado, detalle por ID, o líneas pendientes
// ============================================================================
if ($method === 'GET') {
    $usuario = requerirAuth();
    $esStaff = esStaffRoal($usuario);

    if ($action === 'pendientes') {
        if (!$esStaff) {
            responderError('Permiso denegado.', 403);
        }
        $stmt = $pdo->query(
            "SELECT tl.producto_id, tl.cantidad_demanda, tl.cantidad_hecha, t.tipo, t.estado
             FROM transferencia_lineas tl
             INNER JOIN transferencias t ON t.id = tl.transferencia_id
             WHERE t.estado IN ('Borrador', 'Disponible', 'Listo')"
        );
        $lineas = array_map(static function (array $r): array {
            return [
                'producto_id'    => (int)$r['producto_id'],
                'demanda'        => (float)$r['cantidad_demanda'],
                'cantidad_real'  => (float)$r['cantidad_hecha'],
                'transferencias' => [
                    'tipo'   => (string)$r['tipo'],
                    'estado' => formatearEstadoSalida((string)$r['estado']),
                ],
            ];
        }, $stmt->fetchAll());

        responderJson(['ok' => true, 'lineas' => $lineas]);
    }

    $id = isset($_GET['id']) ? (int)$_GET['id'] : 0;
    if ($id > 0) {
        $stmt = $pdo->prepare('SELECT * FROM transferencias WHERE id = ? LIMIT 1');
        $stmt->execute([$id]);
        $tr = $stmt->fetch();

        if (!$tr) {
            responderError('Transferencia no encontrada.', 404);
        }

        if (!$esStaff && (string)($tr['usuario_id'] ?? '') !== (string)$usuario['id']) {
            responderError('No tienes permiso para ver este documento.', 403);
        }

        $stmtLin = $pdo->prepare(
            'SELECT tl.*, p.nombre AS prod_nombre, p.unidad_medida AS prod_unidad,
                    p.codigo_barras AS prod_codigo, p.costo AS prod_costo,
                    p.precio_est33 AS prod_precio_est33, p.precio_otros AS prod_precio_otros
             FROM transferencia_lineas tl
             LEFT JOIN productos p ON p.id = tl.producto_id
             WHERE tl.transferencia_id = ?
             ORDER BY tl.id ASC'
        );
        $stmtLin->execute([$id]);
        $lineas = array_map('formatearLinea', $stmtLin->fetchAll());

        $stmtMsg = $pdo->prepare(
            'SELECT id, transferencia_id, autor, mensaje, es_nota_interna, created_at
             FROM transferencia_mensajes
             WHERE transferencia_id = ?
             ORDER BY created_at DESC, id DESC'
        );
        $stmtMsg->execute([$id]);
        $mensajes = array_map(static function (array $m): array {
            return [
                'id'               => (int)$m['id'],
                'transferencia_id' => (int)$m['transferencia_id'],
                'autor'            => (string)$m['autor'],
                'mensaje'          => (string)$m['mensaje'],
                'es_nota_interna'  => (bool)$m['es_nota_interna'],
                'created_at'       => (string)$m['created_at'],
            ];
        }, $stmtMsg->fetchAll());

        responderJson([
            'ok'            => true,
            'transferencia' => formatearTransferencia($tr),
            'lineas'        => $lineas,
            'mensajes'      => $mensajes,
        ]);
    }

    // Listado general
    $tipoFiltro = isset($_GET['tipo']) ? trim((string)$_GET['tipo']) : '';
    $limit = isset($_GET['limit']) ? max(1, min(500, (int)$_GET['limit'])) : 250;

    $where = [];
    $params = [];

    if (!$esStaff) {
        $where[] = "tipo = 'SALIDA'";
        $where[] = 'usuario_id = ?';
        $params[] = (int)$usuario['id'];
    } elseif ($tipoFiltro !== '' && in_array($tipoFiltro, ['ENTRADA', 'SALIDA', 'AJUSTE'], true)) {
        $where[] = 'tipo = ?';
        $params[] = $tipoFiltro;
    }

    $sql = 'SELECT * FROM transferencias';
    if (!empty($where)) {
        $sql .= ' WHERE ' . implode(' AND ', $where);
    }
    $sql .= ' ORDER BY id DESC LIMIT ' . $limit;

    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $lista = array_map('formatearTransferencia', $stmt->fetchAll());

    responderJson([
        'ok'             => true,
        'transferencias' => $lista,
    ]);
}

// ============================================================================
// POST: Crear transferencia/pedido, agregar línea o agregar mensaje
// ============================================================================
if ($method === 'POST') {
    $usuario = requerirAuth();
    $esStaff = esStaffRoal($usuario);
    $body = leerJsonBody();

    if ($action === 'linea') {
        if (!$esStaff) {
            responderError('Permiso denegado.', 403);
        }

        $transferenciaId = (int)($body['transferencia_id'] ?? 0);
        $productoId = (int)($body['producto_id'] ?? 0);
        $demanda = max(0, (float)($body['demanda'] ?? ($body['cantidad_demanda'] ?? 0)));
        $cantidadReal = max(0, (float)($body['cantidad_real'] ?? ($body['cantidad_hecha'] ?? $demanda)));
        $costoUnit = max(0, (float)($body['costo_unitario'] ?? 0));
        $precioUnit = max(0, (float)($body['precio_unitario'] ?? 0));

        if ($transferenciaId <= 0 || $productoId <= 0) {
            responderError('Transferencia y producto son obligatorios.', 400);
        }

        $chk = $pdo->prepare('SELECT estado FROM transferencias WHERE id = ? LIMIT 1');
        $chk->execute([$transferenciaId]);
        $tr = $chk->fetch();
        if (!$tr) {
            responderError('Transferencia no encontrada.', 404);
        }
        if (in_array($tr['estado'], ['Hecho', 'Cancelado'], true)) {
            responderError('No se pueden agregar líneas a un documento finalizado.', 400);
        }

        $ins = $pdo->prepare(
            'INSERT INTO transferencia_lineas (
                transferencia_id, producto_id, cantidad_demanda, cantidad_hecha, costo_unitario, precio_unitario
             ) VALUES (?, ?, ?, ?, ?, ?)'
        );
        $ins->execute([$transferenciaId, $productoId, $demanda, $cantidadReal, $costoUnit, $precioUnit]);

        responderJson(['ok' => true, 'id' => (int)$pdo->lastInsertId()], 201);
    }

    if ($action === 'mensaje') {
        $transferenciaId = (int)($body['transferencia_id'] ?? 0);
        $mensaje = trim((string)($body['mensaje'] ?? ''));
        $autor = trim((string)($body['autor'] ?? ($usuario['nombre'] ?: $usuario['email'])));
        $esNota = $esStaff ? ((bool)($body['es_nota_interna'] ?? false) ? 1 : 0) : 0;

        if ($transferenciaId <= 0 || $mensaje === '') {
            responderError('Falta el documento o el contenido del mensaje.', 400);
        }

        $chk = $pdo->prepare('SELECT usuario_id FROM transferencias WHERE id = ? LIMIT 1');
        $chk->execute([$transferenciaId]);
        $tr = $chk->fetch();
        if (!$tr) {
            responderError('Transferencia no encontrada.', 404);
        }
        if (!$esStaff && (string)($tr['usuario_id'] ?? '') !== (string)$usuario['id']) {
            responderError('Permiso denegado.', 403);
        }

        $ins = $pdo->prepare(
            'INSERT INTO transferencia_mensajes (transferencia_id, autor, mensaje, es_nota_interna)
             VALUES (?, ?, ?, ?)'
        );
        $ins->execute([$transferenciaId, $autor, $mensaje, $esNota]);

        responderJson(['ok' => true, 'id' => (int)$pdo->lastInsertId()], 201);
    }

    // Crear nueva transferencia / pedido con transacción
    $tipo = $esStaff ? strtoupper(trim((string)($body['tipo'] ?? 'ENTRADA'))) : 'SALIDA';
    if (!in_array($tipo, ['ENTRADA', 'SALIDA'], true)) {
        responderError('Tipo de operación inválido.', 400);
    }

    $tipoCliente = $esStaff
        ? (strtoupper(trim((string)($body['tipo_cliente'] ?? 'ESTACION_33'))) === 'EXTERNO' ? 'EXTERNO' : 'ESTACION_33')
        : ($usuario['rol'] === 'estacion33' ? 'ESTACION_33' : 'EXTERNO');

    $estado = $esStaff
        ? normalizarEstadoEntrada((string)($body['estado'] ?? 'Borrador'))
        : 'Disponible';

    $contacto = $esStaff
        ? trim((string)($body['contacto'] ?? ($body['cliente_destino'] ?? '')))
        : $usuario['nombre'];
    $telefono = $esStaff
        ? trim((string)($body['telefono_contacto'] ?? ''))
        : $usuario['telefono'];
    $fechaProgramada = normalizarFechaMysql($body['fecha_programada'] ?? null);
    $documentoOrigen = trim((string)($body['documento_origen'] ?? ''));
    $nota = trim((string)($body['nota'] ?? ($body['notas'] ?? '')));
    $lineas = is_array($body['lineas'] ?? null) ? $body['lineas'] : [];
    $mensajeInicial = trim((string)($body['mensaje_inicial'] ?? ''));

    try {
        $pdo->beginTransaction();

        $folio = generarFolioTransferencia($pdo, $tipo);

        $ins = $pdo->prepare(
            'INSERT INTO transferencias (
                folio, tipo, tipo_cliente, estado, cliente_destino, telefono_contacto,
                fecha_programada, documento_origen, notas, usuario_id, usuario_email,
                firma_entrega_nombre, firma_entrega_data, firma_recibe_nombre, firma_recibe_data
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        );
        $ins->execute([
            $folio,
            $tipo,
            $tipoCliente,
            $estado,
            $contacto,
            $telefono,
            $fechaProgramada,
            $documentoOrigen,
            $nota,
            (int)$usuario['id'],
            $usuario['email'],
            '',
            '',
            '',
            '',
        ]);
        $transferenciaId = (int)$pdo->lastInsertId();

        if (!empty($lineas)) {
            $selProd = $pdo->prepare('SELECT id, costo, precio_est33, precio_otros FROM productos WHERE id = ? LIMIT 1');
            $insLin = $pdo->prepare(
                'INSERT INTO transferencia_lineas (
                    transferencia_id, producto_id, cantidad_demanda, cantidad_hecha, costo_unitario, precio_unitario
                 ) VALUES (?, ?, ?, ?, ?, ?)'
            );

            foreach ($lineas as $it) {
                if (!is_array($it)) {
                    continue;
                }
                $prodId = (int)($it['producto_id'] ?? 0);
                $demanda = max(0, (float)($it['demanda'] ?? ($it['cantidad_demanda'] ?? ($it['cantidad'] ?? 0))));
                if ($prodId <= 0 || $demanda <= 0) {
                    continue;
                }

                $selProd->execute([$prodId]);
                $prod = $selProd->fetch();
                if (!$prod) {
                    throw new RuntimeException('Producto no encontrado (ID ' . $prodId . ').');
                }

                $cantHecha = max(0, (float)($it['cantidad_real'] ?? ($it['cantidad_hecha'] ?? $demanda)));
                $costoUnit = $esStaff && isset($it['costo_unitario'])
                    ? max(0, (float)$it['costo_unitario'])
                    : (float)$prod['costo'];

                $precioCatalogo = $tipoCliente === 'EXTERNO'
                    ? (float)$prod['precio_otros']
                    : (float)$prod['precio_est33'];
                $precioUnit = $esStaff && isset($it['precio_unitario'])
                    ? max(0, (float)$it['precio_unitario'])
                    : $precioCatalogo;

                $insLin->execute([$transferenciaId, $prodId, $demanda, $cantHecha, $costoUnit, $precioUnit]);
            }
        }

        if ($mensajeInicial !== '') {
            $insMsg = $pdo->prepare(
                'INSERT INTO transferencia_mensajes (transferencia_id, autor, mensaje, es_nota_interna)
                 VALUES (?, ?, ?, 0)'
            );
            $insMsg->execute([
                $transferenciaId,
                $usuario['nombre'] !== '' ? $usuario['nombre'] : $usuario['email'],
                $mensajeInicial,
            ]);
        }

        $pdo->commit();

        $sel = $pdo->prepare('SELECT * FROM transferencias WHERE id = ? LIMIT 1');
        $sel->execute([$transferenciaId]);
        $creada = $sel->fetch();

        responderJson([
            'ok'            => true,
            'folio'         => $folio,
            'transferencia' => $creada ? formatearTransferencia($creada) : null,
        ], 201);
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        responderError($e->getMessage(), 400);
    }
}

// ============================================================================
// PUT: Actualizar transferencia/líneas o Validar (mover stock en transacción)
// ============================================================================
if ($method === 'PUT') {
    $usuario = requerirAuth(['admin', 'almacenista']);
    $body = leerJsonBody();

    if ($action === 'linea') {
        $lineaId = (int)($body['linea_id'] ?? ($body['id'] ?? ($_GET['id'] ?? 0)));
        if ($lineaId <= 0) {
            responderError('Falta el ID de la línea.', 400);
        }

        $sel = $pdo->prepare(
            'SELECT tl.*, t.estado
             FROM transferencia_lineas tl
             INNER JOIN transferencias t ON t.id = tl.transferencia_id
             WHERE tl.id = ? LIMIT 1'
        );
        $sel->execute([$lineaId]);
        $linea = $sel->fetch();
        if (!$linea) {
            responderError('Línea no encontrada.', 404);
        }
        if (in_array($linea['estado'], ['Hecho', 'Cancelado'], true)) {
            responderError('No se puede modificar una operación finalizada.', 400);
        }

        $productoId = array_key_exists('producto_id', $body) ? (int)$body['producto_id'] : (int)$linea['producto_id'];
        $demanda = array_key_exists('demanda', $body) || array_key_exists('cantidad_demanda', $body)
            ? max(0, (float)($body['demanda'] ?? $body['cantidad_demanda']))
            : (float)$linea['cantidad_demanda'];
        $cantReal = array_key_exists('cantidad_real', $body) || array_key_exists('cantidad_hecha', $body)
            ? max(0, (float)($body['cantidad_real'] ?? $body['cantidad_hecha']))
            : (float)$linea['cantidad_hecha'];
        $costo = array_key_exists('costo_unitario', $body)
            ? max(0, (float)$body['costo_unitario'])
            : (float)$linea['costo_unitario'];
        $precio = array_key_exists('precio_unitario', $body)
            ? max(0, (float)$body['precio_unitario'])
            : (float)$linea['precio_unitario'];

        $upd = $pdo->prepare(
            'UPDATE transferencia_lineas
             SET producto_id = ?, cantidad_demanda = ?, cantidad_hecha = ?, costo_unitario = ?, precio_unitario = ?
             WHERE id = ?'
        );
        $upd->execute([$productoId, $demanda, $cantReal, $costo, $precio, $lineaId]);

        responderJson(['ok' => true]);
    }

    $id = (int)($body['id'] ?? ($_GET['id'] ?? 0));
    if ($id <= 0) {
        responderError('Falta el ID de la transferencia.', 400);
    }

    try {
        $pdo->beginTransaction();

        $sel = $pdo->prepare('SELECT * FROM transferencias WHERE id = ? FOR UPDATE');
        $sel->execute([$id]);
        $actual = $sel->fetch();

        if (!$actual) {
            $pdo->rollBack();
            responderError('Transferencia no encontrada.', 404);
        }

        $estadoActual = formatearEstadoSalida((string)$actual['estado']);
        if (in_array($estadoActual, ['Hecho', 'Cancelado'], true)) {
            $pdo->rollBack();
            responderError('Esta transferencia ya fue finalizada y no puede modificarse.', 400);
        }

        $tipoCliente = array_key_exists('tipo_cliente', $body)
            ? ($body['tipo_cliente'] === 'EXTERNO' ? 'EXTERNO' : 'ESTACION_33')
            : (string)$actual['tipo_cliente'];
        $contacto = array_key_exists('contacto', $body) || array_key_exists('cliente_destino', $body)
            ? trim((string)($body['contacto'] ?? $body['cliente_destino']))
            : (string)$actual['cliente_destino'];
        $telefono = array_key_exists('telefono_contacto', $body)
            ? trim((string)$body['telefono_contacto'])
            : (string)$actual['telefono_contacto'];
        $fechaProgramada = array_key_exists('fecha_programada', $body)
            ? normalizarFechaMysql((string)$body['fecha_programada'])
            : ($actual['fecha_programada'] ?: date('Y-m-d H:i:s'));
        $documentoOrigen = array_key_exists('documento_origen', $body)
            ? trim((string)$body['documento_origen'])
            : (string)$actual['documento_origen'];
        $notas = array_key_exists('nota', $body) || array_key_exists('notas', $body)
            ? trim((string)($body['nota'] ?? $body['notas']))
            : (string)($actual['notas'] ?? '');
        $firmaEntregaNombre = array_key_exists('firma_entrega_nombre', $body)
            ? trim((string)$body['firma_entrega_nombre'])
            : (string)$actual['firma_entrega_nombre'];
        $firmaEntregaData = array_key_exists('firma_entrega_data', $body)
            ? (string)$body['firma_entrega_data']
            : (string)($actual['firma_entrega_data'] ?? '');
        $firmaRecibeNombre = array_key_exists('firma_recibe_nombre', $body)
            ? trim((string)$body['firma_recibe_nombre'])
            : (string)$actual['firma_recibe_nombre'];
        $firmaRecibeData = array_key_exists('firma_recibe_data', $body)
            ? (string)$body['firma_recibe_data']
            : (string)($actual['firma_recibe_data'] ?? '');

        $nuevoEstado = array_key_exists('estado', $body)
            ? normalizarEstadoEntrada((string)$body['estado'])
            : $estadoActual;

        // Si pasan líneas actualizadas en el mismo PUT, guardarlas antes de validar
        if (isset($body['lineas']) && is_array($body['lineas'])) {
            $updLin = $pdo->prepare(
                'UPDATE transferencia_lineas
                 SET cantidad_demanda = ?, cantidad_hecha = ?, costo_unitario = ?, precio_unitario = ?
                 WHERE id = ? AND transferencia_id = ?'
            );
            foreach ($body['lineas'] as $lin) {
                if (!is_array($lin) || empty($lin['id'])) {
                    continue;
                }
                $updLin->execute([
                    max(0, (float)($lin['demanda'] ?? ($lin['cantidad_demanda'] ?? 0))),
                    max(0, (float)($lin['cantidad_real'] ?? ($lin['cantidad_hecha'] ?? 0))),
                    max(0, (float)($lin['costo_unitario'] ?? 0)),
                    max(0, (float)($lin['precio_unitario'] ?? 0)),
                    (int)$lin['id'],
                    $id,
                ]);
            }
        }

        // Al validar ('Hecho'), actualizar inventario dentro de la misma transacción
        if ($nuevoEstado === 'Hecho') {
            $stmtLineas = $pdo->prepare(
                'SELECT * FROM transferencia_lineas WHERE transferencia_id = ? ORDER BY id ASC FOR UPDATE'
            );
            $stmtLineas->execute([$id]);
            $lineas = $stmtLineas->fetchAll();

            if (empty($lineas)) {
                $pdo->rollBack();
                responderError('Debes agregar al menos una línea de producto antes de Validar.', 400);
            }

            if (
                $firmaEntregaData === '' || $firmaEntregaNombre === ''
                || $firmaRecibeData === '' || $firmaRecibeNombre === ''
            ) {
                $pdo->rollBack();
                responderError(
                    'No se puede validar ni mover inventario sin las firmas y nombres de quien entrega y quien recibe.',
                    400
                );
            }

            $acumulado = [];
            foreach ($lineas as $l) {
                $pid = (int)$l['producto_id'];
                if (!isset($acumulado[$pid])) {
                    $acumulado[$pid] = ['cantidad' => 0.0, 'costo' => null];
                }
                $acumulado[$pid]['cantidad'] += (float)$l['cantidad_hecha'];
                if ((float)$l['costo_unitario'] > 0) {
                    $acumulado[$pid]['costo'] = (float)$l['costo_unitario'];
                }
            }

            fijarUsuarioTrigger($pdo, $usuario['email']);
            $selProd = $pdo->prepare('SELECT id, nombre, unidad_medida, stock_actual FROM productos WHERE id = ? FOR UPDATE');
            $updProdStock = $pdo->prepare('UPDATE productos SET stock_actual = ? WHERE id = ?');
            $updProdStockCosto = $pdo->prepare('UPDATE productos SET stock_actual = ?, costo = ? WHERE id = ?');

            $tipoTransf = (string)$actual['tipo'];
            foreach ($acumulado as $pid => $info) {
                $selProd->execute([$pid]);
                $prod = $selProd->fetch();
                if (!$prod) {
                    continue;
                }

                $stockActual = (float)$prod['stock_actual'];
                $cant = round((float)$info['cantidad'], 2);

                if ($tipoTransf === 'SALIDA' && $stockActual < $cant) {
                    $pdo->rollBack();
                    responderError(
                        sprintf(
                            'Stock insuficiente para "%s". Disponible: %.2f %s, intentando entregar: %.2f.',
                            $prod['nombre'],
                            $stockActual,
                            $prod['unidad_medida'],
                            $cant
                        ),
                        400
                    );
                }

                $delta = $tipoTransf === 'ENTRADA' ? $cant : -$cant;
                $nuevoStock = round($stockActual + $delta, 2);

                if ($tipoTransf === 'ENTRADA' && $info['costo'] !== null && $info['costo'] > 0) {
                    $updProdStockCosto->execute([$nuevoStock, $info['costo'], $pid]);
                } else {
                    $updProdStock->execute([$nuevoStock, $pid]);
                }
            }
        }

        $upd = $pdo->prepare(
            'UPDATE transferencias
             SET tipo_cliente = ?, cliente_destino = ?, telefono_contacto = ?,
                 fecha_programada = ?, documento_origen = ?, notas = ?, estado = ?,
                 firma_entrega_nombre = ?, firma_entrega_data = ?,
                 firma_recibe_nombre = ?, firma_recibe_data = ?
             WHERE id = ?'
        );
        $upd->execute([
            $tipoCliente,
            $contacto,
            $telefono,
            $fechaProgramada,
            $documentoOrigen,
            $notas,
            $nuevoEstado,
            $firmaEntregaNombre,
            $firmaEntregaData,
            $firmaRecibeNombre,
            $firmaRecibeData,
            $id,
        ]);

        $pdo->commit();

        $sel->execute([$id]);
        $actualizada = $sel->fetch();

        responderJson([
            'ok'            => true,
            'transferencia' => $actualizada ? formatearTransferencia($actualizada) : null,
        ]);
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        responderError($e->getMessage(), 400);
    }
}

// ============================================================================
// DELETE: Eliminar línea de una transferencia editable
// ============================================================================
if ($method === 'DELETE') {
    requerirAuth(['admin', 'almacenista']);
    $lineaId = (int)($_GET['id'] ?? 0);

    if ($lineaId <= 0) {
        responderError('Falta el ID de la línea a eliminar.', 400);
    }

    $sel = $pdo->prepare(
        'SELECT t.estado
         FROM transferencia_lineas tl
         INNER JOIN transferencias t ON t.id = tl.transferencia_id
         WHERE tl.id = ? LIMIT 1'
    );
    $sel->execute([$lineaId]);
    $row = $sel->fetch();
    if (!$row) {
        responderError('Línea no encontrada.', 404);
    }
    if (in_array($row['estado'], ['Hecho', 'Cancelado'], true)) {
        responderError('No se pueden eliminar líneas de un documento finalizado.', 400);
    }

    $del = $pdo->prepare('DELETE FROM transferencia_lineas WHERE id = ?');
    $del->execute([$lineaId]);

    responderJson(['ok' => true]);
}

responderError('Método no permitido en operaciones.php.', 405);
