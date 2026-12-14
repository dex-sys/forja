// JetBrains Mono ligatures in code, off by default (design system §1): in reverse engineering every
// character counts. base.css switches --code-ligatures on the root; Settings (S3-07) will
// persist the choice.

export function codeLigaturesOn(): boolean {
  return document.documentElement.hasAttribute('data-ligatures');
}

export function setCodeLigatures(on: boolean): void {
  document.documentElement.toggleAttribute('data-ligatures', on);
}
