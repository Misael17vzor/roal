-- ============================================================================
-- MÓDULO DE AJUSTES DE INVENTARIO Y SEGURIDAD POR ROLES (ROAL)
-- Ejecutar en el SQL Editor de Supabase
-- ============================================================================

-- 1. Tablas de Ajustes de Inventario
CREATE TABLE IF NOT EXISTS public.ajustes_inventario (
  id BIGSERIAL PRIMARY KEY,
  folio TEXT UNIQUE NOT NULL,
  motivo TEXT NOT NULL,
  notas TEXT NOT NULL DEFAULT '',
  usuario_id UUID REFERENCES auth.users(id),
  usuario_nombre TEXT NOT NULL,
  usuario_email TEXT NOT NULL,
  firma_base64 TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.ajuste_inventario_lineas (
  id BIGSERIAL PRIMARY KEY,
  ajuste_id BIGINT NOT NULL REFERENCES public.ajustes_inventario(id) ON DELETE CASCADE,
  producto_id BIGINT NOT NULL REFERENCES public.productos(id),
  stock_teorico NUMERIC NOT NULL,
  stock_contado NUMERIC NOT NULL,
  diferencia NUMERIC NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ajustes_inventario_created_at
  ON public.ajustes_inventario (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ajuste_inventario_lineas_ajuste_id
  ON public.ajuste_inventario_lineas (ajuste_id);

-- 2. Funciones auxiliares de autorización
CREATE OR REPLACE FUNCTION public.es_admin_roal()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.perfiles
    WHERE id = auth.uid()
      AND rol = 'admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.es_staff_roal()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.perfiles
    WHERE id = auth.uid()
      AND rol IN ('admin', 'almacenista')
  );
$$;

-- 3. Permisos de tabla y RLS para Ajustes de Inventario (solo admin)
GRANT SELECT, INSERT ON public.ajustes_inventario TO authenticated, service_role;
GRANT SELECT, INSERT ON public.ajuste_inventario_lineas TO authenticated, service_role;
GRANT USAGE, SELECT ON SEQUENCE public.ajustes_inventario_id_seq TO authenticated, service_role;
GRANT USAGE, SELECT ON SEQUENCE public.ajuste_inventario_lineas_id_seq TO authenticated, service_role;

ALTER TABLE public.ajustes_inventario ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ajuste_inventario_lineas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ajustes_select_admin" ON public.ajustes_inventario;
CREATE POLICY "ajustes_select_admin"
  ON public.ajustes_inventario
  FOR SELECT
  TO authenticated
  USING (public.es_admin_roal());

DROP POLICY IF EXISTS "ajustes_insert_admin" ON public.ajustes_inventario;
CREATE POLICY "ajustes_insert_admin"
  ON public.ajustes_inventario
  FOR INSERT
  TO authenticated
  WITH CHECK (public.es_admin_roal());

DROP POLICY IF EXISTS "ajuste_lineas_select_admin" ON public.ajuste_inventario_lineas;
CREATE POLICY "ajuste_lineas_select_admin"
  ON public.ajuste_inventario_lineas
  FOR SELECT
  TO authenticated
  USING (public.es_admin_roal());

DROP POLICY IF EXISTS "ajuste_lineas_insert_admin" ON public.ajuste_inventario_lineas;
CREATE POLICY "ajuste_lineas_insert_admin"
  ON public.ajuste_inventario_lineas
  FOR INSERT
  TO authenticated
  WITH CHECK (public.es_admin_roal());

-- 4. Refuerzo de RLS y protección de columnas sensibles en productos
ALTER TABLE public.productos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "productos_select_autenticados" ON public.productos;
CREATE POLICY "productos_select_autenticados"
  ON public.productos
  FOR SELECT
  TO authenticated
  USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "productos_insert_staff" ON public.productos;
CREATE POLICY "productos_insert_staff"
  ON public.productos
  FOR INSERT
  TO authenticated
  WITH CHECK (public.es_staff_roal());

DROP POLICY IF EXISTS "productos_update_staff" ON public.productos;
CREATE POLICY "productos_update_staff"
  ON public.productos
  FOR UPDATE
  TO authenticated
  USING (public.es_staff_roal())
  WITH CHECK (public.es_staff_roal());

DROP POLICY IF EXISTS "productos_delete_admin" ON public.productos;
CREATE POLICY "productos_delete_admin"
  ON public.productos
  FOR DELETE
  TO authenticated
  USING (public.es_admin_roal());

-- Trigger a nivel de motor para proteger costos/precios y garantizar que stock_actual
-- solo cambie mediante Recepciones/Entregas o Ajustes de Inventario (RPC autorizado)
CREATE OR REPLACE FUNCTION public.proteger_campos_sensibles_producto()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Solo los RPCs autorizados (aplicar_movimiento_stock_roal / registrar_ajuste_inventario)
  -- o procesos sin sesión (service role) pueden alterar stock_actual directamente
  IF auth.uid() IS NULL
     OR current_setting('app.movimiento_autorizado', true) = 'true' THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.stock_actual := 0;
    IF NOT public.es_admin_roal() THEN
      NEW.costo := 0;
      NEW.precio_est33 := 0;
      NEW.precio_otros := 0;
      NEW.precio_venta := 0;
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.stock_actual IS DISTINCT FROM OLD.stock_actual THEN
      RAISE EXCEPTION 'El stock no se puede modificar directamente desde Productos. Usa Recepciones o Ajuste de Inventario.';
    END IF;

    IF NOT public.es_admin_roal() AND (
       NEW.costo IS DISTINCT FROM OLD.costo
       OR NEW.precio_est33 IS DISTINCT FROM OLD.precio_est33
       OR NEW.precio_otros IS DISTINCT FROM OLD.precio_otros
       OR NEW.precio_venta IS DISTINCT FROM OLD.precio_venta
    ) THEN
      RAISE EXCEPTION 'Permiso denegado: solo un administrador puede modificar costos o precios.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_proteger_campos_sensibles_producto ON public.productos;
CREATE TRIGGER trg_proteger_campos_sensibles_producto
  BEFORE INSERT OR UPDATE ON public.productos
  FOR EACH ROW
  EXECUTE FUNCTION public.proteger_campos_sensibles_producto();

-- RPC para que admin o almacenista validen movimientos de stock exclusivamente al validar transferencias
CREATE OR REPLACE FUNCTION public.aplicar_movimiento_stock_roal(
  p_tipo TEXT,
  p_items JSONB
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_item JSONB;
  v_prod RECORD;
  v_cantidad NUMERIC;
  v_costo NUMERIC;
  v_nuevo_stock NUMERIC;
BEGIN
  IF auth.uid() IS NULL OR NOT public.es_staff_roal() THEN
    RAISE EXCEPTION 'Permiso denegado para mover inventario.';
  END IF;

  IF p_tipo NOT IN ('ENTRADA', 'SALIDA') THEN
    RAISE EXCEPTION 'Tipo de movimiento inválido: %', p_tipo;
  END IF;

  PERFORM set_config('app.movimiento_autorizado', 'true', true);

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_cantidad := COALESCE((v_item->>'cantidad')::NUMERIC, 0);
    v_costo := (v_item->>'costo_unitario')::NUMERIC;

    SELECT id, nombre, unidad_medida, stock_actual
    INTO v_prod
    FROM public.productos
    WHERE id = (v_item->>'producto_id')::BIGINT
    FOR UPDATE;

    IF NOT FOUND THEN
      CONTINUE;
    END IF;

    IF p_tipo = 'SALIDA' AND COALESCE(v_prod.stock_actual, 0) < v_cantidad THEN
      RAISE EXCEPTION 'Stock insuficiente para "%". Disponible: % %, intentando entregar: %.',
        v_prod.nombre, COALESCE(v_prod.stock_actual, 0), COALESCE(v_prod.unidad_medida, 'pza'), v_cantidad;
    END IF;

    v_nuevo_stock := ROUND(
      COALESCE(v_prod.stock_actual, 0) + CASE WHEN p_tipo = 'ENTRADA' THEN v_cantidad ELSE -v_cantidad END,
      4
    );

    IF p_tipo = 'ENTRADA' AND v_costo IS NOT NULL AND v_costo > 0 THEN
      UPDATE public.productos
      SET stock_actual = v_nuevo_stock, costo = v_costo
      WHERE id = v_prod.id;
    ELSE
      UPDATE public.productos
      SET stock_actual = v_nuevo_stock
      WHERE id = v_prod.id;
    END IF;
  END LOOP;
END;
$$;

GRANT EXECUTE ON FUNCTION public.aplicar_movimiento_stock_roal(TEXT, JSONB) TO authenticated;

-- 5. RPC Transaccional para Registrar Ajuste de Inventario (solo admin)
CREATE OR REPLACE FUNCTION public.registrar_ajuste_inventario(
  p_motivo TEXT,
  p_notas TEXT,
  p_firma_base64 TEXT,
  p_lineas JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID;
  v_perfil RECORD;
  v_ajuste_id BIGINT;
  v_folio TEXT;
  v_seq BIGINT;
  v_item JSONB;
  v_prod RECORD;
  v_stock_teorico NUMERIC;
  v_stock_contado NUMERIC;
  v_diferencia NUMERIC;
  v_lineas_count INT := 0;
  v_in_id BIGINT := NULL;
  v_out_id BIGINT := NULL;
  v_inv_folio TEXT;
  v_inv_seq BIGINT;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Sesión no autenticada.';
  END IF;

  SELECT id, nombre, email, rol
  INTO v_perfil
  FROM public.perfiles
  WHERE id = v_user_id;

  IF NOT FOUND OR v_perfil.rol <> 'admin' THEN
    RAISE EXCEPTION 'Permiso denegado: solo un administrador puede aplicar ajustes de inventario.';
  END IF;

  IF COALESCE(TRIM(p_motivo), '') = '' THEN
    RAISE EXCEPTION 'Debes especificar el motivo del ajuste.';
  END IF;

  IF COALESCE(TRIM(p_firma_base64), '') = '' THEN
    RAISE EXCEPTION 'La firma digital del administrador es obligatoria.';
  END IF;

  IF p_lineas IS NULL OR jsonb_typeof(p_lineas) <> 'array' OR jsonb_array_length(p_lineas) = 0 THEN
    RAISE EXCEPTION 'Debes incluir al menos un producto para ajustar.';
  END IF;

  PERFORM set_config('app.movimiento_autorizado', 'true', true);

  -- Generar folio consecutivo WH/ADJ/0001
  SELECT COALESCE(MAX(id), 0) + 1 INTO v_seq FROM public.ajustes_inventario;
  v_folio := 'WH/ADJ/' || LPAD(v_seq::TEXT, 4, '0');

  INSERT INTO public.ajustes_inventario (
    folio,
    motivo,
    notas,
    usuario_id,
    usuario_nombre,
    usuario_email,
    firma_base64,
    created_at
  )
  VALUES (
    v_folio,
    TRIM(p_motivo),
    COALESCE(TRIM(p_notas), ''),
    v_user_id,
    COALESCE(NULLIF(TRIM(v_perfil.nombre), ''), v_perfil.email),
    v_perfil.email,
    p_firma_base64,
    NOW()
  )
  RETURNING id INTO v_ajuste_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_lineas)
  LOOP
    SELECT id, stock_actual, costo
    INTO v_prod
    FROM public.productos
    WHERE id = (v_item->>'producto_id')::BIGINT
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Producto no encontrado (ID %).', v_item->>'producto_id';
    END IF;

    v_stock_teorico := COALESCE(v_prod.stock_actual, 0);
    v_stock_contado := COALESCE((v_item->>'stock_contado')::NUMERIC, v_stock_teorico);

    IF v_stock_contado < 0 THEN
      RAISE EXCEPTION 'El stock contado no puede ser negativo (producto ID %).', v_prod.id;
    END IF;

    v_diferencia := ROUND(v_stock_contado - v_stock_teorico, 4);

    IF v_diferencia = 0 THEN
      CONTINUE;
    END IF;

    INSERT INTO public.ajuste_inventario_lineas (
      ajuste_id,
      producto_id,
      stock_teorico,
      stock_contado,
      diferencia
    )
    VALUES (
      v_ajuste_id,
      v_prod.id,
      v_stock_teorico,
      v_stock_contado,
      v_diferencia
    );

    -- Actualizar existencia real del producto
    UPDATE public.productos
    SET stock_actual = v_stock_contado
    WHERE id = v_prod.id;

    -- Trazabilidad en transferencias / transferencia_lineas con folio WH/INV/... y estado Hecho
    IF v_diferencia > 0 THEN
      IF v_in_id IS NULL THEN
        SELECT COALESCE(COUNT(*), 0) + 1
        INTO v_inv_seq
        FROM public.transferencias
        WHERE folio LIKE 'WH/INV/%';

        v_inv_folio := 'WH/INV/' || LPAD(v_inv_seq::TEXT, 5, '0');

        INSERT INTO public.transferencias (
          folio,
          tipo,
          tipo_cliente,
          contacto,
          telefono_contacto,
          fecha_programada,
          documento_origen,
          estado,
          nota,
          usuario_id,
          usuario_email,
          firma_entrega_nombre,
          firma_entrega_data,
          firma_recibe_nombre,
          firma_recibe_data
        )
        VALUES (
          v_inv_folio,
          'ENTRADA',
          'ESTACION_33',
          'Ajuste de inventario (' || TRIM(p_motivo) || ')',
          '',
          NOW(),
          v_folio,
          'Hecho',
          COALESCE(TRIM(p_notas), ''),
          v_user_id,
          v_perfil.email,
          COALESCE(NULLIF(TRIM(v_perfil.nombre), ''), v_perfil.email),
          p_firma_base64,
          COALESCE(NULLIF(TRIM(v_perfil.nombre), ''), v_perfil.email),
          p_firma_base64
        )
        RETURNING id INTO v_in_id;
      END IF;

      INSERT INTO public.transferencia_lineas (
        transferencia_id,
        producto_id,
        demanda,
        cantidad_real,
        costo_unitario,
        precio_unitario
      )
      VALUES (
        v_in_id,
        v_prod.id,
        v_diferencia,
        v_diferencia,
        COALESCE(v_prod.costo, 0),
        0
      );
    ELSE
      IF v_out_id IS NULL THEN
        SELECT COALESCE(COUNT(*), 0) + 1
        INTO v_inv_seq
        FROM public.transferencias
        WHERE folio LIKE 'WH/INV/%';

        v_inv_folio := 'WH/INV/' || LPAD(v_inv_seq::TEXT, 5, '0');

        INSERT INTO public.transferencias (
          folio,
          tipo,
          tipo_cliente,
          contacto,
          telefono_contacto,
          fecha_programada,
          documento_origen,
          estado,
          nota,
          usuario_id,
          usuario_email,
          firma_entrega_nombre,
          firma_entrega_data,
          firma_recibe_nombre,
          firma_recibe_data
        )
        VALUES (
          v_inv_folio,
          'SALIDA',
          'ESTACION_33',
          'Ajuste de inventario (' || TRIM(p_motivo) || ')',
          '',
          NOW(),
          v_folio,
          'Hecho',
          COALESCE(TRIM(p_notas), ''),
          v_user_id,
          v_perfil.email,
          COALESCE(NULLIF(TRIM(v_perfil.nombre), ''), v_perfil.email),
          p_firma_base64,
          COALESCE(NULLIF(TRIM(v_perfil.nombre), ''), v_perfil.email),
          p_firma_base64
        )
        RETURNING id INTO v_out_id;
      END IF;

      INSERT INTO public.transferencia_lineas (
        transferencia_id,
        producto_id,
        demanda,
        cantidad_real,
        costo_unitario,
        precio_unitario
      )
      VALUES (
        v_out_id,
        v_prod.id,
        ABS(v_diferencia),
        ABS(v_diferencia),
        COALESCE(v_prod.costo, 0),
        0
      );
    END IF;

    v_lineas_count := v_lineas_count + 1;
  END LOOP;

  IF v_lineas_count = 0 THEN
    RAISE EXCEPTION 'No hubo diferencias entre el stock en sistema y el conteo ingresado.';
  END IF;

  RETURN jsonb_build_object(
    'id', v_ajuste_id,
    'folio', v_folio,
    'total_lineas', v_lineas_count
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.registrar_ajuste_inventario(TEXT, TEXT, TEXT, JSONB) TO authenticated;

-- 6. RLS en transferencias y transferencia_lineas (estacion33/comprador solo ven sus propios pedidos)
ALTER TABLE public.transferencias ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transferencia_lineas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "transferencias_select_por_rol" ON public.transferencias;
CREATE POLICY "transferencias_select_por_rol"
  ON public.transferencias
  FOR SELECT
  TO authenticated
  USING (public.es_staff_roal() OR usuario_id = auth.uid());

DROP POLICY IF EXISTS "transferencias_insert_por_rol" ON public.transferencias;
CREATE POLICY "transferencias_insert_por_rol"
  ON public.transferencias
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.es_staff_roal()
    OR (auth.uid() IS NOT NULL AND usuario_id = auth.uid() AND tipo = 'SALIDA')
  );

DROP POLICY IF EXISTS "transferencias_update_staff" ON public.transferencias;
CREATE POLICY "transferencias_update_staff"
  ON public.transferencias
  FOR UPDATE
  TO authenticated
  USING (public.es_staff_roal())
  WITH CHECK (public.es_staff_roal());

DROP POLICY IF EXISTS "transferencias_delete_admin" ON public.transferencias;
CREATE POLICY "transferencias_delete_admin"
  ON public.transferencias
  FOR DELETE
  TO authenticated
  USING (public.es_admin_roal());

DROP POLICY IF EXISTS "transferencia_lineas_select_por_rol" ON public.transferencia_lineas;
CREATE POLICY "transferencia_lineas_select_por_rol"
  ON public.transferencia_lineas
  FOR SELECT
  TO authenticated
  USING (
    public.es_staff_roal()
    OR EXISTS (
      SELECT 1 FROM public.transferencias t
      WHERE t.id = transferencia_id AND t.usuario_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "transferencia_lineas_insert_por_rol" ON public.transferencia_lineas;
CREATE POLICY "transferencia_lineas_insert_por_rol"
  ON public.transferencia_lineas
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.es_staff_roal()
    OR EXISTS (
      SELECT 1 FROM public.transferencias t
      WHERE t.id = transferencia_id AND t.usuario_id = auth.uid() AND t.tipo = 'SALIDA'
    )
  );

DROP POLICY IF EXISTS "transferencia_lineas_update_staff" ON public.transferencia_lineas;
CREATE POLICY "transferencia_lineas_update_staff"
  ON public.transferencia_lineas
  FOR UPDATE
  TO authenticated
  USING (public.es_staff_roal())
  WITH CHECK (public.es_staff_roal());

DROP POLICY IF EXISTS "transferencia_lineas_delete_staff" ON public.transferencia_lineas;
CREATE POLICY "transferencia_lineas_delete_staff"
  ON public.transferencia_lineas
  FOR DELETE
  TO authenticated
  USING (public.es_staff_roal());

-- RPC para generar folio único sin exponer conteos ni registros de otros usuarios
CREATE OR REPLACE FUNCTION public.siguiente_folio_transferencia(p_tipo TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prefijo TEXT;
  v_count BIGINT;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sesión no autenticada.';
  END IF;

  v_prefijo := CASE WHEN p_tipo = 'ENTRADA' THEN 'WH/IN/' ELSE 'WH/OUT/' END;
  SELECT COALESCE(COUNT(*), 0) + 1
  INTO v_count
  FROM public.transferencias
  WHERE tipo = p_tipo;

  RETURN v_prefijo || LPAD(v_count::TEXT, 5, '0');
END;
$$;

GRANT EXECUTE ON FUNCTION public.siguiente_folio_transferencia(TEXT) TO authenticated;

-- Recargar caché de esquema de PostgREST
NOTIFY pgrst, 'reload schema';
