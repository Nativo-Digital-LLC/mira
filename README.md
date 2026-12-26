# Mira

![Version](https://img.shields.io/badge/version-2.0.0-blue.svg)
![License](https://img.shields.io/badge/license-MIT-green.svg)

Panel web autoalojado que vigila uno o varios UPS (con `apcupsd` o NUT) y apaga tus equipos por SSH, por fases, cuando un corte se alarga.

<div align="center">
  <img src="docs/assets/dashboard.png" alt="Vista del Dashboard Principal" width="800"/>
  <br/>
  <br/>
</div>

## Características

* **Tiempo real:** estado, batería, consumo y voltaje de cada UPS. Si se pierde la comunicación, lo dice y avisa.
* **Apagado por fases:** apaga los nodos en el orden que elijas, comprueba que se apagaron, reintenta si falla y, al final, puede apagar el UPS. Si vuelve la luz, se detiene.
* **Simulacro:** comprueba acceso y permisos de cada nodo sin apagar nada.
* **Encendido remoto:** Wake-on-LAN para los nodos que Mira apagó, cuando la batería se recupera.
* **Alertas:** correo (Resend), push del navegador y webhook o ntfy, con cola y reintentos durante 24 horas.
* **Historial:** detalle por minuto de las últimas 24 horas y promedios por hora durante un año.
* **Integraciones:** `GET /health` y métricas de Prometheus en `GET /metrics`. API descrita en [docs/openapi.yaml](docs/openapi.yaml).

### Galería de la Interfaz

<div align="center">
  <img src="docs/assets/history.png" alt="Gráficas e Historial" width="48%"/> &nbsp;
  <img src="docs/assets/settings.png" alt="Opciones de Configuración" width="48%"/>
</div>

---

## Despliegue con Docker

Necesitas `apcupsd` con su servidor NIS activo (puerto `3551`) o un servidor NUT (puerto `3493`) accesible desde Mira.

```yaml
services:
  mira:
    image: lsantiagond/mira:latest
    ports:
      - "80:80"
    environment:
      - UPS_IP=192.168.1.10
      - PUBLIC_URL=https://mira.tudominio.com
    volumes:
      - ups-data:/app/data
    restart: unless-stopped

volumes:
  ups-data:
```

```bash
docker compose up -d
```

Abre `http://tu-ip` y crea la cuenta de administración.

### Variables de entorno

| Variable | Por defecto | Descripción |
| :--- | :--- | :--- |
| `UPS_IP` | vacía | Host de un `apcupsd`. Opcional: también puedes añadir UPS desde Configuración. |
| `UPS_PORT` | `3551` | Puerto NIS de ese `apcupsd`. |
| `POLL_INTERVAL_MS` | `2000` | Cada cuánto se lee cada UPS. Mínimo `500`. |
| `PUBLIC_URL` | vacía | Dirección con la que abres Mira. Sin ella no se envían correos de recuperación. |
| `ENCRYPTION_KEY` | generada | Clave que cifra las credenciales. Si falta, se crea en `/app/data/secret.key`. |
| `JWT_SECRET` | generada | Clave que firma las sesiones. |
| `METRICS_TOKEN` | vacía | Activa `/metrics`. Prometheus debe enviarla como `Authorization: Bearer`. |
| `SENTRY_DSN` | vacía | Activa el envío de errores del backend a Sentry. |
| `TZ` | `America/Santo_Domingo` | Zona horaria de las alertas. |

### Antes de confiarle un apagado

1. Crea los nodos en Configuración → Automatización. Los números de orden altos se apagan primero.
2. Deja con orden **1** el equipo donde corre Mira: cuando se apaga, Mira también.
3. Añade una automatización «Apagar todos los nodos por fases». Tener nodos no basta.
4. Pulsa **Simular apagado** y corrige lo que falle.
5. Si usas el comando para apagar el UPS, configura en el UPS un retardo de corte mayor que lo que tarda en apagarse el último nodo.

Si Mira pierde la comunicación con el UPS durante un corte, avisa, pero no inicia apagados nuevos porque no conoce el estado real.

### Seguridad

* Las credenciales SSH, las API keys y los tokens se cifran con AES-256-GCM. Quien copie el volumen completo, con `secret.key`, puede descifrarlos. Para separarlos usa `ENCRYPTION_KEY`.
* **Si pierdes la clave, tendrás que escribir de nuevo las credenciales.** Inclúyela en tus copias de seguridad.
* La primera conexión SSH guarda la huella del nodo. Si cambia, Mira se niega a conectar hasta que la olvides desde su fila.
* Usa HTTPS con un proxy inverso. Los navegadores solo permiten notificaciones push con HTTPS.

### Wake-on-LAN en Docker

La señal no sale de la red interna de Docker con la dirección por defecto. Usa `network_mode: host` o escribe en Configuración la dirección de difusión de tu red, por ejemplo `192.168.1.255`, si tu router la permite.

### Actualizar desde 1.x

**Copia antes el volumen `ups-data`.** La base de datos se migra y sus secretos se cifran al arrancar, así que la versión 1.x ya no podrá usarla.

---

## Desarrollo

Requiere Node.js 22.12 o superior.

```bash
git clone https://github.com/Nativo-Digital-LLC/mira.git
```

Backend (copia `.env.example` como `.env`):

```bash
cd backend && npm ci && npm run dev
```

Frontend:

```bash
cd frontend && npm ci && npm run dev
```

Pruebas, con UPS y servidores SSH simulados:

```bash
cd backend && npm test
```

---

## Contribuir

¡Aceptamos Pull Requests! Por favor abre un 'Issue' si notas cualquier posible mejora, o realiza tu PR directamente:

1. Realiza un Fork del proyecto.
2. Crea tu rama de características (`git checkout -b feature/novedadFantastica`).
3. Compromete (Commit) tus cambios (`git commit -m 'Agregar: novedad fantastica'`).
4. Haz push a la rama (`git push origin feature/novedadFantastica`).
5. Abre un PR y espera los checks automáticos.

## Licencia

Este proyecto está bajo la licencia [MIT](LICENSE). Libre de ser utilizado, modificado, y distribuido.
