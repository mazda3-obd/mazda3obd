import { ImageSourcePropType } from 'react-native';

export const images: Record<'carHero' | 'carTop' | 'mazdaLogo', ImageSourcePropType> = {
  /** Анимированный ракурс 3/4 спереди, GIF 640×360. */
  carHero: require('../../assets/images/CarHero.gif'),
  carTop: require('../../assets/images/CarTop.jpg'),
  mazdaLogo: require('../../assets/images/MazdaLogo.png'),
};
