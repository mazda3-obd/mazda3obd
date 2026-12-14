// Поднимает IPHONEOS_DEPLOYMENT_TARGET всех Pods до минимума приложения.
// Новые Xcode отклоняют таргеты < 15.0 (например, ресурсный бандл AsyncStorage с 13.4).
const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('expo/config-plugins');

const MARKER = '# @mazda3obd pods-deployment-target';

module.exports = function withPodsDeploymentTarget(config, { target = '15.1' } = {}) {
  return withDangerousMod(config, [
    'ios',
    (cfg) => {
      const podfile = path.join(cfg.modRequest.platformProjectRoot, 'Podfile');
      let src = fs.readFileSync(podfile, 'utf8');
      if (!src.includes(MARKER)) {
        const snippet = [
          `    ${MARKER}`,
          '    installer.pods_project.targets.each do |t|',
          '      t.build_configurations.each do |bc|',
          `        if bc.build_settings['IPHONEOS_DEPLOYMENT_TARGET'].to_f < ${target}`,
          `          bc.build_settings['IPHONEOS_DEPLOYMENT_TARGET'] = '${target}'`,
          '        end',
          '      end',
          '    end',
        ].join('\n');
        src = src.replace(/post_install do \|installer\|\n/, (m) => `${m}${snippet}\n`);
        fs.writeFileSync(podfile, src);
      }
      return cfg;
    },
  ]);
};
