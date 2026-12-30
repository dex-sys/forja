# Visión de producto

> **Estado:** v1.0 · **aprobado por el PO el 2026-12-12**
> **Nombre:** **Forja** (decidido por el PO el 2026-12-12). Evoca trabajar el metal, a juego
> con la paleta carbón/acero y acento rojo apagado.
> **Idioma:** interfaz en **inglés** (decisión del PO); documentación en español; código y
> commits en inglés.

## 1. Problema

`jadx-gui` hace bien el trabajo de fondo (el motor `jadx-core` es excelente), pero la
experiencia de uso cansa en sesiones largas de ingeniería inversa:

- La interfaz Swing se ve anticuada y es densa sin jerarquía visual clara; los temas parecen
  añadidos a posteriori.
- La tipografía y el resaltado del código no están pensados para leer durante horas.
- La navegación por teclado es incompleta e inconsistente; el foco a menudo no es visible.
- Los flujos típicos de RE (renombrar, anotar, marcar, sacar un hook) existen a medias o
  están dispersos.

## 2. Para quién

**Usuario principal (y único en v1):** estudiante de ingeniería informática centrado en
ciberseguridad e investigación de vulnerabilidades, que analiza APKs de Android: lee código
decompilado durante mucho tiempo, salta entre definiciones y usos, renombra lo ofuscado,
toma notas y acaba instrumentando con Frida.

## 3. Propuesta de valor

> Toda la potencia de análisis de **jadx**, con una experiencia de lectura y navegación
> **cuidada, rápida y manejable por teclado**, en local y sin red.

El diferenciador es **la calidad estética y de experiencia**, no tener más funciones de
análisis que jadx. No reimplementamos el descompilador: `jadx-core` hace el análisis y
nosotros ponemos la experiencia.

## 4. Principios de producto

1. **El código es lo principal.** Todo lo demás (árbol, paneles, barras) le deja espacio y
   no le compite en atención.
2. **Teclado primero.** Cualquier acción del alcance se puede hacer sin ratón, y el foco
   siempre está a la vista.
3. **La interfaz nunca se congela.** El trabajo pesado se hace fuera de la UI, de forma
   perezosa, cancelable y con progreso visible.
4. **Local siempre.** Sin red, sin telemetría, sin cuentas. La única excepción es Frida, y con un botón (RNF-16). El APK es una entrada no
   confiable y así se trata.
5. **Sobriedad.** Movimiento con intención y una sola transición donde aporte. Contraste
   suficiente y nada decorativo que no ayude a leer.
6. **jadx detrás de una frontera.** Los cambios de API de jadx se absorben en un único
   módulo adaptador.

## 5. Alcance de la primera entrega (3 sprints)

| Bloque | Contenido |
|---|---|
| **Lector Cómodo** | Abrir APK, árbol de paquetes y clases, Java decompilado con resaltado, ir a definición con clic o teclado, panel de usos (xrefs), búsqueda global, vista smali, visor de recursos (AndroidManifest, strings, XML) y navegación completa por teclado. |
| **Workbench RE** | Renombrar símbolos con persistencia, proyecto o sesión que se guarda y se abre, marcadores, notas y "copiar como hook de Frida" de un método. |

**Fuera de alcance en v1:** edición o recompilación de código, parcheo o firma de APKs,
depurador, Windows y macOS, y las épicas "Ambicioso" (Frida en vivo, diff de APKs, grafo de
llamadas, resúmenes con IA), que se documentan como futuro en el backlog.

## 6. Criterios de éxito (medibles)

| # | Criterio | Cómo se verifica |
|---|---|---|
| CE-1 | **Más bonito y cómodo que jadx-gui**, según el PO | En cada review, comparativa de capturas de la misma clase y APK en jadx-gui y en Forja, revisadas contra el design system |
| CE-2 | La UI no se congela al abrir un APK grande | Ninguna *long task* de más de 50 ms en el renderer durante la carga (traza de rendimiento) |
| CE-3 | Abrir una clase ya en caché es instantáneo | p95 ≤ 150 ms del clic al código pintado |
| CE-4 | Cero tráfico de red, salvo la excepción de Frida (RNF-16) | Smoke test en CI dentro de un *network namespace* sin red, más auditoría de dependencias |
| CE-5 | Todo el alcance se usa sin ratón | Guion de demo de la review hecho solo con teclado |

## 7. Restricciones (del encargo, no negociables)

- Aplicación de escritorio con **Electron**; 100 % local, sin telemetría.
- **Motor JVM sobre `jadx-core`** (Apache-2.0) como proceso hijo, con API local; atribución
  de jadx visible.
- **Linux como plataforma principal** (Debian 13, Hyprland/Wayland, apps bajo XWayland).
  Windows es objetivo secundario y queda fuera de estos 3 sprints.
- Decompilación fuera del hilo de UI, **perezosa** y **cacheada**.

## 8. Atribución

Forja es un frontend independiente: **no está afiliado al proyecto jadx ni respaldado por
él**. Usa `jadx-core` (© skylot y colaboradores, Apache-2.0); su licencia y su NOTICE se
redistribuyen y se muestran en "Acerca de".
