/**
 * Puts `text` in the clipboard with the focus where it is. The session denies the Clipboard API
 * (S1-07), so it goes in by the copy event. False if the browser would not copy.
 */
export function copyText(text: string): boolean {
  let given = false;
  const give = (e: ClipboardEvent) => {
    e.clipboardData?.setData('text/plain', text);
    e.preventDefault();
    // The editor would put its selection over it.
    e.stopImmediatePropagation();
    given = true;
  };
  window.addEventListener('copy', give, true);
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- see above
  const done = document.execCommand('copy');
  window.removeEventListener('copy', give, true);
  return done && given;
}
