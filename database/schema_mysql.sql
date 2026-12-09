-- ============================================================================
-- ESQUEMA MYSQL / MARIADB PARA ROAL INVENTARIO (WEB HOSTING COMPARTIDO)
-- Motor: InnoDB | Charset: utf8mb4_unicode_ci
-- Listo para importar directamente en phpMyAdmin
-- ============================================================================

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

CREATE DATABASE IF NOT EXISTS `roal_inventario`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

-- Nota: Si en phpMyAdmin ya seleccionaste tu base de datos de cPanel/hosting,
-- puedes omitir la línea USE o ajustarla al nombre asignado por tu proveedor.
-- USE `roal_inventario`;

-- ----------------------------------------------------------------------------
-- 1. PERFILES (Usuarios, autenticación y roles)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `perfiles` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `email` VARCHAR(150) NOT NULL,
  `password_hash` VARCHAR(255) NOT NULL,
  `nombre` VARCHAR(150) NOT NULL,
  `usuario` VARCHAR(100) NOT NULL DEFAULT '',
  `telefono` VARCHAR(30) NOT NULL DEFAULT '',
  `rol` ENUM('admin', 'almacenista', 'estacion33', 'comprador', 'usuario') NOT NULL DEFAULT 'usuario',
  `activo` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_perfiles_email` (`email`),
  KEY `idx_perfiles_rol` (`rol`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Usuario administrador inicial de prueba
-- Correo: admin@roal.mx | Contraseña inicial: RoalAdmin2026!
-- En el primer inicio de sesión, auth.php actualiza automáticamente el hash a bcrypt ($2y$).
INSERT INTO `perfiles` (`email`, `password_hash`, `nombre`, `usuario`, `telefono`, `rol`, `activo`)
VALUES (
  'admin@roal.mx',
  CONCAT('sha256:', SHA2('RoalAdmin2026!', 256)),
  'Administrador ROAL',
  'admin',
  '',
  'admin',
  1
)
ON DUPLICATE KEY UPDATE `email` = VALUES(`email`);

-- ----------------------------------------------------------------------------
-- 2. PRODUCTOS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `productos` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `codigo_barras` VARCHAR(100) NOT NULL,
  `categoria` VARCHAR(100) NOT NULL DEFAULT '01 INSUMOS',
  `nombre` VARCHAR(200) NOT NULL,
  `unidad_medida` VARCHAR(50) NOT NULL DEFAULT 'Pza',
  `proveedor` VARCHAR(150) NOT NULL DEFAULT '',
  `costo` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `precio_est33` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `precio_otros` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `precio_venta` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `stock_actual` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `stock_minimo` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `descripcion` TEXT NULL,
  `activo` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_productos_codigo` (`codigo_barras`),
  KEY `idx_productos_categoria_nombre` (`categoria`, `nombre`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 3. TRANSFERENCIAS (Recepciones, Pedidos / Salidas y Respaldo de Ajustes)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `transferencias` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `folio` VARCHAR(50) NOT NULL,
  `tipo` ENUM('ENTRADA', 'SALIDA', 'AJUSTE') NOT NULL,
  `tipo_cliente` ENUM('ESTACION_33', 'EXTERNO') NOT NULL DEFAULT 'ESTACION_33',
  `estado` ENUM('Borrador', 'Disponible', 'Listo', 'Hecho', 'Cancelado') NOT NULL DEFAULT 'Borrador',
  `cliente_destino` VARCHAR(200) NOT NULL DEFAULT '',
  `telefono_contacto` VARCHAR(30) NOT NULL DEFAULT '',
  `fecha_programada` DATETIME NULL,
  `documento_origen` VARCHAR(150) NOT NULL DEFAULT '',
  `notas` TEXT NULL,
  `usuario_id` INT UNSIGNED NULL,
  `usuario_email` VARCHAR(150) NOT NULL DEFAULT '',
  `firma_entrega_nombre` VARCHAR(150) NOT NULL DEFAULT '',
  `firma_entrega_data` MEDIUMTEXT NULL,
  `firma_recibe_nombre` VARCHAR(150) NOT NULL DEFAULT '',
  `firma_recibe_data` MEDIUMTEXT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_transferencias_folio` (`folio`),
  KEY `idx_transferencias_tipo_estado` (`tipo`, `estado`),
  KEY `idx_transferencias_usuario` (`usuario_id`),
  CONSTRAINT `fk_transferencias_usuario`
    FOREIGN KEY (`usuario_id`) REFERENCES `perfiles` (`id`)
    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 4. LÍNEAS DE TRANSFERENCIA
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `transferencia_lineas` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `transferencia_id` INT UNSIGNED NOT NULL,
  `producto_id` INT UNSIGNED NOT NULL,
  `cantidad_demanda` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `cantidad_hecha` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `costo_unitario` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `precio_unitario` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  PRIMARY KEY (`id`),
  KEY `idx_tlineas_transferencia` (`transferencia_id`),
  KEY `idx_tlineas_producto` (`producto_id`),
  CONSTRAINT `fk_tlineas_transferencia`
    FOREIGN KEY (`transferencia_id`) REFERENCES `transferencias` (`id`)
    ON DELETE CASCADE,
  CONSTRAINT `fk_tlineas_producto`
    FOREIGN KEY (`producto_id`) REFERENCES `productos` (`id`)
    ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 5. MENSAJES / CHATTER POR TRANSFERENCIA
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `transferencia_mensajes` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `transferencia_id` INT UNSIGNED NOT NULL,
  `autor` VARCHAR(150) NOT NULL,
  `mensaje` TEXT NOT NULL,
  `es_nota_interna` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_tmensajes_transferencia` (`transferencia_id`),
  CONSTRAINT `fk_tmensajes_transferencia`
    FOREIGN KEY (`transferencia_id`) REFERENCES `transferencias` (`id`)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 6. HISTORIAL DE PRECIOS DE PRODUCTOS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `productos_historial_precios` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `producto_id` INT UNSIGNED NOT NULL,
  `costo_anterior` DECIMAL(12,2) NULL,
  `costo_nuevo` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `precio_est33_anterior` DECIMAL(12,2) NULL,
  `precio_est33_nuevo` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `precio_otros_anterior` DECIMAL(12,2) NULL,
  `precio_otros_nuevo` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `motivo` VARCHAR(150) NOT NULL DEFAULT 'Actualización de precios',
  `usuario_email` VARCHAR(150) NOT NULL DEFAULT 'Sistema',
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_hist_precios_producto` (`producto_id`, `created_at`),
  CONSTRAINT `fk_hist_precios_producto`
    FOREIGN KEY (`producto_id`) REFERENCES `productos` (`id`)
    ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 7. AJUSTES DE INVENTARIO (Estilo Odoo con firma digital)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `ajustes_inventario` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `folio` VARCHAR(50) NOT NULL,
  `motivo` VARCHAR(120) NOT NULL,
  `notas` TEXT NULL,
  `usuario_id` INT UNSIGNED NULL,
  `usuario_nombre` VARCHAR(150) NOT NULL,
  `usuario_email` VARCHAR(150) NOT NULL,
  `firma_base64` MEDIUMTEXT NOT NULL,
  `created_at` TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_ajustes_folio` (`folio`),
  KEY `idx_ajustes_usuario` (`usuario_id`),
  CONSTRAINT `fk_ajustes_usuario`
    FOREIGN KEY (`usuario_id`) REFERENCES `perfiles` (`id`)
    ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 8. LÍNEAS DE AJUSTE DE INVENTARIO
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS `ajuste_inventario_lineas` (
  `id` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `ajuste_id` INT UNSIGNED NOT NULL,
  `producto_id` INT UNSIGNED NOT NULL,
  `stock_teorico` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `stock_contado` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `diferencia` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  PRIMARY KEY (`id`),
  KEY `idx_alineas_ajuste` (`ajuste_id`),
  KEY `idx_alineas_producto` (`producto_id`),
  CONSTRAINT `fk_alineas_ajuste`
    FOREIGN KEY (`ajuste_id`) REFERENCES `ajustes_inventario` (`id`)
    ON DELETE CASCADE,
  CONSTRAINT `fk_alineas_producto`
    FOREIGN KEY (`producto_id`) REFERENCES `productos` (`id`)
    ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ----------------------------------------------------------------------------
-- 9. TRIGGERS AUTOMÁTICOS PARA HISTORIAL DE PRECIOS
-- ----------------------------------------------------------------------------
DROP TRIGGER IF EXISTS `trg_productos_after_insert`;
DROP TRIGGER IF EXISTS `trg_productos_after_update`;

DELIMITER $$

CREATE TRIGGER `trg_productos_after_insert`
AFTER INSERT ON `productos`
FOR EACH ROW
BEGIN
  INSERT INTO `productos_historial_precios` (
    `producto_id`,
    `costo_anterior`,
    `costo_nuevo`,
    `precio_est33_anterior`,
    `precio_est33_nuevo`,
    `precio_otros_anterior`,
    `precio_otros_nuevo`,
    `motivo`,
    `usuario_email`
  ) VALUES (
    NEW.`id`,
    NULL,
    NEW.`costo`,
    NULL,
    NEW.`precio_est33`,
    NULL,
    NEW.`precio_otros`,
    'Alta de producto',
    COALESCE(@roal_usuario_email, 'Sistema')
  );
END$$

CREATE TRIGGER `trg_productos_after_update`
AFTER UPDATE ON `productos`
FOR EACH ROW
BEGIN
  IF (NEW.`costo` <> OLD.`costo`)
     OR (NEW.`precio_est33` <> OLD.`precio_est33`)
     OR (NEW.`precio_otros` <> OLD.`precio_otros`) THEN
    INSERT INTO `productos_historial_precios` (
      `producto_id`,
      `costo_anterior`,
      `costo_nuevo`,
      `precio_est33_anterior`,
      `precio_est33_nuevo`,
      `precio_otros_anterior`,
      `precio_otros_nuevo`,
      `motivo`,
      `usuario_email`
    ) VALUES (
      NEW.`id`,
      OLD.`costo`,
      NEW.`costo`,
      OLD.`precio_est33`,
      NEW.`precio_est33`,
      OLD.`precio_otros`,
      NEW.`precio_otros`,
      'Actualización de catálogo / costo',
      COALESCE(@roal_usuario_email, 'Sistema')
    );
  END IF;
END$$

DELIMITER ;

SET FOREIGN_KEY_CHECKS = 1;
