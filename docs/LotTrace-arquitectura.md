# LotTrace

Arquitectura técnica para rastrear retenciones de calidad en lotes de manufactura desde Jira Cloud.

**Codegeist 2026 · Apps for Specialized Industries**  
Propuesta de diseño · 15 de diciembre de 2026 · Versión 1.2

## 01 · La pregunta de calidad

¿Qué componente retenido se usó en el lote que está a punto de salir? El responsable de calidad abre la incidencia del lote final y sigue el recorrido hasta el insumo señalado. Si faltan datos, ve que la revisión quedó incompleta y por qué.

```mermaid
flowchart LR
    A["LOT-40 · Lote final"] --> B["LOT-20 · Mezcla"]
    A --> C["LOT-30 · Acabado"]
    B --> D["LOT-10 · Retenido"]
    C --> D
```

### Dos rutas hasta el mismo insumo

En este ejemplo ficticio, el mismo insumo entra en dos etapas. El panel presenta una sola retención, conserva ambos enlaces y destaca la ruta más corta. Si una rama queda inaccesible, la otra todavía aporta evidencia.

> Resultado esperado en LOT-40 · Hay una retención en LOT-10. Se revisaron los cuatro registros declarados. Calidad decide cómo proceder.

### Alcance de la propuesta

El primer producto cubre un proyecto de Jira por consulta. Lee etiquetas y reconstruye la procedencia hacia atrás. Quedan fuera las órdenes de despacho, el control físico de lotes, los informes regulatorios y la búsqueda de todos los destinos de un insumo.

La aplicación está en fase de diseño. Un simulador local comprueba el contrato. Falta implementar, instalar y probar la aplicación en un sitio de Atlassian.

## 02 · Componentes y límites

La interfaz de Jira y el asistente de Rovo llaman a la misma función de análisis. Cada ejecución utiliza la identidad de quien consulta y descarta los datos al terminar. [3] [4] [5]

```mermaid
flowchart LR
    A["Panel de Jira"] --> B["Resolver de Forge"]
    C["Rovo Studio"] --> D["Acción MCP"]
    B --> E["traceLot"]
    D --> E
    E --> F["Adaptador Jira"]
    F --> G["Jira REST v3"]
    E --> H["Evaluador puro"]
```

### Responsabilidades por módulo

| Componente propuesto | Contrato y responsabilidad |
| --- | --- |
| `ui/IssuePanel.tsx` | Forge UI Kit muestra estado, cobertura, enlaces y hora de consulta. El botón Actualizar inicia otra lectura. |
| `entry/panel.ts` | El resolver obtiene la clave del contexto de la incidencia. Descarta cualquier identidad aportada por la interfaz. |
| `entry/mcp.ts` | Valida una clave. Convierte el mismo resultado en texto JSON acotado para el agente. |
| `core/traceLot.ts` | Coordina la cola de lectura y controla tiempos, presupuesto y deduplicación por invocación. |
| `infra/jira.ts` | Lee con `api.asUser()`, filtra campos y convierte fallos en estados de dominio. |
| `core/evaluate.ts` | Función pura. Recibe nodos y aristas, detecta ciclos y calcula retenciones, rutas y cobertura. |

### Decisión de arquitectura

Un servicio externo con un índice de lotes facilitaría consultas inversas masivas. También exigiría sincronizar permisos y cambios. La lectura directa en Forge evita esa réplica y limita la primera versión a cadenas pequeñas. El panel funciona aunque Rovo esté deshabilitado.

## 03 · Contrato de datos en Jira

Cada incidencia representa un lote. El equipo de calidad mantiene su estado y sus insumos en las etiquetas nativas de Jira. La convención permite ensayar la aplicación sin crear campos personalizados ni concederle permisos de escritura.

### Vocabulario de etiquetas

| Etiqueta | Regla de interpretación |
| --- | --- |
| `lt-root` | Insumo inicial sin padres. Es incompatible con una cantidad o con enlaces a otros lotes. |
| `lt-n-2` | Declara dos padres distintos. Para un lote derivado, el número admitido es de 1 a 4 y debe coincidir con sus referencias únicas. |
| `lt-from-LOT-10` | Referencia a un insumo directo. Solo se admite una clave válida del mismo proyecto. La flecha va del producto hacia el insumo. |
| `lt-ok`, `lt-hold` | Se exige un único estado. Si ambos aparecen, la retención permanece visible y la cobertura queda incompleta. |

### Ejemplo reproducible en un proyecto de prueba

