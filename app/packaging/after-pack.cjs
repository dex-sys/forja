// electron-builder afterPack hook: removes Electron's default app, which comes along with the
// Electron folder the package is built from (electronDist). Forja never loads it.
const { rmSync } = require('node:fs');
const { join } = require('node:path');

exports.default = function afterPack(context) {
  rmSync(join(context.appOutDir, 'resources', 'default_app.asar'), { force: true });
};
