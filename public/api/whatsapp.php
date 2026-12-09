<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$pdo = obtenerPDO();

function normalizarTelefonoMX(string $tel): string
{
    $soloDigitos = preg_replace('/\D+/', '', $tel) ?? '';
    if ($soloDigitos === '') {
        return '';
    }
    if (strlen($soloDigitos) === 10) {
        return '52' . $soloDigitos;
    }
    return $soloDigitos;
}

function claveTelefonoMX(string $telNormalizado): string
{
    if (strlen($telNormalizado) === 13 && str_starts_with($telNormalizado, '521')) {
        return substr($telNormalizado, 3);
    }
    if (strlen($telNormalizado) === 12 && str_starts_with($telNormalizado, '52')) {
        return substr($telNormalizado, 2);
    }
    return $telNormalizado;
}

function alternarPrefijoMX(string $telNormalizado): ?string
{
    if (strlen($telNormalizado) === 12 && str_starts_with($telNormalizado, '52') && !str_starts_with($telNormalizado, '521')) {
        return '521' . substr($telNormalizado, 2);
    }
    if (strlen($telNormalizado) === 13 && str_starts_with($telNormalizado, '521')) {
        return '52' . substr($telNormalizado, 3);
    }
    return null;
}

function obtenerDestinatariosStaff(PDO $pdo): array
{
    $mapa = [];

    $registrar = static function (string $rawTel, string $fuente) use (&$mapa): void {
        $normalizado = normalizarTelefonoMX($rawTel);
        if ($normalizado === '') {
            return;
        }
        $clave = claveTelefonoMX($normalizado);
        if (isset($mapa[$clave])) {
            if (!in_array($fuente, $mapa[$clave]['fuentes'], true)) {
                $mapa[$clave]['fuentes'][] = $fuente;
            }
            if (
                str_starts_with($mapa[$clave]['telefono'], '521')
                && strlen($normalizado) === 12
                && str_starts_with($normalizado, '52')
            ) {
                $mapa[$clave]['telefono'] = $normalizado;
            }
            return;
        }
        $mapa[$clave] = [
            'telefono' => $normalizado,
            'fuentes'  => [$fuente],
        ];
    };

    $stmt = $pdo->query(
        "SELECT nombre, rol, telefono
         FROM perfiles
         WHERE rol IN ('admin', 'almacenista') AND activo = 1 AND telefono <> ''"
    );
    foreach ($stmt->fetchAll() as $u) {
        $nombre = trim((string)($u['nombre'] ?? 'Staff')) ?: 'Staff';
        $registrar((string)$u['telefono'], $nombre . ' (' . $u['rol'] . ')');
    }

    $extraNums = explode(',', envRoal('WHATSAPP_STAFF_NUMBERS', ''));
    foreach ($extraNums as $n) {
        $trim = trim($n);
        if ($trim !== '') {
            $registrar($trim, 'Lista fija (.env.php)');
        }
    }

    return array_values($mapa);
}

function llamarMetaWhatsAppCurl(string $apiVersion, string $waPhoneId, string $waToken, array $payload): array
{
    if (!function_exists('curl_init')) {
        return ['ok' => false, 'error' => 'La extensión PHP cURL no está habilitada en el servidor.'];
    }

    $url = sprintf('https://graph.facebook.com/%s/%s/messages', $apiVersion, $waPhoneId);
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_POST           => true,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT        => 15,
        CURLOPT_HTTPHEADER     => [
            'Authorization: Bearer ' . $waToken,
            'Content-Type: application/json',
        ],
        CURLOPT_POSTFIELDS     => json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
    ]);

    $respBody = curl_exec($ch);
    $curlErr = curl_error($ch);
    $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if ($respBody === false) {
        return ['ok' => false, 'error' => 'Error cURL: ' . $curlErr];
    }

    $data = json_decode($respBody, true);
    if ($httpCode < 200 || $httpCode >= 300) {
        $errObj = is_array($data) ? ($data['error'] ?? []) : [];
        $errorCode = isset($errObj['code']) ? (int)$errObj['code'] : null;
        $errorMsg = $errObj['error_user_msg']
            ?? $errObj['message']
            ?? ('HTTP ' . $httpCode . ' al enviar a Meta WhatsApp');
        return ['ok' => false, 'error' => $errorMsg, 'errorCode' => $errorCode];
    }

    $messageId = $data['messages'][0]['id'] ?? null;
    return ['ok' => true, 'messageId' => $messageId];
}

