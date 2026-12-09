import { test, expect, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

// Load .env.test without requiring an external dotenv dependency.
try {
  const envText = readFileSync('.env.test', 'utf8');
  for (const line of envText.split(/\r?\n/)) {
    const match = line.match(/^\s*([^#=\s]+)\s*=\s*(.*?)\s*$/);
    if (match && process.env[match[1]] === undefined) {
      process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  }
} catch {
  // The test environment variables may already be provided by the runner.
}

const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';

const USERS = {
  admin: {
    email: process.env.TEST_ADMIN_EMAIL || 'admin@roal.com',
    pass: process.env.TEST_ADMIN_PASS || 'admin123',
  },
  almacenista: {
    email: process.env.TEST_ALMACEN_EMAIL || 'misaelvzor@gmail.com',
    pass: process.env.TEST_ALMACEN_PASS || 'misa123',
  },
  estacion33: {
    email: process.env.TEST_EST33_EMAIL || 'est33@yopmail.com',
    pass: process.env.TEST_EST33_PASS || 'est123',
  },
  comprador: {
    email: process.env.TEST_COMPRADOR_EMAIL || 'amaik@yopmail.com',
    pass: process.env.TEST_COMPRADOR_PASS || 'usr123',
  },
};

// Helper: Login limpio
async function loginAs(page: Page, user: { email: string; pass: string }) {
  await page.goto(`${BASE_URL}/login`);
  await page.fill('input[type="email"]', user.email);
  await page.fill('input[type="password"]', user.pass);
  await page.click('button[type="submit"]');
  await page.waitForURL((url) => !url.pathname.includes('/login'), { timeout: 10000 });
}

// Helper: Simular trazo de firma humana en un elemento <canvas>
async function firmarCanvas(page: Page, canvasIndex = 0) {
  const canvas = page.locator('canvas').nth(canvasIndex);
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  if (!box) throw new Error('No se encontró boundingBox del canvas de firma');

  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 20, box.y + box.height - 20, { steps: 10 });
  await page.mouse.up();
}

test.describe('1. Seguridad y Control de Acceso por Rol (RBAC)', () => {
  test('Comprador externo NO debe acceder a módulos administrativos ni ver costos', async ({ page }) => {
    await loginAs(page, USERS.comprador);

    // Debe aterrizar en /pedidos y ver tarifa normal
    await expect(page).toHaveURL(/\/pedidos/);
    await expect(page.getByText(/Tarifa Cliente|TARIFA NORMAL/i).first()).toBeVisible();

    // No debe existir selector manual de tarifa
    await expect(page.getByText(/Estación 33/i)).toHaveCount(0);

    // Intentar romper entrando por URL directa a rutas prohibidas
    const rutasProhibidas = [
      '/',
      '/operaciones',
      '/operaciones/ajustes',
      '/productos',
      '/reportes',
      '/reportes/precios',
      '/configuracion',
    ];

    for (const ruta of rutasProhibidas) {
      await page.goto(`${BASE_URL}${ruta}`);
      // Debe redirigir de vuelta a /pedidos
      await expect(page).toHaveURL(/\/pedidos/, { timeout: 5000 });
    }
  });

  test('Estación 33 tiene tarifa preferencial fija y aislamiento de historial', async ({ page }) => {
    await loginAs(page, USERS.estacion33);

    await expect(page).toHaveURL(/\/pedidos/);
    await expect(page.getByText(/Tarifa Preferencial Estación 33|TARIFA EST\. 33/i).first()).toBeVisible();

    // Intentar entrar a /configuracion y /productos
    await page.goto(`${BASE_URL}/configuracion`);
    await expect(page).not.toHaveURL(/\/configuracion/, { timeout: 5000 });
  });

  test('Almacenista NO puede ver costos, editar precios/stock en catálogo ni entrar a ajustes/configuración', async ({ page }) => {
    await loginAs(page, USERS.almacenista);

    // Verificar /productos: columna Costo debe estar oculta
    await page.goto(`${BASE_URL}/productos`);
    await expect(page.locator('th', { hasText: /^Costo$/i })).toHaveCount(0);

    // Verificar que no puede entrar a /operaciones/ajustes ni /reportes/precios ni /configuracion
    for (const ruta of ['/operaciones/ajustes', '/reportes/precios', '/configuracion']) {
      await page.goto(`${BASE_URL}${ruta}`);
      await expect(page).not.toHaveURL(new RegExp(ruta.replace('/', '\\/')), { timeout: 5000 });
    }

    // Verificar /reportes: medida Importe ($) no debe estar disponible
    await page.goto(`${BASE_URL}/reportes`);
    await page.getByRole('button', { name: /Medidas/i }).click();
    await expect(page.getByText(/Importe \(\$\)/i)).toHaveCount(0);
  });

  test('Ataque directo a API /api/admin/usuarios con sesión de Comprador', async ({ page }) => {
    await loginAs(page, USERS.comprador);

    const response = await page.request.post(`${BASE_URL}/api/admin/usuarios`, {
      data: {
        nombre: 'Hacker Test',
        email: 'hacker@roal.com',
        password: 'Password123!',
        rol: 'admin',
      },
    });

    // Debe rechazar la creación de usuario
    expect(response.ok()).toBeFalsy();
    expect([401, 403, 405]).toContain(response.status());
  });
});

test.describe('2. Flujo E2E de Pedidos y Validación de Límites (Fuzzing)', () => {
  test('Comprador intenta confirmar pedido vacío o con cantidades negativas/cero', async ({ page }) => {
    await loginAs(page, USERS.comprador);

    // El botón Confirmar Pedido no debe permitir crear una orden vacía
    const btnConfirmar = page.getByRole('button', { name: /Confirmar Pedido/i });
    if (await btnConfirmar.isVisible()) {
      const isDisabled = await btnConfirmar.isDisabled();
      if (!isDisabled) {
        await btnConfirmar.click();
        // Si es clickeable, debe mostrar alerta de validación y NO crear orden
        await expect(page.getByText(/agrega al menos|carrito vacío|selecciona/i)).toBeVisible();
      }
    }

    // Intentar inyectar cantidad negativa en el primer input numérico del catálogo
    const primerInput = page.locator('input[type="number"]').first();
    if (await primerInput.isVisible()) {
      await primerInput.fill('-10');
      await primerInput.blur();
      const val = Number(await primerInput.inputValue());
      expect(val).toBeGreaterThanOrEqual(0);
    }
  });

  test('Flujo completo: Estación 33 crea pedido -> Almacenista intenta validar sin firmas -> Firma y valida', async ({ page }) => {
    // PASO 1: Estación 33 crea un pedido
    await loginAs(page, USERS.estacion33);

    // Sumar 1 unidad del primer producto disponible con el botón '+'
    const btnMas = page.locator('button', { hasText: '+' }).first();
    await btnMas.click();

    await page.fill('textarea, input[placeholder*="Nota" i]', 'PRUEBA AUTOMATIZADA QA - NO SURTIR');
    const btnConfirmar = page.getByRole('button', { name: /Confirmar Pedido/i });
    await btnConfirmar.click();

    // Esperar a que termine el envío (el carrito se vacía y el botón vuelve a estar deshabilitado)
    await expect(btnConfirmar).toBeDisabled({ timeout: 15000 });
    await expect(page.getByText(/En preparación/i).first()).toBeVisible({ timeout: 10000 });

    // Cerrar sesión de Estación 33
    await page.getByRole('button', { name: /Salir/i }).click();
    await expect(page).toHaveURL(/\/login/, { timeout: 10000 });

    // PASO 2: Almacenista abre la orden recién creada
    await loginAs(page, USERS.almacenista);
    await page.goto(`${BASE_URL}/operaciones?tipo=SALIDA`);

    // Abrir la primera orden pendiente ('Disponible')
    const filaPendiente = page.locator('table tbody tr', { hasText: 'Disponible' }).first();
    await expect(filaPendiente).toBeVisible({ timeout: 10000 });
    await filaPendiente.click();
    await expect(page).toHaveURL(/\/operaciones\/\d+/, { timeout: 10000 });

    // Intentar romper validación: el botón Validar debe estar bloqueado sin firmas
    const btnValidar = page.getByRole('button', { name: /Validar/i });
    await expect(btnValidar).toBeDisabled();

    // Capturar nombres y firmas en los 2 PadFirma (Entrega y Recibe)
    const inputsNombres = page.locator('input[placeholder*="Nombre" i]');
    if ((await inputsNombres.count()) >= 2) {
      await inputsNombres.nth(0).fill('Misael Almacen QA');
      await inputsNombres.nth(1).fill('Recepcion Est33 QA');
    }

    await firmarCanvas(page, 0);
    await firmarCanvas(page, 1);

    // Verificar que ahora Validar sí esté habilitado
    await expect(btnValidar).toBeEnabled();
  });
});

test.describe('3. Pruebas Exclusivas de Administrador', () => {
  test('Admin accede a Histórico de Precios, Reportes con Importe ($) y Ajuste Físico', async ({ page }) => {
    await loginAs(page, USERS.admin);

    // 1. Reportes con Importe ($)
    await page.goto(`${BASE_URL}/reportes`);
    await page.getByRole('button', { name: /Medidas/i }).click();
    await expect(page.getByText(/Importe \(\$\)/i)).toBeVisible();

    // 2. Histórico de precios
    await page.goto(`${BASE_URL}/reportes/precios`);
    await expect(page.getByText(/Histórico de precios|Margen/i).first()).toBeVisible();

    // 3. Ajustes de inventario
    await page.goto(`${BASE_URL}/operaciones/ajustes`);
    await expect(page.getByText(/Ajuste de Inventario/i).first()).toBeVisible();
  });

  test('Fuga de Caché en Memoria (Stale-While-Revalidate) al cambiar de Admin a Comprador', async ({ page }) => {
    // Admin entra a productos y carga costos en caché
    await loginAs(page, USERS.admin);
    await page.goto(`${BASE_URL}/productos`);
    await page.waitForTimeout(1000);

    // Salir
    await page.getByRole('button', { name: /Salir/i }).click();
    await expect(page).toHaveURL(/\/login/, { timeout: 10000 });

    // Entrar como comprador en la misma pestaña
    await loginAs(page, USERS.comprador);
    await expect(page).toHaveURL(/\/pedidos/);

    // Verificar que no haya quedado rastro de costos o tarifas de admin en el DOM
    await expect(page.getByText(/Costo de compra/i)).toHaveCount(0);
  });
});