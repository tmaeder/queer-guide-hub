export interface HistoricSymbolDefinition {
  id: string;
  name: string;
  era: string;
  description: string;
  /** Main silhouette on the design system's 240-unit grid. */
  path: string;
  fill: string;
  accentPath?: string;
  accentFill?: string;
  sensitivity?: 'standard' | 'adult';
}

/**
 * The canonical fifteen-mark vocabulary from Historic Symbols.dc.html.
 * Color is factual content and therefore lives in this allowlisted data file.
 * Detailed provenance lives in the Visual Culture Graph; this registry keeps
 * rendering available offline and before a database migration is deployed.
 */
export const HISTORIC_SYMBOLS: readonly HistoricSymbolDefinition[] = [
  {
    id: 'pink-triangle',
    name: 'Pink triangle',
    era: '1940s · reclaimed 1970s',
    description: 'A camp badge reclaimed in the 1970s as a protest mark.',
    path: 'M 36 64 H 204 L 120 196 Z',
    fill: '#FF1F8F',
  },
  {
    id: 'black-triangle',
    name: 'Black triangle',
    era: '1940s · reclaimed',
    description: 'A badge reclaimed as a mark of lesbian pride and solidarity.',
    path: 'M 36 64 H 204 L 120 196 Z',
    fill: '#111111',
  },
  {
    id: 'lambda',
    name: 'Lambda',
    era: '1970',
    description: 'Chosen by the New York Gay Activists Alliance as a symbol of energy and change.',
    path: 'M 74 58 L 96 58 L 172 192 M 132 118 L 88 192',
    fill: 'none',
    accentPath: 'M 74 58 L 96 58 L 172 192 M 132 118 L 88 192',
    accentFill: '#2BE05A',
  },
  {
    id: 'interlocking-gender-signs',
    name: 'Interlocking gender signs',
    era: 'Antiquity',
    description: 'Combined gender signs used for queer identities and relationships.',
    path: 'M 134 96 A 46 46 0 1 1 42 96 A 46 46 0 1 1 134 96 M 198 96 A 46 46 0 1 1 106 96 A 46 46 0 1 1 198 96 M 88 142 V 196 M 66 172 H 110 M 152 142 V 196 M 130 172 H 174',
    fill: 'none',
    accentPath:
      'M 134 96 A 46 46 0 1 1 42 96 A 46 46 0 1 1 134 96 M 198 96 A 46 46 0 1 1 106 96 A 46 46 0 1 1 198 96 M 88 142 V 196 M 66 172 H 110 M 152 142 V 196 M 130 172 H 174',
    accentFill: '#FF1F8F',
  },
  {
    id: 'labrys',
    name: 'Labrys',
    era: '1970s',
    description: 'A double-headed axe adopted as a lesbian-feminist emblem.',
    path: 'M 26 44 H 214 L 120 200 Z',
    fill: '#6B3FA0',
    accentPath:
      'M 114 98 C 92 84 68 70 48 58 C 32 84 32 140 48 166 C 68 154 92 140 114 126 Z M 126 98 C 148 84 172 70 192 58 C 208 84 208 140 192 166 C 172 154 148 140 126 126 Z',
    accentFill: '#FAFAF5',
  },
  {
    id: 'biangles',
    name: 'Biangles',
    era: '1980s',
    description: 'Overlapping triangles used as a bisexual emblem.',
    path: 'M 30 66 H 150 L 90 186 Z',
    fill: '#FF1F8F',
    accentPath: 'M 90 66 H 210 L 150 186 Z',
    accentFill: '#2E6BE6',
  },
  {
    id: 'hanky-code',
    name: 'Hanky code',
    era: '1970s',
    description: 'Bandana colour and pocket side used as a scene signal.',
    path: 'M 32 58 H 208 V 154 L 120 202 L 32 154 Z',
    fill: '#2E4A7D',
    accentPath: 'M 38 54 L 104 124 L 44 120 Z M 38 54 L 104 124 L 88 64 Z',
    accentFill: '#FF1F8F',
    sensitivity: 'adult',
  },
  {
    id: 'freedom-rings',
    name: 'Freedom rings',
    era: '1991',
    description: 'Six rings representing the rainbow flag colors.',
    path: 'M 68 120 A 26 26 0 1 1 16 120 A 26 26 0 1 1 68 120 M 99 120 A 26 26 0 1 1 47 120 A 26 26 0 1 1 99 120 M 130 120 A 26 26 0 1 1 78 120 A 26 26 0 1 1 130 120 M 162 120 A 26 26 0 1 1 110 120 A 26 26 0 1 1 162 120 M 193 120 A 26 26 0 1 1 141 120 A 26 26 0 1 1 193 120 M 224 120 A 26 26 0 1 1 172 120 A 26 26 0 1 1 224 120',
    fill: 'none',
    accentPath:
      'M 68 120 A 26 26 0 1 1 16 120 A 26 26 0 1 1 68 120 M 99 120 A 26 26 0 1 1 47 120 A 26 26 0 1 1 99 120 M 130 120 A 26 26 0 1 1 78 120 A 26 26 0 1 1 130 120 M 162 120 A 26 26 0 1 1 110 120 A 26 26 0 1 1 162 120 M 193 120 A 26 26 0 1 1 141 120 A 26 26 0 1 1 193 120 M 224 120 A 26 26 0 1 1 172 120 A 26 26 0 1 1 224 120',
    accentFill: '#FFD500',
  },
  {
    id: 'ace-ring',
    name: 'Ace ring',
    era: '2000s',
    description: 'A black ring worn on the right middle finger as an asexual signal.',
    path: 'M 162 122 A 42 42 0 1 1 78 122 A 42 42 0 1 1 162 122',
    fill: 'none',
  },
  {
    id: 'violets',
    name: 'Violets',
    era: 'Antiquity',
    description: 'A flower associated with Sappho and women’s desire.',
    path: 'M 120 210 C 120 160 96 140 74 126 M 120 210 C 120 168 146 150 168 138',
    fill: 'none',
    accentPath:
      'M 72 78 C 72 48 110 38 120 70 C 132 38 172 50 166 82 C 192 86 192 126 158 128 C 152 160 112 164 104 132 C 70 146 48 108 72 78 Z',
    accentFill: '#6B3FA0',
  },
  {
    id: 'green-carnation',
    name: 'Green carnation',
    era: '1890s',
    description: 'A flower read as a signal after Oscar Wilde’s circle wore it.',
    path: 'M 120 214 C 118 176 116 156 118 132',
    fill: 'none',
    accentPath:
      'M 82 106 L 74 84 L 96 88 L 92 62 L 112 76 L 120 50 L 130 76 L 150 62 L 146 90 L 168 86 L 158 108 L 176 122 L 150 138 L 120 146 L 90 138 L 64 122 Z',
    accentFill: '#2BE05A',
  },
  {
    id: 'pansy',
    name: 'Pansy',
    era: '1920s–30s · 2005',
    description: 'A reclaimed nightlife term and later memorial symbol.',
    path: 'M 120 122 C 82 74 42 108 70 148 C 84 168 104 170 120 156 C 136 170 156 168 170 148 C 198 108 158 74 120 122 Z',
    fill: '#FFD500',
    accentPath:
      'M 120 122 C 96 96 80 64 98 44 C 112 28 128 42 120 70 C 112 42 128 28 142 44 C 160 64 144 96 120 122 Z',
    accentFill: '#6B3FA0',
  },
  {
    id: 'lavender',
    name: 'Lavender',
    era: '1950s · reclaimed 1969',
    description: 'A color used against queer people and reclaimed by the movement.',
    path: 'M 120 216 C 118 180 112 148 104 118',
    fill: 'none',
    accentPath:
      'M 92 116 C 70 98 76 70 100 78 C 92 54 120 42 130 64 C 146 44 172 66 156 86 C 182 92 172 122 146 116 C 136 144 104 142 92 116 Z',
    accentFill: '#B58CE0',
  },
  {
    id: 'lavender-rhinoceros',
    name: 'Lavender rhinoceros',
    era: '1974 · Boston',
    description: 'A visibility symbol created for a Boston public campaign.',
    path: 'M 44 100 C 46 76 66 62 90 62 H 150 C 176 62 196 76 202 96 L 210 122 C 214 134 206 142 196 138 L 188 134 L 184 176 C 184 182 180 186 174 186 H 162 C 156 186 152 182 152 176 V 160 H 100 V 176 C 100 182 96 186 90 186 H 78 C 72 186 68 182 68 176 L 66 132 C 52 128 44 116 44 100 Z',
    fill: '#B58CE0',
    accentPath: 'M 202 100 C 212 82 222 64 232 48 C 236 74 228 106 212 124 Z',
    accentFill: '#B58CE0',
  },
  {
    id: 'safe-space-triangle',
    name: 'Safe-space triangle',
    era: '1990s',
    description: 'A mark used to identify rooms intended as safer spaces.',
    path: 'M 206 120 A 86 86 0 1 1 34 120 A 86 86 0 1 1 206 120',
    fill: '#111111',
    accentPath: 'M 62 84 H 178 L 120 176 Z',
    accentFill: '#FF1F8F',
  },
] as const;

export const historicSymbolById = new Map(HISTORIC_SYMBOLS.map((symbol) => [symbol.id, symbol]));
