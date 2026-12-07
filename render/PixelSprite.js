// BUDALA — Piksel sprite çizici
// Karakterleri harf matrisinden çizer: her harf bir renk, '.' boş. Resim dosyası gerekmez.
// Aynı matris farklı paletle ikinci oyuncuya dönüşür (Open/Closed: yeni karakter = yeni matris).

export class PixelSprite {
  // rows: eşit uzunlukta metin satırları, palette: { harf: '#renk' }
  constructor(rows, palette) {
    const width = rows[0]?.length ?? 0;
    rows.forEach((row, i) => {
      if (row.length !== width) throw new Error(`Sprite satırı ${i} uzunluğu ${row.length}, beklenen ${width}`);
    });
    this.rows = rows;
    this.palette = palette;
    this.width = width;
    this.height = rows.length;
  }

  // Aynı şekli başka renklerle döndürür (ör. ikinci oyuncu)
  withPalette(overrides) {
    return new PixelSprite(this.rows, { ...this.palette, ...overrides });
  }

  // Canvas'a çizer; scale = bir pikselin ekrandaki kenar uzunluğu
  drawTo(ctx, x, y, scale = 4) {
    for (let r = 0; r < this.height; r++) {
      for (let c = 0; c < this.width; c++) {
        const color = this.palette[this.rows[r][c]];
        if (!color) continue;
        ctx.fillStyle = color;
        ctx.fillRect(x + c * scale, y + r * scale, scale, scale);
      }
    }
  }
}
