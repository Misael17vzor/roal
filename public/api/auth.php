<?php
declare(strict_types=1);

require_once __DIR__ . '/config.php';

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$action = $_GET['action'] ?? '';
$pdo = obtenerPDO();

const ROLES_VALIDOS = ['admin', 'almacenista', 'estacion33', 'comprador', 'usuario'];

function validarRol(string $rol): string
{
    $limpio = trim($rol);
    if (!in_array($limpio, ROLES_VALIDOS, true)) {
        responderError('Rol de usuario no válido.', 400);
    }
    return $limpio;
}

if ($action === 'login' && $method === 'POST') {
    $body = leerJsonBody();
    $email = strtolower(trim((string)($body['email'] ?? '')));
    $password = (string)($body['password'] ?? '');

    if ($email === '' || $password === '') {
        responderError('Ingresa tu correo y contraseña.', 400);
    }

    $stmt = $pdo->prepare(
        'SELECT id, email, password_hash, nombre, usuario, telefono, rol, activo, created_at
         FROM perfiles
         WHERE LOWER(email) = ?
         LIMIT 1'
    );
    $stmt->execute([$email]);
    $user = $stmt->fetch();

    if (!$user) {
        responderError('Correo o contraseña incorrectos.', 401);
    }

    if ((int)$user['activo'] !== 1) {
        responderError('Esta cuenta se encuentra desactivada.', 403);
    }

    $hashGuardado = (string)$user['password_hash'];
    $passwordValida = false;

    if (str_starts_with($hashGuardado, 'sha256:')) {
        $esperado = substr($hashGuardado, 7);
        $passwordValida = hash_equals($esperado, hash('sha256', $password));
        if ($passwordValida) {
            $nuevoHash = password_hash($password, PASSWORD_BCRYPT);
            $upd = $pdo->prepare('UPDATE perfiles SET password_hash = ? WHERE id = ?');
            $upd->execute([$nuevoHash, (int)$user['id']]);
        }
    } else {
        $passwordValida = password_verify($password, $hashGuardado);
    }

    if (!$passwordValida) {
        responderError('Correo o contraseña incorrectos.', 401);
    }

    $perfil = normalizarPerfilRespuesta($user);
    $token = generarJWT([
        'sub'   => (int)$user['id'],
        'email' => $perfil['email'],
        'rol'   => $perfil['rol'],
    ]);

    responderJson([
        'ok'     => true,
        'token'  => $token,
        'perfil' => $perfil,
    ]);
}

if ($action === 'register' && $method === 'POST') {
    $body = leerJsonBody();
    $email = strtolower(trim((string)($body['email'] ?? '')));
    $password = (string)($body['password'] ?? '');
    $nombre = trim((string)($body['nombre'] ?? ''));

    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
        responderError('Ingresa un correo electrónico válido.', 400);
    }
    if (strlen($password) < 6) {
        responderError('La contraseña debe tener al menos 6 caracteres.', 400);
    }

    $nombreFinal = $nombre !== '' ? $nombre : explode('@', $email)[0];

    $check = $pdo->prepare('SELECT id FROM perfiles WHERE LOWER(email) = ? LIMIT 1');
    $check->execute([$email]);
    if ($check->fetch()) {
        responderError('Ya existe una cuenta registrada con ese correo.', 409);
    }

    $hash = password_hash($password, PASSWORD_BCRYPT);
    $ins = $pdo->prepare(
        'INSERT INTO perfiles (email, password_hash, nombre, usuario, telefono, rol, activo)
         VALUES (?, ?, ?, ?, ?, ?, 1)'
    );
    $ins->execute([$email, $hash, $nombreFinal, '', '', 'comprador']);

    $nuevoId = (int)$pdo->lastInsertId();
    $stmt = $pdo->prepare(
        'SELECT id, email, nombre, usuario, telefono, rol, activo, created_at
         FROM perfiles WHERE id = ? LIMIT 1'
    );
    $stmt->execute([$nuevoId]);
    $user = $stmt->fetch();
    $perfil = normalizarPerfilRespuesta($user);

    $token = generarJWT([
        'sub'   => $nuevoId,
        'email' => $perfil['email'],
        'rol'   => $perfil['rol'],
    ]);

    responderJson([
        'ok'     => true,
        'token'  => $token,
        'perfil' => $perfil,
    ], 201);
}

if ($action === 'me' && $method === 'GET') {
    $perfil = requerirAuth();
    responderJson([
        'ok'     => true,
        'perfil' => $perfil,
    ]);
}

