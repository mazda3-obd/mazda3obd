import { ImageSourcePropType } from 'react-native';

export const images: Record<'carHero' | 'carTop' | 'mazdaLogo', ImageSourcePropType> = {
  /** Ракурс 3/4 спереди, прозрачный фон, 1044×578. */
  carHero: require('../../assets/images/CarHero.webp'),
  /** Вид сверху, прозрачный фон, 510×1023. */
  carTop: require('../../assets/images/CarTop.webp'),
  mazdaLogo: require('../../assets/images/MazdaLogo.png'),
};
