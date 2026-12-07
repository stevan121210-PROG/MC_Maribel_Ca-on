# MC Maribel Cañón

Sitio corporativo estático en Vercel, con funciones para administración. MongoDB almacena únicamente las cuentas de administrador; las promociones y novedades se guardan en un Blob privado de Vercel.

## Preparar los servicios

1. Crea una base de datos en MongoDB Atlas y un usuario con permisos de lectura y escritura solo en esa base.
2. Crea un almacén **Private Blob** en el proyecto de Vercel y conéctalo al proyecto. Vercel configura la autenticación OIDC para las funciones.
3. En **Vercel → Project Settings → Environment Variables**, configura:
   - `MONGODB_URI`: cadena de conexión de Atlas.
   - `MONGODB_DB`: nombre de la base de datos.
   - `ADMIN_SESSION_SECRET`: secreto aleatorio de al menos 32 caracteres.
   - `ADMIN_SETUP_KEY`: clave temporal de al menos 16 caracteres para crear la primera cuenta.
4. En Atlas, permite la conexión desde el proyecto Vercel mediante una opción de red compatible con tu plan. No publiques la cadena de conexión ni la incluyas en el código.

Puedes generar un secreto desde PowerShell con:

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

Usa una clave distinta para `ADMIN_SETUP_KEY`. Configúrala como variable de entorno, no en el frontend.

## Desarrollo local

Se requiere Node.js 20.19 o posterior. Instala dependencias y vincula la carpeta al proyecto de Vercel:

```powershell
npm.cmd install
npx.cmd vercel login
npx.cmd vercel link
npx.cmd vercel env pull .env.local
npx.cmd vercel dev
```

Abre `http://localhost:3000`. El panel independiente está en `http://localhost:3000/admin`; la portada no enlaza al panel. La primera visita al panel permite crear una cuenta usando `ADMIN_SETUP_KEY`. Después, elimina esa variable de entorno en Vercel.

## Publicar

Configura las variables anteriores en los entornos **Production** y **Preview**, y despliega el proyecto desde Vercel o con:

```powershell
npx.cmd vercel --prod
```

Las publicaciones activas aparecen en la sección **Lo nuevo en MC**. El Blob es privado y la función pública solo entrega el contenido de los eventos. Las contraseñas se guardan como hashes; la sesión usa una cookie firmada, HTTP-only y de duración limitada.

Para producción, configura también protección contra intentos repetidos de inicio de sesión mediante Vercel Firewall. El límite en memoria de las funciones es una protección adicional de mejor esfuerzo, no un limitador distribuido.
