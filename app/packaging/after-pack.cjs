// electron-builder afterPack hook, before the AppImage is made:
//
// - Removes Electron's default app, which comes along with the Electron folder the package is
//   built from (electronDist). Forja never loads it.
// - Gives electron-builder a copy of its own AppImage tools without the libraries it would put in
//   usr/lib (libindicator, libappindicator, libgconf-2, libnotify, libXss, libXtst): Electron links
//   to none of them, some are copyleft, and nothing in the package said so (#170). It has no
//   option for it. scripts/check-appimage.mjs makes sure they stay out.
const { cpSync, mkdirSync, rmSync } = require('node:fs');
const { dirname, join, relative } = require('node:path');
const { getAppImageTools } = require('app-builder-lib/out/toolsets/linux');

exports.default = async function afterPack(context) {
  rmSync(join(context.appOutDir, 'resources', 'default_app.asar'), { force: true });

  // Downloaded once, and checked against the checksum electron-builder carries.
  const { runtime, runtimeLibraries } = await getAppImageTools('0.0.0', context.arch);
  const from = dirname(runtime);
  const to = join(__dirname, '..', 'build', 'appimage-tools');
  if (from === to) return;
  rmSync(to, { recursive: true, force: true });
  cpSync(from, to, { recursive: true, filter: (path) => path !== join(from, 'lib') });
  mkdirSync(join(to, relative(from, runtimeLibraries)), { recursive: true });
  process.env.APPIMAGE_TOOLS_PATH = to;
};