| Clave ficticia | Etiquetas exactas |
| --- | --- |
| `LOT-10` | `lt-root`  `lt-hold` |
| `LOT-20` | `lt-n-1`  `lt-from-LOT-10`  `lt-ok` |
| `LOT-30` | `lt-n-1`  `lt-from-LOT-10`  `lt-ok` |
| `LOT-40` | `lt-n-2`  `lt-from-LOT-20`  `lt-from-LOT-30`  `lt-ok` |

Se ignoran etiquetas ajenas. Se reserva el prefijo lt- incluso con mayúsculas. Una etiqueta reservada desconocida, un estado ausente, una referencia duplicada, una fecha inválida o una cantidad incorrecta produce `INVALID_RECORD`. Se conservan las referencias válidas dentro del límite y toda retención observada.

> Integridad limitada · Si alguien elimina un enlace y también modifica la cantidad, el registro puede parecer completo. La cobertura solo mide las relaciones declaradas. Los permisos de edición y el control del origen de datos siguen a cargo del equipo.

## 04 · Cómo se calcula el resultado

El sistema responde dos preguntas por separado. ¿Hay evidencia de retención? ¿Se pudo leer y validar toda la cadena declarada? Una lectura parcial nunca convierte un hallazgo en ausencia de problemas.

| Retención visible | Cobertura | Resultado de la consulta |
| --- | --- | --- |
| Sí | Completa | `HOLD` · Mostrar la causa y su recorrido. |
| Sí | Parcial | `HOLD` · Mostrar la causa y advertir que faltan datos. |
| No | Parcial | `UNKNOWN` · Completar la información y repetir. |
| No | Completa | `NO_HOLD_FOUND` · Sin retención en los datos consultados. |

### Recorrido determinista

**1. Validar la entrada.** Se acepta una clave que cumpla `^[A-Z][A-Z0-9]{1,9}-[1-9][0-9]{0,9}$`. Es una restricción del prototipo. Si la clave inicial es inválida, se devuelve `BAD_INPUT` sin llamar a Jira.

**2. Construir el grafo.** Recorrer por niveles, con padres en orden léxico y resultados procesados en ese orden. Leer cada clave una vez por pasada. Guardar todas las aristas válidas aunque el destino ya esté en la cola. Si hay más de cuatro padres, tomar los cuatro primeros y marcar cobertura parcial.

**3. Detectar ciclos.** Marcar los nodos en exploración y al terminar cada rama. Solo un enlace a un nodo en exploración cierra un ciclo. Un insumo compartido por dos ramas ya terminadas conserva sus dos enlaces.

**4. Comprobar cambios.** Volver a leer los lotes visibles como el mismo usuario. Comparar la clave, `updated` y las etiquetas ordenadas. Un cambio o una verificación inconclusa impide declarar la cobertura completa.

**5. Explicar.** Para cada lote retenido, recuperar un camino mínimo desde el lote final. En caso de empate, usar la secuencia de claves menor en orden léxico. Ordenar los hallazgos por clave y aplicar la tabla.

> Presupuesto propuesto · Hasta 24 claves distintas y 48 peticiones entre ambas pasadas. Tres llamadas simultáneas y ocho segundos en total. Si queda trabajo pendiente, marcar cobertura parcial.

El análisis del grafo ya ordenado requiere tiempo y memoria proporcionales al número de nodos y enlaces. Generar los caminos añade el coste de su longitud total.

## 05 · Interfaz de Jira y herramienta MCP

MCP permite que un asistente invoque una función de la aplicación. La herramienta propuesta responde a una pregunta concreta sobre un lote. La función calcula el resultado antes de que el asistente redacte una explicación. [4] [5]

### Contrato de lectura

| Entrada | Forma y comportamiento |
| --- | --- |
| Panel de Jira | `jira:issuePanel` llama al resolver `traceCurrentLot`. El servidor toma la clave de la incidencia abierta. |
| Agente | `rovo:mcp` publica `trace-lot` mediante `action` con `actionVerb: GET`. Acepta solo `{"issueKey":"LOT-40"}`. |
| Lectura de Jira | `GET /rest/api/3/issue/{key}?fields=labels,updated` con `route` de Forge y `read:jira-work`. [6] |

### Respuesta esperada para el ejemplo

```json
{
  "schemaVersion": 1,
  "status": "HOLD",
  "coverage": "COMPLETE",
  "readCount": 4,
  "holdCount": 1,
  "paths": [["LOT-40", "LOT-20", "LOT-10"]],
  "pathsTruncated": false,
  "reasons": [],
  "checkedAt": "2026-12-15T19:00:00Z"
}
```

