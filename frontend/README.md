# Mira: interfaz

React 19, Vite, Tailwind CSS 4 y componentes de shadcn/ui. La instalación y el uso de Mira están en el [README principal](../README.md).

```bash
npm ci
npm run dev    # http://localhost:5173, usa el backend de localhost:3001
npm run lint
npm test
npm run build
```

- `src/components/ui`: componentes de shadcn/ui, adaptados al español y a controles de 44 px.
- `src/hooks/useLiveUps.ts`: lecturas en vivo, historial y eventos.
- `src/lib/outagePlan.ts`: calcula qué hará Mira en un corte. El orden de las fases debe coincidir con `backend/src/shutdown.ts`.

Los colores están en `src/index.css`: gris por defecto, verde cuando todo está bien, ámbar para advertencias o cortes y rojo solo para fallos críticos.
