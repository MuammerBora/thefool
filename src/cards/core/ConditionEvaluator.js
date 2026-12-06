/**
 * Koşul Değerlendirici (Single Responsibility Principle)
 * Gizli seçenek (D) ve sonuç içi koşulların (kosul / kosullu) değerlendirilmesinden sorumludur.
 */
export class ConditionEvaluator {
  static matches(kosul, playerState) {
    if (!kosul || typeof kosul !== 'object') return true;

    const izler = playerState.defter?.izler ?? [];
    const yukler = playerState.maneviYukler ?? [];

    const hasToken = (token) => {
      if (token.startsWith('İZ: ')) {
        const izAdi = token.slice(4).trim();
        return izler.includes(izAdi) || izler.includes(`${izAdi} İzi`);
      }
      if (token.startsWith('YÜK: ')) {
        const yukAdi = token.slice(5).trim();
        return yukler.includes(yukAdi);
      }
      return false;
    };

    if (Array.isArray(kosul.herhangi)) {
      return kosul.herhangi.some(hasToken);
    }
    if (Array.isArray(kosul.hepsi)) {
      return kosul.hepsi.every(hasToken);
    }
    if (typeof kosul.en_az_yuk === 'number') {
      return yukler.length >= kosul.en_az_yuk;
    }
    if (typeof kosul.en_az_farkli_iz === 'number') {
      return new Set(izler).size >= kosul.en_az_farkli_iz;
    }
    return true;
  }
}
