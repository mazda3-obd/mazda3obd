// Переводит iOS-приложение на жизненный цикл UIScene (обязателен для сборок с iOS 27 SDK):
//  1. Info.plist → UIApplicationSceneManifest с SceneDelegate;
//  2. ios/<Project>/SceneDelegate.swift — окно и React Native root view в scene(_:willConnectTo:options:);
//  3. AppDelegate.swift — фабрика RN создаётся как раньше, но окно больше не создаётся здесь;
//  4. SceneDelegate.swift добавляется в Xcode-таргет.
// UIScene доступен с iOS 13, поэтому совместимость с deploymentTarget 15.1 сохраняется.
// Плагин идемпотентен: повторный `expo prebuild` ничего не дублирует.
const fs = require('fs');
const path = require('path');
const { withDangerousMod, withInfoPlist, withXcodeProject, IOSConfig } = require('expo/config-plugins');

const MARKER = '// @mazda3obd uiscene';
const SCENE_FILE = 'SceneDelegate.swift';

const SCENE_DELEGATE_SWIFT = `${MARKER}
import UIKit
import React

/// Создаёт окно и React Native root view для каждой UIWindowScene.
/// Фабрика React Native живёт в AppDelegate (одна на процесс).
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  private var appDelegate: AppDelegate? {
    UIApplication.shared.delegate as? AppDelegate
  }

  func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    guard let windowScene = scene as? UIWindowScene,
          let appDelegate = appDelegate,
          let factory = appDelegate.reactNativeFactory else { return }

    let window = UIWindow(windowScene: windowScene)
    self.window = window
    appDelegate.window = window

    // startReactNative сам назначает rootViewController и вызывает makeKeyAndVisible.
    factory.startReactNative(
      withModuleName: "main",
      in: window,
      launchOptions: appDelegate.launchOptions)

    // Холодный старт по ссылке / Universal Link: при UIScene они приходят сюда, а не в AppDelegate.
    if let urlContext = connectionOptions.urlContexts.first {
      openURL(urlContext.url)
    }
    if let activity = connectionOptions.userActivities.first {
      continueActivity(activity)
    }
  }

  func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
    URLContexts.forEach { openURL($0.url) }
  }

  func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
    continueActivity(userActivity)
  }

  private func openURL(_ url: URL) {
    // Через AppDelegate, чтобы получили и подписчики Expo, и RCTLinkingManager.
    _ = appDelegate?.application(UIApplication.shared, open: url, options: [:])
  }

  private func continueActivity(_ activity: NSUserActivity) {
    _ = appDelegate?.application(UIApplication.shared, continue: activity, restorationHandler: { _ in })
  }
}
`;

function withSceneManifest(config) {
  return withInfoPlist(config, (cfg) => {
    cfg.modResults.UIApplicationSceneManifest = {
      UIApplicationSupportsMultipleScenes: false,
      UISceneConfigurations: {
        UIWindowSceneSessionRoleApplication: [
          {
            UISceneConfigurationName: 'Default Configuration',
            UISceneDelegateClassName: '$(PRODUCT_MODULE_NAME).SceneDelegate',
          },
        ],
      },
    };
    return cfg;
  });
}

function patchAppDelegate(src) {
  if (src.includes(MARKER)) return src;

  // 1) Свойство для launchOptions, которые нужны SceneDelegate.
  const propAnchor = /(\n\s*var reactNativeFactory: RCTReactNativeFactory\?\n)/;
  if (!propAnchor.test(src)) throw new Error('[withUISceneLifecycle] не найден reactNativeFactory в AppDelegate.swift');
  src = src.replace(propAnchor, `$1  ${MARKER}\n  var launchOptions: [UIApplication.LaunchOptionsKey: Any]?\n`);

  // 2) Убираем создание окна из didFinishLaunching — теперь это делает SceneDelegate.
  const windowBlock =
    /#if os\(iOS\) \|\| os\(tvOS\)\s*\n\s*window = UIWindow\(frame: UIScreen\.main\.bounds\)\s*\n\s*factory\.startReactNative\([\s\S]*?launchOptions: launchOptions\)\s*\n#endif/;
  if (!windowBlock.test(src)) throw new Error('[withUISceneLifecycle] не найден блок создания окна в AppDelegate.swift');
  src = src.replace(
    windowBlock,
    '    // UIScene: окно и root view создаются в SceneDelegate.scene(_:willConnectTo:options:)\n    self.launchOptions = launchOptions',
  );
  return src;
}

function withSceneFiles(config) {
  return withDangerousMod(config, [
    'ios',
    (cfg) => {
      const projectName = cfg.modRequest.projectName;
      const dir = path.join(cfg.modRequest.platformProjectRoot, projectName);

      fs.writeFileSync(path.join(dir, SCENE_FILE), SCENE_DELEGATE_SWIFT);

      const appDelegatePath = path.join(dir, 'AppDelegate.swift');
      if (!fs.existsSync(appDelegatePath)) {
        throw new Error('[withUISceneLifecycle] ожидается Swift AppDelegate: ' + appDelegatePath);
      }
      const src = fs.readFileSync(appDelegatePath, 'utf8');
      fs.writeFileSync(appDelegatePath, patchAppDelegate(src));
      return cfg;
    },
  ]);
}

function withSceneInXcodeProject(config) {
  return withXcodeProject(config, (cfg) => {
    const project = cfg.modResults;
    const projectName = cfg.modRequest.projectName;
    const filepath = `${projectName}/${SCENE_FILE}`;
    if (!project.hasFile(filepath)) {
      IOSConfig.XcodeUtils.addBuildSourceFileToGroup({
        filepath,
        groupName: projectName,
        project,
      });
    }
    return cfg;
  });
}

module.exports = function withUISceneLifecycle(config) {
  config = withSceneManifest(config);
  config = withSceneInXcodeProject(config);
  config = withSceneFiles(config);
  return config;
};
