const packageRoot = new URL('../node_modules/@wllama/wllama/', import.meta.url);
const compatWasm = new URL('../node_modules/@wllama/wllama-compat/wasm/wllama.wasm', import.meta.url);

export const wllamaAssets = new Map([
  'esm/index.js',
  'esm/wasm/wllama.wasm',
  'LICENCE',
].map(file => ['src/support/wllama/' + file, new URL(file, packageRoot)]));
wllamaAssets.set('src/support/wllama/compat/wllama.wasm', compatWasm);
