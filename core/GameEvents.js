// BUDALA — Olay yayıncısı (gözlemci deseni)
// Oyun motoru "zar atıldı", "tur bitti" gibi olayları duyurur; kayıt, ekran, ses gibi parçalar dinler.
// Böylece motor kayıttan ya da ekrandan habersiz kalır (DIP).

export const GameEvent = Object.freeze({
  DICE_ROLLED: 'zar_atildi',
  FATE_CHOSEN: 'kader_secildi',
  CARD_DRAWN: 'kart_cekildi',
  CARD_RESOLVED: 'kart_cozuldu',
  CARD_FINISHED: 'kart_kapandi',
  MOVED: 'yurundu',             // yürüyüş ilerledi / yön seçildi / eşya bırakıldı
  MAP_CHANGED: 'harita_degisti', // kartın harita etkisi uygulandı (ışınlanma, bölge açma...)
  ITEM_CHANGED: 'esya_degisti',  // eşya kullanıldı / alındı / fazla yük bırakıldı
  TURN_ENDED: 'tur_bitti',
  GAME_OVER: 'oyun_bitti'
});

export class GameEvents {
  #listeners = new Map();

  // Dinleyici ekler; çağrılınca dinlemeyi bırakan fonksiyon döndürür
  on(eventName, handler) {
    if (!this.#listeners.has(eventName)) this.#listeners.set(eventName, new Set());
    this.#listeners.get(eventName).add(handler);
    return () => this.#listeners.get(eventName)?.delete(handler);
  }

  emit(eventName, payload) {
    for (const handler of this.#listeners.get(eventName) ?? []) {
      try {
        handler(payload);
      } catch (error) {
        // Bir dinleyicinin hatası oyunu durdurmasın
        console.error(`"${eventName}" dinleyicisinde hata:`, error);
      }
    }
  }
}