El campo `readCount` cuenta claves visibles distintas, incluso con etiquetas inválidas. Una segunda lectura no duplica el conteo. El panel recibe además el grafo autorizado. MCP devuelve como máximo tres rutas y marca `pathsTruncated` si omite otras. El recorte de presentación conserva el conteo total y la cobertura del análisis. La hora del ejemplo es ficticia.

### Configuración de Rovo

Atlassian anuncia `app.rovo` para el 5 de enero de 2027. Los validadores locales aún lo rechazan. Preparar primero Jira y ensayar MCP por separado en Rovo Studio. Volver a comprobar la plantilla con metadatos antes del cierre. Mantener desactivado el acceso externo. [4] [7]

## 06 · Privacidad y fallos

La aplicación solicita el permiso de lectura de Jira y ejecuta cada consulta como usuario. El backend comprueba el acceso para cada lote. La clave inicial identifica un registro, pero conocerla no concede acceso. [5] [6]

### Qué sale de cada consulta

El panel solo enlaza incidencias leídas con éxito. La herramienta entrega al agente el resumen acotado. Rovo podría añadir información a la que tenga acceso por otras vías. Ambos omiten identificadores y detalles de nodos que no se pudieron consultar. Las etiquetas originales pueden revelar claves de otros lotes a quien ya pueda leer el registro padre en Jira. El piloto debe usar registros de visibilidad compatible y claves ficticias.

| Situación | Respuesta prevista |
| --- | --- |
| Sin acceso o inexistente | Ante 403 o 404, usar `UNAVAILABLE` sin distinguir causas. Si ocurre en el lote inicial, devolver `UNKNOWN` sin ruta ni clave. |
| Consentimiento pendiente | Pedir autorización en Jira. Detener la consulta sin recurrir a `asApp()`. Hasta obtener acceso, ocultar cualquier resultado anterior. |
| Clave trasladada | Si Jira responde con otra clave, desechar ese registro y marcar `UNAVAILABLE`. Evita cruzar proyectos por una referencia antigua. |
| Registro inválido o ciclo | Añadir `INVALID_RECORD` o `CYCLE`. Continuar por las ramas válidas dentro del presupuesto. |
| Saturación, red o límites | Para 429 usar `RATE_LIMIT`, para fallos temporales `TRANSIENT` y para topes internos `LIMIT`. No lanzar reintentos automáticos. |
| Demora o cambio de pantalla | Al vencer el plazo, ignorar respuestas tardías. Si Forge interrumpe la función, el panel muestra un error y permite repetir la consulta. |

### Persistencia y consistencia

Cada ejecución empieza vacía. Los registros técnicos solo admiten duración, conteos y códigos de resultado. La aplicación no guarda copias de las incidencias. Jira y Rovo conservan sus propias políticas de datos e historial.

Si la segunda lectura difiere, registrar `UNSTABLE` y pedir una nueva consulta. Conservar como provisionales las alertas detectadas en cualquiera de las dos lecturas. Las rutas corresponden al primer recorrido. Sin hallazgos, devolver `UNKNOWN`. Una segunda lectura idéntica reduce el riesgo de mezclar versiones, pero no garantiza una instantánea simultánea.

Si se pierde el acceso al verificar, descartar el resultado completo y devolver `UNKNOWN` parcial con `UNAVAILABLE`, sin claves, rutas ni conteos previos. Una clave trasladada recibe el mismo tratamiento. Ante un 401, interrumpir y solicitar consentimiento sin mostrar evidencia previa.

## 07 · Pruebas de aceptación

La comprobación local usa datos simulados. La integración requiere un sitio limpio y dos cuentas con permisos distintos. El archivo JSON contiene los escenarios T01 a T08, T11 y T12.

