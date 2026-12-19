import { ring } from './iconKit.ts';
import type { TransitIconName } from './transitIconPaths';

/** Common interface and discovery glyphs on the shared 100-unit grid. */
export const SITE_ICON_ARTWORK: Partial<Record<TransitIconName, string>> = {
  search: `${ring(42, 42, 25)} M 60 60 L 83 83`,
  filter: 'M 16 22 H 84 L 58 51 V 73 L 42 82 V 51 Z',
  tune: `M 16 32 H 32 M 48 32 H 84 M 16 68 H 52 M 68 68 H 84 ${ring(40, 32, 8)} ${ring(60, 68, 8)}`,
  close: 'M 27 27 L 73 73 M 73 27 L 27 73',
  check: 'M 21 51 L 41 71 L 80 31',
  plus: 'M 50 21 V 79 M 21 50 H 79',
  minus: 'M 21 50 H 79',
  'arrow-right': 'M 18 50 H 80 M 55 25 L 80 50 L 55 75',
  'arrow-left': 'M 82 50 H 20 M 45 25 L 20 50 L 45 75',
  'arrow-up': 'M 50 82 V 20 M 25 45 L 50 20 L 75 45',
  'arrow-down': 'M 50 18 V 80 M 25 55 L 50 80 L 75 55',
  'chevron-right': 'M 38 25 L 63 50 L 38 75',
  'chevron-left': 'M 62 25 L 37 50 L 62 75',
  'chevron-up': 'M 25 62 L 50 37 L 75 62',
  'chevron-down': 'M 25 38 L 50 63 L 75 38',
  external:
    'M 53 18 H 82 V 47 M 82 18 L 44 56 M 42 24 H 25 Q 17 24 17 32 V 76 Q 17 84 25 84 H 68 Q 76 84 76 76 V 58',
  menu: 'M 17 28 H 83 M 17 50 H 83 M 17 72 H 83',
  more: `${ring(24, 50, 2)} ${ring(50, 50, 2)} ${ring(76, 50, 2)}`,
  'near-you': `M 75 39 C 75 59 50 84 50 84 S 25 59 25 39 A 25 25 0 0 1 75 39 Z ${ring(50, 39, 8)}`,
  locate: `${ring(50, 50, 28)} ${ring(50, 50, 10)} M 50 13 V 22 M 50 78 V 87 M 13 50 H 22 M 78 50 H 87`,
  compass: `${ring(50, 50, 34)} M 65 35 L 57 57 L 35 65 L 43 43 Z`,
  globe: `${ring(50, 50, 34)} M 16 50 H 84 M 50 16 C 30 31 30 69 50 84 C 70 69 70 31 50 16 Z`,
  map: 'M 15 27 L 38 17 L 62 27 L 85 17 V 73 L 62 83 L 38 73 L 15 83 Z M 38 17 V 73 M 62 27 V 83',
  route: `${ring(24, 73, 8)} ${ring(76, 27, 8)} M 32 73 H 64 A 12 12 0 0 0 64 49 H 37 A 11 11 0 0 1 37 27 H 68`,
  'home-base': 'M 14 48 L 50 17 L 86 48 M 23 41 V 82 H 77 V 41 M 42 82 V 59 H 58 V 82',
  events:
    'M 26 26 H 74 Q 82 26 82 34 V 75 Q 82 83 74 83 H 26 Q 18 83 18 75 V 34 Q 18 26 26 26 Z M 33 17 V 34 M 67 17 V 34 M 18 44 H 82 M 35 59 H 44 M 56 59 H 65 M 35 70 H 44',
  tag: `M 17 17 H 47 L 84 54 Q 87 57 84 60 L 60 84 Q 57 87 54 84 L 17 47 Z ${ring(32, 32, 4)}`,
  ticket:
    'M 15 29 H 85 V 41 A 9 9 0 0 0 85 59 V 71 H 15 V 59 A 9 9 0 0 0 15 41 Z M 62 36 V 42 M 62 48 V 52 M 62 58 V 64',
  profile: `${ring(50, 33, 15)} M 21 81 V 73 A 17 17 0 0 1 38 56 H 62 A 17 17 0 0 1 79 73 V 81`,
  community: `${ring(39, 33, 13)} M 15 79 V 71 A 16 16 0 0 1 31 55 H 47 A 16 16 0 0 1 63 71 V 79 M 65 21 A 13 13 0 0 1 65 46 M 72 56 Q 85 59 85 72 V 79`,
  chat: 'M 29 21 H 71 A 13 13 0 0 1 84 34 V 57 A 13 13 0 0 1 71 70 H 41 L 19 82 V 63 A 13 13 0 0 1 16 55 V 34 A 13 13 0 0 1 29 21 Z M 33 39 H 67 M 33 52 H 58',
  alerts:
    'M 50 18 C 38 18 30 27 30 40 V 51 Q 30 62 22 68 H 78 Q 70 62 70 51 V 40 C 70 27 62 18 50 18 Z M 42 81 Q 50 87 58 81',
  hours: `${ring(50, 50, 33)} M 50 29 V 50 L 64 59`,
  library:
    'M 50 29 Q 33 17 15 22 V 74 Q 33 69 50 80 Q 67 69 85 74 V 22 Q 67 17 50 29 Z M 50 29 V 80',
  news: 'M 21 18 H 73 V 74 A 8 8 0 0 0 89 74 V 34 H 73 M 81 82 H 29 A 8 8 0 0 1 21 74 V 18 M 33 34 H 61 M 33 48 H 61 M 33 62 H 53',
  shop: 'M 23 33 H 77 L 83 82 H 17 Z M 37 39 V 30 A 13 13 0 0 1 63 30 V 39',
  housing: 'M 16 28 V 79 M 16 68 H 84 M 16 43 H 70 Q 84 43 84 55 V 79 M 38 43 V 68 M 24 52 H 30',
  nightlife: 'M 17 21 H 83 L 50 57 Z M 50 57 V 81 M 34 81 H 66 M 31 37 H 69',
  restaurant:
    'M 25 17 V 36 Q 25 45 35 45 Q 45 45 45 36 V 17 M 35 17 V 83 M 73 17 Q 58 26 58 49 H 73 V 83 Z',
  cafe: 'M 18 31 H 68 V 51 A 18 18 0 0 1 50 69 H 36 A 18 18 0 0 1 18 51 Z M 68 35 H 74 A 10 10 0 0 1 74 55 H 67 M 15 81 H 78',
  disco: `${ring(50, 53, 29)} M 50 13 V 24 M 50 24 C 35 37 35 69 50 82 C 65 69 65 37 50 24 M 21 53 H 79`,
  theater:
    'M 19 21 Q 50 34 81 21 V 48 Q 81 71 50 84 Q 19 71 19 48 Z M 32 43 H 40 M 60 43 H 68 M 37 61 Q 50 71 63 61',
  gallery: 'M 19 21 H 81 V 79 H 19 Z M 19 68 L 40 47 L 54 60 L 66 49 L 81 64',
  outdoor: 'M 14 78 L 43 27 L 57 51 L 66 36 L 86 78 Z M 33 44 L 43 51 L 52 43',
  health: 'M 38 18 H 62 V 38 H 82 V 62 H 62 V 82 H 38 V 62 H 18 V 38 H 38 Z',
  'info-point': `${ring(50, 50, 34)} ${ring(50, 34, 2)} M 50 48 V 68`,
  help: `${ring(50, 50, 34)} M 39 38 A 11 11 0 1 1 56 48 Q 50 52 50 57 ${ring(50, 69, 2)}`,
  mail: 'M 17 26 H 83 V 74 H 17 Z M 17 29 L 50 53 L 83 29',
  link: 'M 43 31 L 53 21 A 17 17 0 0 1 77 45 L 67 55 M 57 69 L 47 79 A 17 17 0 0 1 23 55 L 33 45 M 38 62 L 62 38',
  share: `${ring(23, 50, 8)} ${ring(76, 23, 8)} ${ring(76, 77, 8)} M 30 46 L 69 27 M 30 54 L 69 73`,
  image: `M 18 21 H 82 V 79 H 18 Z ${ring(61, 39, 7)} M 18 67 L 38 47 L 68 79`,
  lock: 'M 24 45 H 76 V 82 H 24 Z M 35 45 V 32 A 15 15 0 0 1 65 32 V 45 M 50 60 V 68',
  'shield-check': 'M 50 16 L 79 27 V 47 Q 79 70 50 84 Q 21 70 21 47 V 27 Z M 36 49 L 46 59 L 65 39',
  bookmark: 'M 28 17 H 72 V 83 L 50 67 L 28 83 Z',
  saved: 'M 50 82 L 21 53 A 18 18 0 0 1 47 28 L 50 31 L 53 28 A 18 18 0 0 1 79 53 Z',
  star: 'M 50 14 L 61 37 L 86 41 L 68 59 L 72 84 L 50 72 L 28 84 L 32 59 L 14 41 L 39 37 Z',
};
