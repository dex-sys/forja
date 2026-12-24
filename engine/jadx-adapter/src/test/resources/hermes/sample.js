var secret = 'https://api.example.test/v1/login';
function openVault(key) { return key === 'abc' ? decrypt('ñandú', key) : null; }
function decrypt(text, k) { var out = ''; for (var i = 0; i < text.length; i++) out += String.fromCharCode(text.charCodeAt(i) ^ k); return out; }
function Session(token) { this.token = token; }
Session.prototype.refreshToken = function refreshToken() { return fetch(secret + this.token); };
globalThis.start = function start() { var s = new Session('日本'); return [openVault('x'), s.refreshToken(), (function () { return 1; })()]; };
