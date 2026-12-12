// SPIKE S1-03: el texto del APK se pinta siempre con textContent, nunca como HTML.
window.spike.onPayload((s) => window.spike.ack(s.length));
window.spike.onShow(({ name, code }) => {
  document.getElementById('h').textContent = `${name} — decompiled by jadx through the stdio bridge`;
  document.getElementById('code').textContent = code;
});
