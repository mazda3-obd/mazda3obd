// Копирует картинки дизайна в ios/<Project>/Images.xcassets как imageset-ы
// (CarSide, CarTop, MazdaLogo), чтобы они переживали `expo prebuild`.
// В JS они грузятся по имени ассета: <Image source={{ uri: 'CarSide' }} />.
const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('expo/config-plugins');

module.exports = function withImageAssets(config, { images = [] } = {}) {
  return withDangerousMod(config, [
    'ios',
    (cfg) => {
      const { projectRoot, platformProjectRoot, projectName } = cfg.modRequest;
      const catalog = path.join(platformProjectRoot, projectName, 'Images.xcassets');
      for (const { name, file } of images) {
        const src = path.join(projectRoot, file);
        if (!fs.existsSync(src)) throw new Error(`[withImageAssets] нет файла ${file}`);
        const setDir = path.join(catalog, `${name}.imageset`);
        fs.rmSync(setDir, { recursive: true, force: true });
        fs.mkdirSync(setDir, { recursive: true });
        const filename = path.basename(src);
        fs.copyFileSync(src, path.join(setDir, filename));
        // Single-scale: исходники ~2x от размера на экране, iOS масштабирует сама.
        fs.writeFileSync(
          path.join(setDir, 'Contents.json'),
          JSON.stringify(
            { images: [{ idiom: 'universal', filename }], info: { author: 'xcode', version: 1 } },
            null,
            2,
          ) + '\n',
        );
      }
      return cfg;
    },
  ]);
};