function construirPayloadMeta(string $telefonoDestino, string $texto, bool $usarTemplateHelloWorld): array
{
    if ($usarTemplateHelloWorld) {
        return [
            'messaging_product' => 'whatsapp',
            'to'                => $telefonoDestino,
            'type'              => 'template',
            'template'          => [
                'name'     => 'hello_world',
                'language' => ['code' => 'en_US'],
            ],
        ];
    }

    $templateName = trim(envRoal('WHATSAPP_TEMPLATE_NAME', ''));
    if ($templateName !== '') {
        $templateLang = trim(envRoal('WHATSAPP_TEMPLATE_LANG', 'es_MX')) ?: 'es_MX';
        if ($templateName === 'hello_world') {
            return [
                'messaging_product' => 'whatsapp',
                'to'                => $telefonoDestino,
                'type'              => 'template',
                'template'          => [
                    'name'     => 'hello_world',
                    'language' => ['code' => trim(envRoal('WHATSAPP_TEMPLATE_LANG', 'en_US')) ?: 'en_US'],
                ],
            ];
        }

        return [
            'messaging_product' => 'whatsapp',
            'to'                => $telefonoDestino,
            'type'              => 'template',
            'template'          => [
                'name'       => $templateName,
                'language'   => ['code' => $templateLang],
                'components' => [
                    [
                        'type'       => 'body',
                        'parameters' => [
                            ['type' => 'text', 'text' => mb_substr($texto, 0, 1024)],
                        ],
                    ],
                ],
            ],
        ];
    }

    return [
        'messaging_product' => 'whatsapp',
        'to'                => $telefonoDestino,
        'type'              => 'text',
        'text'              => ['body' => $texto],
    ];
}

function enviarMensajeWhatsApp(array $destinatario, string $texto, bool $usarTemplateHelloWorld): array
{
    $waToken = trim(envRoal('WHATSAPP_CLOUD_TOKEN', ''));
    $waPhoneId = trim(envRoal('WHATSAPP_PHONE_NUMBER_ID', ''));
    $apiVersion = trim(envRoal('WHATSAPP_API_VERSION', 'v25.0')) ?: 'v25.0';

    if ($waToken !== '' && $waPhoneId !== '') {
        $payload = construirPayloadMeta($destinatario['telefono'], $texto, $usarTemplateHelloWorld);
        $resultado = llamarMetaWhatsAppCurl($apiVersion, $waPhoneId, $waToken, $payload);

        if (!$resultado['ok'] && ($resultado['errorCode'] ?? null) === 131030) {
            $alterno = alternarPrefijoMX($destinatario['telefono']);
            if ($alterno !== null) {
                $payloadAlterno = construirPayloadMeta($alterno, $texto, $usarTemplateHelloWorld);
                $reintento = llamarMetaWhatsAppCurl($apiVersion, $waPhoneId, $waToken, $payloadAlterno);
                if ($reintento['ok']) {
                    return [
                        'telefono'  => $alterno,
                        'fuentes'   => $destinatario['fuentes'],
                        'ok'        => true,
                        'messageId' => $reintento['messageId'] ?? null,
                    ];
                }
                $resultado = $reintento;
            }
        }

        return [
            'telefono'  => $destinatario['telefono'],
            'fuentes'   => $destinatario['fuentes'],
            'ok'        => $resultado['ok'],
            'messageId' => $resultado['messageId'] ?? null,
            'error'     => $resultado['error'] ?? null,
            'errorCode' => $resultado['errorCode'] ?? null,
        ];
    }

    $webhook = trim(envRoal('WHATSAPP_WEBHOOK_URL', ''));
    if ($webhook !== '' && function_exists('curl_init')) {
        $ch = curl_init($webhook);
        curl_setopt_array($ch, [
            CURLOPT_POST           => true,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT        => 10,
            CURLOPT_HTTPHEADER     => ['Content-Type: application/json'],
            CURLOPT_POSTFIELDS     => json_encode([
                'phone'   => $destinatario['telefono'],
                'message' => $texto,
            ], JSON_UNESCAPED_UNICODE),
        ]);
        curl_exec($ch);
        $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        $ok = $code >= 200 && $code < 300;
        return [
            'telefono' => $destinatario['telefono'],
            'fuentes'  => $destinatario['fuentes'],
            'ok'       => $ok,
            'error'    => $ok ? null : 'Webhook HTTP ' . $code,
        ];
    }

    return [
        'telefono' => $destinatario['telefono'],
        'fuentes'  => $destinatario['fuentes'],
        'ok'       => false,
        'error'    => 'Falta configurar WHATSAPP_CLOUD_TOKEN y WHATSAPP_PHONE_NUMBER_ID en .env.php',
    ];
}

if ($method === 'GET') {
    requerirAuth(['admin']);

    $waToken = trim(envRoal('WHATSAPP_CLOUD_TOKEN', ''));
    $waPhoneId = trim(envRoal('WHATSAPP_PHONE_NUMBER_ID', ''));
    $apiVersion = trim(envRoal('WHATSAPP_API_VERSION', 'v25.0')) ?: 'v25.0';
    $destinatarios = obtenerDestinatariosStaff($pdo);

    responderJson([
        'ok'            => true,
        'configurado'   => ($waToken !== '' && $waPhoneId !== ''),
        'apiVersion'    => $apiVersion,
        'phoneNumberId' => $waPhoneId !== '' ? $waPhoneId : null,
        'destinatarios' => $destinatarios,
    ]);
}

