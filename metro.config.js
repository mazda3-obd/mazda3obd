const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

/**
 * zustand: ESM-сборка (esm/*.mjs) использует import.meta.env, а Metro отдаёт веб-бандл
 * обычным <script> — получаем «Cannot use import.meta outside a module». Для zustand
 * берём CommonJS-сборку (условие require), остальные пакеты резолвятся как обычно.
 */
const upstream = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  const resolve = upstream ?? context.resolveRequest;
  if (moduleName === 'zustand' || moduleName.startsWith('zustand/')) {
    // Node-резолвер выбирает условие require → ./*.js (CommonJS, без import.meta).
    return { type: 'sourceFile', filePath: require.resolve(moduleName, { paths: [__dirname] }) };
  }
  return resolve(context, moduleName, platform);
};

module.exports = config;