| Caso | Cambio sobre el ejemplo y resultado exigido |
| --- | --- |
| T01 · Dos rutas | Consultar LOT-40. Deben verse cuatro nodos, cuatro enlaces y un único hallazgo en LOT-10. El recorrido destacado pasa por LOT-20. |
| T02 · Cambio real | Reemplazar `lt-hold` por `lt-ok` en LOT-10. Actualizar. Esperar `NO_HOLD_FOUND` y cobertura completa. |
| T03 · Acceso parcial | Ocultar LOT-30 y conservar la retención. Exigir `HOLD` parcial vía LOT-20 y ninguna referencia a la clave oculta en la respuesta. |
| T04 · Sin evidencia | Ocultar LOT-10. Esperar `UNKNOWN`, cobertura parcial y cero rutas. Igualar la respuesta para 403 y 404. |
| T05 · Ciclo | Hacer que LOT-10 dependa de LOT-40 y mantener la retención. Esperar `HOLD` parcial con `CYCLE`. |
| T06 · Falta un padre | Quitar el enlace a LOT-30 sin cambiar la cantidad. Detectar `INVALID_RECORD` y conservar el hallazgo vía LOT-20. |
| T07 · Saturación | Simular un 429 en LOT-10. Exigir `UNKNOWN` parcial y una sola petición a ese registro. |
| T08 · Límite | Probar una cadena de 25 registros sin retenciones. Detener la exploración tras 24 claves y devolver `UNKNOWN` con `LIMIT`. |
| T09 · Paridad | Con el mismo usuario y datos estables, comparar estado, cobertura, conteos y primera ruta del panel y de MCP. Repetir con otra cuenta. |
| T10 · Validación | Pasar una URL como clave. Exigir `BAD_INPUT` y cero lecturas. Verificar que la herramienta nunca modifica Jira. |
| T11 · Rama oculta | Añadir a LOT-30 un segundo padre inaccesible y ajustar la cantidad. Esperar un solo `HOLD` parcial, sin ciclo ni clave oculta. |
| T12 · Cambio concurrente | En T02, cambiar `updated` de LOT-10 entre pasadas. Exigir `UNKNOWN` parcial con `UNSTABLE` y pedir otra consulta. |

### Medición del valor

Comparar búsqueda manual y asistida en diez lotes ficticios equivalentes. Alternar el orden entre revisores. Medir la mediana del tiempo hasta identificar el insumo correcto, los errores y los casos incompletos que parecieron completos. Publicar solo resultados observados.

La interfaz debe permitir llegar a la evidencia con teclado, anunciar el resultado a lectores de pantalla y distinguir cada estado por texto además de color.

## 08 · Entrega y verificación

El objetivo principal es Apps for Specialized Industries. El premio adicional previsto es Best app with Atlassian MCP. Solo se declarará si la herramienta funciona en la instalación de prueba y aparece en el video. [1] [2]

### Orden de implementación

| Fase | Condición para avanzar |
| --- | --- |
| 1 · Integración | Crear la app Forge y verificar que el panel y la acción leen una incidencia como usuario en Jira. Validar el manifiesto con `forge lint`. |
| 2 · Motor | Simular T01 a T08, T11 y T12. Conectar el panel, revisar permisos y repetir los cambios con lotes reales de prueba. |
| 3 · Demostración | Verificar T09 y T10, controles accesibles y errores. Si MCP falla, retirar la opción del premio adicional y conservar el panel. |
| 4 · Instalación | Desplegar en producción y habilitar distribución por enlace para usuarios externos. Repetir la instalación en otro sitio con las instrucciones en inglés. [8] |

### Qué verá el jurado

La convocatoria asigna un 20 % a cada criterio. La prueba técnica cambia una etiqueta en vivo. El diseño permite recorrer los enlaces. El impacto se mide con la comparación manual. La propuesta de innovación distingue una retención comprobada de la cobertura incompleta. La presentación une los cuatro puntos en un caso de principio a fin. [1]

El cierre anunciado es el 22 de diciembre de 2026 a las 15:00 de Colombia. La postulación requiere enlace funcional, instrucciones, descripción, explicación del uso de Forge, categoría y video público en YouTube de menos de cinco minutos. Los materiales deben estar en inglés o incluir traducción. Revisar autoría, derechos y términos de terceros. [1] [2]

> Prueba decisiva · En la demostración, ocultar una rama de la cadena y mantener otra con una retención. A continuación, restaurar el acceso. El mismo hallazgo debe permanecer visible mientras cambia la cobertura.

### Fuentes oficiales consultadas el 15 de diciembre de 2026

- [1 · Devpost, convocatoria y criterios](https://codegeist2026.devpost.com/)
- [2 · Devpost, bases y requisitos de entrega](https://codegeist2026.devpost.com/rules)
- [3 · Forge, panel de incidencia en Jira](https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-issue-panel/)
- [4 · Forge, módulo Rovo MCP](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-mcp/)
- [5 · Forge, lectura de Jira desde Rovo](https://developer.atlassian.com/platform/forge/read-jira-issues-with-a-rovo-mcp-tool/)
- [6 · Jira Cloud, operación Get issue](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/#api-rest-api-3-issue-issueidorkey-get)
- [7 · Forge, metadatos de Rovo](https://developer.atlassian.com/platform/forge/manifest-reference/)
- [8 · Forge, distribución por enlace](https://developer.atlassian.com/platform/forge/distribute-your-apps/#start-sharing-your-app)
