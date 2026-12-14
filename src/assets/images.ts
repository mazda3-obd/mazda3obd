import { ImageSourcePropType, Platform } from 'react-native';

/**
 * iOS: картинки лежат в Images.xcassets (plugins/withImageAssets.js) и грузятся по имени ассета.
 * Android: из бандла Metro.
 */
const pick = (assetName: string, width: number, height: number, android: () => ImageSourcePropType): ImageSourcePropType =>
  Platform.OS === 'ios' ? { uri: assetName, width, height } : android();

export const images = {
  carSide: pick('CarSide', 640, 480, () => require('../../assets/images/CarSide.png')),
  carTop: pick('CarTop', 500, 890, () => require('../../assets/images/CarTop.jpg')),
  mazdaLogo: pick('MazdaLogo', 112, 90, () => require('../../assets/images/MazdaLogo.png')),
};
