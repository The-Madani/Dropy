/** Check actual Persian glyph rasterization, not just a font's loaded status. */
export async function probePersianTypography() {
  const family = getComputedStyle(document.documentElement).fontFamily;
  const canvas = document.createElement('canvas');
  canvas.width = 192;
  canvas.height = 160;
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('The Persian typography probe needs a 2D canvas.');
  }
  context.textAlign = 'left';
  context.direction = 'ltr';
  const samples = [];

  for (const weight of [400, 600]) {
    const font = `${weight} 64px ${family}`;
    await document.fonts.load(font, 'ٮبت');
    context.font = font;
    const render = (text: string) => {
      context.clearRect(0, 0, canvas.width, canvas.height);
      context.fillText(text, 48, 104);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      return Uint8Array.from({ length: canvas.width * canvas.height }, (_, index) =>
        pixels[index * 4 + 3] >= 64 ? 1 : 0,
      );
    };

    // Beh and teh share this dotless body. Their dots must not move the body
    // itself, a failure observed with separated-mark fonts in Linux WebKit.
    const base = render('ٮ');
    const basePixels = base.reduce((total, value) => total + value, 0);
    if (!basePixels) {
      throw new Error('The Persian font did not render a glyph body.');
    }
    const firstRow = Math.floor(base.indexOf(1) / canvas.width);
    const lastRow = Math.floor(base.lastIndexOf(1) / canvas.width);
    for (const [text, position] of [
      ['ب', 'below'],
      ['ت', 'above'],
    ] as const) {
      const dotted = render(text);
      let matched = 0;
      let dotPixels = 0;
      for (let index = 0; index < base.length; index++) {
        if (base[index] && dotted[index]) {
          matched++;
        }
        const row = Math.floor(index / canvas.width);
        if (dotted[index] && (position === 'above' ? row < firstRow : row > lastRow)) {
          dotPixels++;
        }
      }
      const bodyOverlap = matched / basePixels;
      if (bodyOverlap < 0.95 || dotPixels < 16) {
        throw new Error(
          `Persian glyph ${text} at weight ${weight} has misplaced dots or body: ` +
            `${bodyOverlap.toFixed(3)} body overlap, ${dotPixels} dot pixels.`,
        );
      }
      samples.push({ text, weight, bodyOverlap, dotPixels });
    }
  }
  return { passed: true, family, samples };
}
