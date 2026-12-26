# Cambios

Formato de [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/). Mira usa [versionado semántico](https://semver.org/lang/es/).

## 3.0.0 (2026-12-26)

### Antes de actualizar

- Al crear la cuenta de administración hay que escribir el código que aparece en el registro de Mira.
- `JWT_SECRET` y `ENCRYPTION_KEY` de menos de 32 caracteres dejan de usarse. Las credenciales ya guardadas se siguen leyendo; con una `JWT_SECRET` corta hay que volver a iniciar sesión.
- Una automatización ya no puede ejecutarse en un nodo de otro UPS.
- La base de datos se migra a la versión 3. Mira 2.0.0 puede seguir abriéndola.
- Si Mira encuentra una base de datos de 1.x fuera de `DATA_DIR`, no arranca y explica dónde está.

### Añadido

- Interfaz nueva con shadcn/ui. El resumen muestra qué hará Mira durante un corte, y cuándo.
- «Aquí corre Mira»: ese nodo se apaga el último.
- Avisos de las automatizaciones que no harían nada o para las que faltaría batería.
- Configuración → Cuenta: cambiar la contraseña y cerrar las demás sesiones. `reset-password.js` la restablece sin correo.
- Registro de quién cambió qué (`[AUDIT]`).
- `TRUSTED_PROXIES`, y tiempo máximo configurable para los comandos.
- Huella SSH visible al probar y editar un nodo.

### Corregido

- Una sola lectura errónea del UPS ya no apaga equipos: la condición debe mantenerse 10 segundos y en varias lecturas seguidas.
- Las calibraciones de batería no cuentan como corte.
- Un disco lleno ya no impide el apagado ni detiene Mira.
- Un cliente sin sesión ya no puede tumbar Mira al cortar una conexión WebSocket.
- Un nodo solo se da por apagado tras varias comprobaciones seguidas. Un fallo de DNS no cuenta.
- Si ya se ordenó apagar el UPS, los nodos restantes se apagan aunque vuelva la luz.
- Un nodo deshabilitado a mitad del apagado se salva.
- Tras un reinicio en pleno apagado, Mira continúa donde iba.
- Un cambio de hora del equipo no adelanta ni retrasa apagados.
- `qm shutdown 100` y comandos parecidos no se confunden con el apagado del propio nodo.
- Los comandos lentos no se repiten.
- El encendido remoto espera a que el nodo se haya apagado de verdad.
- El panel detecta las conexiones muertas, muestra los errores de carga y se recupera tras una actualización.
- Mínimos y máximos correctos en rangos de más de 24 horas.
- Accesibilidad: títulos por página, foco al cerrar ventanas, aviso del paso a batería y gráficas con descripción.

### Seguridad

- El backend se ejecuta sin privilegios dentro del contenedor.
- Al cambiar la dirección de un equipo o webhook hay que volver a escribir su credencial.
- Las credenciales guardadas nunca vuelven al formulario, y los comandos no viajan en las alertas.
- Al añadir `ENCRYPTION_KEY`, lo ya guardado se vuelve a cifrar.
- Política de contenido (CSP), webhooks sin redirecciones y límite de intentos por cuenta.
- Acciones de GitHub fijadas por SHA e imágenes base por digest.

### Limitación conocida

- Mira no actúa por el aviso `LOWBATT` del UPS. Está explicado en el README.

## 2.0.0 (2026-12-26)

- Apagado por fases con comprobación, reintentos y simulacro.
- Varios UPS, y soporte para NUT además de `apcupsd`.
- Encendido remoto, webhook y ntfy, métricas de Prometheus e historial de un año.
- Credenciales cifradas en la base de datos.
