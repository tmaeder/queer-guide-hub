/**
 * Colours baked into an exported profile QR code (a PNG/SVG the member saves or
 * prints). They are artifact colours, independent of the site theme, so they are
 * concrete hex values; the canvas and the QR renderer cannot read CSS variables.
 * Values match the brand ink, paper and pink track (see src/index.css).
 */
export const QR_INK = '#111111';
export const QR_PAPER = '#FAFAF5';
export const QR_MARKER = '#FF1F8F';