if ($action === 'usuarios') {
    $admin = requerirAuth(['admin']);

    if ($method === 'GET') {
        $stmt = $pdo->query(
            'SELECT id, email, nombre, usuario, telefono, rol, activo, created_at
             FROM perfiles
             ORDER BY created_at ASC, id ASC'
        );
        $filas = $stmt->fetchAll();
        $usuarios = array_map('normalizarPerfilRespuesta', $filas);
        responderJson(['ok' => true, 'usuarios' => $usuarios]);
    }

    if ($method === 'POST') {
        $body = leerJsonBody();
        $email = strtolower(trim((string)($body['email'] ?? '')));
        $password = (string)($body['password'] ?? '');
        $nombre = trim((string)($body['nombre'] ?? ''));
        $usuario = trim((string)($body['usuario'] ?? ''));
        $telefono = trim((string)($body['telefono'] ?? ''));
        $rol = validarRol((string)($body['rol'] ?? 'comprador'));

        if ($email === '' || $password === '' || $nombre === '') {
            responderError('Nombre, correo y contraseña son obligatorios.', 400);
        }
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            responderError('El formato del correo electrónico no es válido.', 400);
        }
        if (strlen(trim($password)) < 6) {
            responderError('La contraseña debe tener al menos 6 caracteres.', 400);
        }

        $dup = $pdo->prepare('SELECT id FROM perfiles WHERE LOWER(email) = ? LIMIT 1');
        $dup->execute([$email]);
        if ($dup->fetch()) {
            responderError('Ya existe un usuario con ese correo electrónico.', 409);
        }

        $hash = password_hash(trim($password), PASSWORD_BCRYPT);
        $ins = $pdo->prepare(
            'INSERT INTO perfiles (email, password_hash, nombre, usuario, telefono, rol, activo)
             VALUES (?, ?, ?, ?, ?, ?, 1)'
        );
        $ins->execute([$email, $hash, $nombre, $usuario, $telefono, $rol]);

        responderJson([
            'ok'     => true,
            'userId' => (string)$pdo->lastInsertId(),
        ], 201);
    }

    if ($method === 'PUT') {
        $body = leerJsonBody();
        $id = (int)($body['id'] ?? 0);
        if ($id <= 0) {
            responderError('Falta el ID del usuario a actualizar.', 400);
        }

        // Actualización rápida de solo rol
        if (isset($body['rol']) && !isset($body['email']) && !isset($body['nombre'])) {
            $rol = validarRol((string)$body['rol']);
            $upd = $pdo->prepare('UPDATE perfiles SET rol = ? WHERE id = ?');
            $upd->execute([$rol, $id]);
            responderJson(['ok' => true]);
        }

        $email = strtolower(trim((string)($body['email'] ?? '')));
        $nombre = trim((string)($body['nombre'] ?? ''));
        $usuario = trim((string)($body['usuario'] ?? ''));
        $telefono = trim((string)($body['telefono'] ?? ''));
        $rol = validarRol((string)($body['rol'] ?? 'comprador'));
        $password = (string)($body['password'] ?? '');
        $activo = isset($body['activo']) ? ((int)$body['activo'] ? 1 : 0) : 1;

        if ($email === '' || $nombre === '') {
            responderError('ID, nombre, correo y rol son obligatorios.', 400);
        }
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
            responderError('El formato del correo electrónico no es válido.', 400);
        }

        $dup = $pdo->prepare('SELECT id FROM perfiles WHERE LOWER(email) = ? AND id <> ? LIMIT 1');
        $dup->execute([$email, $id]);
        if ($dup->fetch()) {
            responderError('Otro usuario ya utiliza ese correo electrónico.', 409);
        }

        if (trim($password) !== '') {
            if (strlen(trim($password)) < 6) {
                responderError('La nueva contraseña debe tener al menos 6 caracteres.', 400);
            }
            $hash = password_hash(trim($password), PASSWORD_BCRYPT);
            $upd = $pdo->prepare(
                'UPDATE perfiles
                 SET email = ?, password_hash = ?, nombre = ?, usuario = ?, telefono = ?, rol = ?, activo = ?
                 WHERE id = ?'
            );
            $upd->execute([$email, $hash, $nombre, $usuario, $telefono, $rol, $activo, $id]);
        } else {
            $upd = $pdo->prepare(
                'UPDATE perfiles
                 SET email = ?, nombre = ?, usuario = ?, telefono = ?, rol = ?, activo = ?
                 WHERE id = ?'
            );
            $upd->execute([$email, $nombre, $usuario, $telefono, $rol, $activo, $id]);
        }

        responderJson(['ok' => true]);
    }

    if ($method === 'DELETE') {
        $id = (int)($_GET['id'] ?? 0);
        if ($id <= 0) {
            responderError('Falta el ID del usuario a eliminar.', 400);
        }
        if ((string)$id === (string)$admin['id']) {
            responderError('No puedes eliminar tu propia cuenta de administrador.', 400);
        }

        $del = $pdo->prepare('DELETE FROM perfiles WHERE id = ?');
        $del->execute([$id]);

        responderJson(['ok' => true]);
    }
}

responderError('Acción o método no soportado en auth.php.', 405);
