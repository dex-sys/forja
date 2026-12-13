# Cómo se trabaja en Forja

## Flujo

1. Cada cambio parte de un **issue** (historia, bug o spike) que cumple la Definition of
   Ready.
2. **Rama por historia** desde `main`: `feat/s1-09-class-tree`, `fix/…`, `chore/…`,
   `spike/…`.
3. **Commits** con [Conventional Commits](https://www.conventionalcommits.org/):
   `feat(engine): …`, `fix(app): …`, `docs: …`, `chore(ci): …`.
4. **Pull Request** a `main` con la plantilla rellena (incluida la checklist de la DoD) y
   `Closes #N`.
5. `main` **siempre se puede ejecutar**: solo se fusiona con la CI en verde.

## Idiomas

Documentación, issues y PR en **español**. Código, identificadores, commits y textos de la
interfaz en **inglés**.

## Design system

Los tokens viven en `docs/design-system/tokens.json`, la única fuente. La app genera las
variables CSS al compilar, y **el build falla si algún par de colores no cumple WCAG AA**.
Tras editarlos, regenera la copia que usan las maquetas (un test avisa si se te olvida):

```sh
cd app && npm run tokens:docs
```

Los componentes base están en `app/src/renderer/src/ui/`. Antes de añadir uno, míralo en todos
sus estados con `npm run specimen`.

## APKs y privacidad

Nunca subas APKs, DEX ni proyectos de análisis al repositorio (el `.gitignore` los
bloquea). Los fixtures de test se escriben en smali propio.
