## Qué cambia

<!-- Resumen en 2-4 líneas. -->

Historia: Closes #

## Cómo probarlo

<!-- Pasos concretos y verificables. -->

## Capturas

<!-- Obligatorias si cambia la UI: antes/después y revisadas contra el design system. -->

## Definition of Done

- [ ] Los criterios de aceptación se cumplen y se pueden demostrar en el build de `main`.
- [ ] Código revisado: descripción, esta checklist y `/code-review` con los hallazgos resueltos o justificados.
- [ ] Tests donde aportan: unitarios en el motor, el protocolo y la lógica; de contrato si se toca el adaptador de jadx; e2e si cambia un flujo principal.
- [ ] CI en verde: build, lint, tipos, tests, e2e sin red y licencias.
- [ ] No rompe nada anterior: el smoke e2e y la suite de contrato pasan.
- [ ] Revisado contra el design system: capturas, solo tokens, foco visible, contraste AA, `prefers-reduced-motion`, usable con teclado.
- [ ] Documentado: docs, ADR si hay una decisión nueva, CHANGELOG y atajos nuevos.
- [ ] Sin red ni licencias problemáticas en las dependencias nuevas.
- [ ] Commits con Conventional Commits.
