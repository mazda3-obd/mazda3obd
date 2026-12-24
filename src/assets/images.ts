import { ImageSourcePropType } from 'react-native';

export const images: Record<
  'carSide' | 'carTop' | 'engineBay' | 'wheelFront' | 'wheelRear' | 'engineClosed' | 'engineOpen' | 'carSolid' | 'carXray' | 'carWiring' | 'headlightOn' | 'tailLightOn' | 'wheel34Front' | 'wheel34Rear',
  ImageSourcePropType
> = {
  /** Mazda 3 сбоку, нос влево, прозрачный фон, 1400×508. */
  carSide: require('../../assets/images/CarSideDark.webp'),
  /** Mazda 3 сверху, нос влево (верх картинки — правый борт), фон #18181A, 890×500. */
  carTop: require('../../assets/images/CarTopH.jpg'),
  /** Моторный отсек сверху, прозрачный фон, 900×768. */
  engineBay: require('../../assets/images/EngineBay.webp'),
  /** Свет поверх carSide, снят с фото той же машины с включёнными фарами: области 20,190–280,330 и 1220,120–1400,240. */
  headlightOn: require('../../assets/images/HeadlightOn.png'),
  tailLightOn: require('../../assets/images/TailLightOn.png'),
  /** Колёса, вырезанные из carSide: 208×208, центры на фото x 277 / 1163, y 375, радиус 104. */
  wheelFront: require('../../assets/images/WheelFront.webp'),
  wheelRear: require('../../assets/images/WheelRear.webp'),
  /** Машина сверху, капот закрыт / открыт: 900×821, совмещены пиксель в пиксель — кладутся друг на друга. */
  engineClosed: require('../../assets/images/EngineClosed.webp'),
  engineOpen: require('../../assets/images/EngineOpen.webp'),
  /** Машина 3/4: кузов / в разрезе / в разрезе с проводкой; 1200×641, совмещены. */
  carSolid: require('../../assets/images/CarSolid.webp'),
  /** Диски колёс с carSolid, развёрнутые из эллипса в круг 220×220 (место и наклон — в XrayCar). */
  wheel34Front: require('../../assets/images/Wheel34Front.webp'),
  wheel34Rear: require('../../assets/images/Wheel34Rear.webp'),
  carXray: require('../../assets/images/CarXray.webp'),
  carWiring: require('../../assets/images/CarWiring.webp'),
};
