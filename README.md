# MC Maribel Cañón

Sitio corporativo y panel administrativo con almacenamiento local en el servidor.

## Iniciar el sitio

Se requiere Node.js 18 o posterior. En PowerShell, desde esta carpeta:

```powershell
node .\server.js
```

Abre `http://localhost:3000`. El panel independiente está en `http://localhost:3000/admin`; no hay un enlace a él desde la página pública.

## Primer acceso administrativo

Antes del primer inicio, define una clave de configuración temporal en PowerShell:

```powershell
$env:ADMIN_SETUP_KEY = "elige-una-clave-larga-y-unica-de-al-menos-16-caracteres"
node .\server.js
```

En `/admin`, usa esa clave para crear la primera cuenta. Las contraseñas se guardan como hashes y no se muestran en el panel. Tras crearla, detén el servidor con `Ctrl+C`, elimina la clave temporal y vuelve a iniciarlo:

```powershell
$env:ADMIN_SETUP_KEY = $null
node .\server.js
```

Los administradores, promociones y novedades se almacenan en `.data/admin-store.json`, excluido del control de versiones. Las publicaciones activas aparecen en la sección de novedades de la página de inicio. Las sesiones duran hasta ocho horas y se cierran al reiniciar el servidor.

El servidor escucha solo en `127.0.0.1` por defecto. Para publicar el sitio en internet hace falta configurar un servidor HTTPS y un entorno de alojamiento apropiado; no expongas este servidor local directamente.
