# Century 21 Aura

Extrae tus propiedades de **21Online** (https://21online.century21.pe), las guarda en **Supabase** y las muestra en el **dashboard**: **https://century-21-aura.vercel.app/**. Funciona en computadora y en celular.

```
21Online ──(script Tampermonkey / marcador)──► Supabase (tabla propiedades) ──► Dashboard Vercel
```

| Carpeta | Contenido |
|---|---|
| `tampermonkey/c21-aura-loader.user.js` | **Cargador**: se instala una vez y trae siempre la última versión desde GitHub |
| `tampermonkey/c21-aura.user.js` | Extractor: acelera 21Online y extrae las propiedades |
| `tampermonkey/bookmarklet.txt` | Marcador para celulares sin Tampermonkey |
| `supabase/schema.sql` | Tabla `propiedades` + seguridad (RLS) |
| `dashboard/` | Dashboard estático (HTML + JS, sin dependencias) |
| `vercel.json` | Configuración de despliegue en Vercel |

## 1. Crear la tabla en Supabase (una sola vez)
1. Entra a Supabase → tu proyecto → **SQL Editor** → **New query**.
2. Pega el contenido de `supabase/schema.sql` y pulsa **Run**.

## 2. Publicar el dashboard en Vercel
1. En https://vercel.com → **Add New… → Project** → importa este repositorio de GitHub.
2. Deja todo por defecto (Vercel lee `vercel.json`) y pulsa **Deploy**.
3. Publicado en:
   - Dashboard: https://century-21-aura.vercel.app/
   - Cargador: https://century-21-aura.vercel.app/c21-aura-loader.user.js
   - Extractor: https://century-21-aura.vercel.app/c21-aura.user.js

   Cada cambio que se sube a GitHub se publica solo en Vercel, y de ahí lo toma el cargador.

## 3. Instalar el extractor (con auto-actualización)
Usa el **cargador**: se instala una sola vez y cada vez que abres 21Online toma la última versión del extractor. No hace falta reinstalar cuando haya cambios.

**Computadora:** instala la extensión [Tampermonkey](https://www.tampermonkey.net/) y abre
**https://century-21-aura.vercel.app/c21-aura-loader.user.js** → **Instalar**.

> Instala **solo el cargador** (`c21-aura-loader.user.js`), no a la vez `c21-aura.user.js`, para que el extractor no se ejecute dos veces.

Cómo funciona el cargador:
- Ejecuta al instante la copia guardada del extractor (rápido, y funciona aunque GitHub no responda).
- Cada 5 minutos como máximo consulta GitHub; si hay versión nueva, la guarda y avisa «recarga la página».
- Fuentes en orden (`SOURCES`): tu Vercel → GitHub `main` → GitHub rama de trabajo. Si Vercel no responde, usa GitHub.

**Celular:**
- **Android:** Firefox, Edge o Kiwi + Tampermonkey (mismo cargador). Chrome Android no admite extensiones → usa el marcador.
- **iPhone/iPad:** Safari + app *Userscripts* o Tampermonkey, o el marcador.
- **Marcador (cualquier navegador):** copia el contenido de `tampermonkey/bookmarklet.txt` (o pulsa **Copiar marcador** en el dashboard), crea un marcador con ese texto como URL y llámalo `C21Aura`. Dentro de 21Online escribe «C21Aura» en la barra de direcciones y tócalo. También descarga la última versión desde GitHub cada vez.

## 4. Uso diario
- **🔑 Una sola llave** en la cabecera de 21Online (escritorio y celular): con un clic **envía lo pendiente a Supabase y abre tu dashboard** (https://century-21-aura.vercel.app/).
- El script **solo captura las propiedades de Noelia Cuellar** (asesora en «Asesor Exc.» / «nombreAsesor»). Ignora clientes, desarrollos y pipelines, y **nunca guarda datos personales** (emails, teléfonos, compradores, vendedores).
- Captura y envío automáticos mientras navegas por 21Online (modo rápido: hasta 200 filas por página).
- Herramientas avanzadas (recorrer todas las páginas, CSV, configuración): atajo **Alt+K** en computadora.

### Dashboard
- Muestra **solo tus propiedades** (`owner` en `dashboard/config.js`).
- **Ingresaron hoy**: resumen arriba con cuántas propiedades ingresaron hoy (venta/alquiler, valor en US$ y S/) y la lista con hora. Si hoy no hubo, muestra las últimas ingresadas.
- «Ingresó hoy» = su fecha de publicación en 21Online es hoy, o llegó hoy por primera vez al dashboard.

### Buscador de requerimientos
- Arriba del dashboard: **🔎 Buscar requerimiento**. Pega el pedido tal cual (ej. «casa en alquiler de 5-6 habitaciones, con cochera, presupuesto 4mil a 4500 soles. Zonas Los Olivos, SMP, San Miguel o aledañas») y pulsa **Leer pedido**: llena operación, tipo, habitaciones, cochera, presupuesto y zonas (entiende SMP, SJL, SJM, VMT, «aledañas»…).
- Busca en el **inventario** (propiedades de otros asesores / inventario compartido que el extractor ve en 21Online, sin datos personales) y en tus propiedades.
- Resultados en dos grupos: **Cumplen todo** y **Posibles** (cuando el listado no trae habitaciones/cochera/precio, se marcan «? verificar»). Si la moneda es distinta convierte con `tipoCambio` de `dashboard/config.js`.
- Requiere ejecutar una vez `supabase/inventario.sql` (crea la tabla `inventario`).
- Para llenarlo: abre el inventario compartido en 21Online con el extractor activo (Tampermonkey o el marcador en el celular) y recorre las páginas.

### Limpieza (una vez)
Las versiones anteriores guardaron también clientes y propiedades de otros asesores. Ejecuta `supabase/limpieza.sql` en Supabase → SQL Editor para dejar solo tus propiedades y borrar datos personales.

### Fondo verde
El script pinta el fondo de 21Online de verde (`#cfe8d8`); tarjetas y tablas siguen en blanco. En **⚙ Configuración** puedes elegir otro tono con el selector de color, desactivarlo, o volver con **Verde original**.

### Versión y actualizaciones
- La versión se ve al pasar el mouse por la llave y en el menú lateral («Mi dashboard v1.7.0»).
- Cada 15 minutos consulta `https://century-21-aura.vercel.app/version.json`; si hay versión nueva la **descarga sola** y se aplica en la siguiente página de 21Online que abras.
- Para publicar una versión nueva: sube `@version` y `const VERSION` en `tampermonkey/c21-aura.user.js` (el build de Vercel falla si no coinciden).

**Modo rápido** = pide hasta 200 filas por página a 21Online en lugar de 10, quita animaciones y el telón de carga, y hace las tablas desplazables en pantallas pequeñas.

## Seguridad
La clave *anon* de Supabase es pública por diseño (va dentro del script y del dashboard). Con las políticas de `schema.sql`, quien tenga la clave puede **leer, insertar y actualizar** (no borrar) la tabla. Como este repositorio es público, si tus datos son sensibles conviene hacer el repositorio privado y/o cambiar a un acceso con login de Supabase.

## Notas técnicas
- El script reconoce campos en español e inglés (precio, distrito, dormitorios, área, etc.), entiende `US$ 250.000`, `S/ 4,500`, `95,5 m²` y guarda todo el dato original en la columna `raw` (jsonb), para no perder nada aunque 21Online use nombres distintos.
- Consola del navegador: `C21Aura.items()`, `C21Aura.scan()`, `C21Aura.send()`.
