// The phone app shares the note rules, sync engine and storage code with the web app (../src), so Metro must see that folder
// and find its packages (idb, minisearch, ...) in the web app's node_modules. React itself must come from here only.
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');
const root = path.resolve(__dirname, '..');
const config = getDefaultConfig(__dirname);
config.watchFolders = [path.join(root, 'src')];
config.resolver.nodeModulesPaths = [path.join(__dirname, 'node_modules'), path.join(root, 'node_modules')];
// WebAssembly (used by the web app's Argon2) does not exist on the phone yet; see src/stubs/hashWasm.ts.
// idb (the web app's IndexedDB helper) is imported by shared files but never used on the phone, so it is stubbed too.
const stub = (f) => ({ type: 'sourceFile', filePath: path.join(__dirname, 'src/stubs', f) });
const upstream = config.resolver.resolveRequest;
config.resolver.resolveRequest = (ctx, name, platform) => {
  if (name === 'hash-wasm') return stub('hashWasm.ts');
  if (name === 'idb') return stub('idb.ts');
  const next = upstream ?? ((c, n, p) => c.resolveRequest(c, n, p));
  try { return next(ctx, name, platform); } catch (e) {
    // a package that only the web app installed (shared code under ../src): look in the web app's node_modules
    if (ctx.originModulePath.startsWith(path.join(root, 'src')) && !name.startsWith('.')) return next({ ...ctx, originModulePath: path.join(root, 'package.json') }, name, platform);
    throw e;
  }
};
module.exports = config;
