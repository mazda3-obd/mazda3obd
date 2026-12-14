import { ImageSourcePropType } from 'react-native';

export const images: Record<'carSide' | 'carTop' | 'engineBay', ImageSourcePropType> = {
  /** Mazda 3 сбоку, нос влево, прозрачный фон, 1400×508. */
  carSide: require('../../assets/images/CarSideDark.webp'),
  /** Mazda 3 сверху, нос влево (верх картинки — правый борт), фон #18181A, 890×500. */
  carTop: require('../../assets/images/CarTopH.jpg'),
  /** Моторный отсек сверху, прозрачный фон, 900×768. */
  engineBay: require('../../assets/images/EngineBay.webp'),
};
