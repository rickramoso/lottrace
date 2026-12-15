# Arquitectura técnica de LotTrace

Documentación de la versión desplegada en producción (`v2.0.0`) para Atlassian Codegeist 2026 (Apps for Specialized Industries y Best app with Atlassian MCP), actualizada el 15 de diciembre de 2026.

## 1. Problema y alcance

Cuando un equipo de calidad revisa un lote antes de despacharlo, necesita responder dos preguntas: si algún insumo previo tiene una retención de calidad (`lt-hold`) y si logró leer todos los insumos declarados.

Un mismo insumo puede entrar en dos pasos distintos de fabricación. Contar caminos duplicaría el problema, mientras que ignorar una rama sin permiso ocultaría un riesgo. LotTrace muestra un hallazgo por lote retenido visible, calcula el camino más corto hasta cada retención y presenta la cobertura por separado. La app solo lee etiquetas de Jira, no modifica incidencias ni autoriza despachos.

```mermaid
flowchart LR
    A["LOT-4 Lote final"] --> B["LOT-2 Mezcla"]
    A --> C["LOT-3 Acabado"]
    B --> D["LOT-1 Retenido"]
    C --> D
```

## 2. Componentes implementados

El panel de Jira y la herramienta de Rovo MCP ejecutan el mismo motor de trazabilidad en TypeScript, siempre con la identidad y los permisos de quien consulta (`api.asUser()`).

```mermaid
flowchart LR
    A["src/ui/IssuePanel.tsx"] --> B["panel en src/index.ts"]
    C["Agente Rovo o cliente MCP"] --> D["trace-lot en src/index.ts"]
    B --> E["inspect() en src/engine.ts"]
    D --> E
    E --> F["api.asUser() en src/index.ts"]
    F --> G["Jira Cloud REST API v3"]
```

| Archivo | Responsabilidad |
|---|---|
| `manifest.yml` | Declara `nodejs24.x`, `app.rovo`, `jira:issuePanel` (`lottrace-panel`), `rovo:mcp` (`lottrace-mcp`), la acción `trace-lot` y el permiso único `read:jira-work`. |
| `src/ui/IssuePanel.tsx` | Panel nativo en Forge UI Kit que muestra estado, cobertura, caminos más cortos, registros leídos, guía de etiquetas y botón `Check again`. |
| `src/index.ts` | Conecta el resolver `traceCurrentLot` (toma la clave del contexto de Jira) y el manejador MCP `trace`, y lee Jira mediante `api.asUser().requestJira`. |
| `src/engine.ts` | Valida claves y etiquetas, ejecuta el recorrido BFS acotado, detecta ciclos con DFS de nodos activos y terminados, y verifica consistencia en una segunda pasada. |
| `test/engine.test.cjs` | 17 pruebas automáticas sobre ambos canales (`panel` y `mcp`) con transporte simulado de Jira. |

## 3. Contrato de etiquetas en Jira

Cada incidencia de Jira representa un lote. No se requieren campos personalizados ni migraciones de esquema.

| Etiqueta | Regla |
|---|---|
| `lt-root` | Lote de origen sin padres. No puede combinarse con `lt-n-*` ni con `lt-from-*`. |
| `lt-n-1` a `lt-n-4` | Cantidad exacta de padres distintos en un lote derivado. Debe coincidir con las etiquetas `lt-from-*`. |
| `lt-from-LOT-1` | Referencia a un insumo directo del mismo proyecto con clave válida. |
| `lt-ok` o `lt-hold` | Se exige exactamente un estado. Cualquier etiqueta `lt-` mal formada o ausente marca `INVALID_RECORD`. |

## 4. Algoritmo de dos pasadas y manejo de fallos

Cada consulta trabaja en memoria con un límite de 24 claves distintas, 48 lecturas totales, 3 peticiones simultáneas y 8 segundos.

1. **Validación previa.** `validKey` acepta claves con patrón `^[A-Z][A-Z0-9]{1,9}-[1-9][0-9]{0,9}$`. Si falla, devuelve `BAD_INPUT` sin llamar a Jira.
2. **Primera pasada (recorrido).** Recorre los padres en orden léxico (BFS), lee cada clave una sola vez, conserva hasta 4 padres válidos por nodo y calcula el camino más corto en orden léxico hacia cada lote retenido. Un DFS con conjuntos `active` y `done` separa ciclos reales de insumos compartidos en diamante.
3. **Segunda pasada (verificación).** Relee todos los nodos visitados y compara fecha `updated` y etiquetas ordenadas.
   - Si un registro cambió durante la lectura, agrega `UNSTABLE`, mantiene provisional cualquier retención detectada y marca cobertura `PARTIAL`.
   - Si se pierde el permiso (`401`, `403`, `404`) o la incidencia cambió de clave en la segunda pasada, borra toda la evidencia acumulada y devuelve `UNKNOWN` con cobertura `PARTIAL` y conteos en cero.

| Retención visible | Cobertura | Resultado |
|---|---|---|
| Sí | `COMPLETE` | `HOLD` con caminos más cortos |
| Sí | `PARTIAL` | `HOLD` provisional junto con los códigos en `reasons` |
| No | `PARTIAL` | `UNKNOWN` junto con los códigos en `reasons` |
| No | `COMPLETE` | `NO_HOLD_FOUND` sobre los insumos declarados |

## 5. Privacidad y despliegue

LotTrace cumple los requisitos de Runs on Atlassian: no tiene salida de red externa, no guarda datos en Forge Storage ni bases externas, y solicita solo `read:jira-work`.

La versión `2.0.0` está desplegada en `production` con enlace de instalación externa habilitado y validada en vivo en `one-atlas-cdqh.atlassian.net`. El detalle completo de las pruebas locales y en vivo figura en [`verification-report.md`](./verification-report.md).