if ($method === 'POST') {
    requerirAuth();
    $body = leerJsonBody();

    $evento = (string)($body['evento'] ?? 'ORDEN_EN_CURSO');
    $folio = (string)($body['folio'] ?? '');
    $tipo = (string)($body['tipo'] ?? 'SALIDA');
    $cliente = (string)($body['cliente'] ?? '');
    $items = is_array($body['items'] ?? null) ? $body['items'] : [];
    $total = isset($body['total']) ? (float)$body['total'] : 0.0;
    $nota = trim((string)($body['nota'] ?? ''));
    $entregadoPor = trim((string)($body['entregadoPor'] ?? ''));
    $recibidoPor = trim((string)($body['recibidoPor'] ?? ''));
    $modoPrueba = (string)($body['modoPrueba'] ?? 'text');

    $destinatarios = obtenerDestinatariosStaff($pdo);
    if (empty($destinatarios)) {
        responderJson([
            'ok'                 => true,
            'enviados'           => 0,
            'fallidos'           => 0,
            'totalDestinatarios' => 0,
            'resultados'         => [],
            'aviso'              => 'Sin teléfonos de admin/almacenista configurados',
        ]);
    }

    $usarTemplateHelloWorld = ($evento === 'PRUEBA' && $modoPrueba === 'template');

    if ($evento === 'PRUEBA') {
        $telefonos = implode(', ', array_map(static fn(array $d): string => $d['telefono'], $destinatarios));
        $mensajeFinal = implode("\n", [
            '🔔 *PRUEBA DE NOTIFICACIONES ROAL*',
            'Conexión activa con Meta WhatsApp Cloud API.',
            'Destinatarios configurados: ' . $telefonos,
        ]);
    } else {
        $encabezado = '📦 *PEDIDO EN CURSO*';
        if ($evento === 'NUEVO_PEDIDO') {
            $encabezado = '🛒 *NUEVO PEDIDO RECIBIDO*';
        } elseif ($evento === 'PEDIDO_ENTREGADO') {
            $encabezado = '✅ *PEDIDO ENTREGADO Y VALIDADO*';
        } elseif ($tipo === 'ENTRADA') {
            $encabezado = '📥 *RECEPCIÓN DE MERCANCÍA EN CURSO*';
        }

        $lineasProd = [];
        foreach ($items as $it) {
            if (!is_array($it)) {
                continue;
            }
            $cant = (float)($it['cantidad'] ?? 0);
            $unidad = (string)($it['unidad'] ?? 'pza');
            $codigo = !empty($it['codigo']) ? '[' . $it['codigo'] . '] ' : '';
            $nombre = (string)($it['nombre'] ?? 'Producto');
            $precio = (float)($it['precio'] ?? 0);
            $sub = $precio > 0 ? sprintf(' — $%.2f', $precio * $cant) : '';
            $lineasProd[] = sprintf('• %s %s | %s%s%s', (string)$cant, $unidad, $codigo, $nombre, $sub);
        }

        $lineas = array_filter([
            $encabezado,
            '*Folio:* ' . $folio,
            '*Cliente / Sucursal:* ' . ($cliente !== '' ? $cliente : 'Sin especificar'),
            '',
            '*Productos:*',
            implode("\n", $lineasProd),
            $total > 0 ? sprintf("\n*Total:* $%.2f", $total) : '',
            ($evento === 'PEDIDO_ENTREGADO' && $entregadoPor !== '') ? '*Entregó:* ' . $entregadoPor : '',
            ($evento === 'PEDIDO_ENTREGADO' && $recibidoPor !== '') ? '*Recibió:* ' . $recibidoPor : '',
            $nota !== '' ? '*Nota:* ' . $nota : '',
        ], static fn($v): bool => $v !== null && $v !== '');

        $mensajeFinal = implode("\n", $lineas);
    }

    $resultados = [];
    $enviados = 0;
    foreach ($destinatarios as $dest) {
        $res = enviarMensajeWhatsApp($dest, $mensajeFinal, $usarTemplateHelloWorld);
        if ($res['ok']) {
            $enviados++;
        }
        $resultados[] = $res;
    }

    $fallidos = count($resultados) - $enviados;

    responderJson([
        'ok'                 => $enviados > 0,
        'enviados'           => $enviados,
        'fallidos'           => $fallidos,
        'totalDestinatarios' => count($destinatarios),
        'resultados'         => $resultados,
    ]);
}

responderError('Método no permitido en whatsapp.php.', 405);
