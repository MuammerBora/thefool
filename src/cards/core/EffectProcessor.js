/**
 * Etki İşlemcisi (SRP, OCP, Dependency Inversion Principle)
 * Kart sonuçlarındaki etkileri (kaynak, islem, takas, kosullu) strateji haritası ile
 * oyun durumuna uygular. Yeni bir işlem tipi eklendiğinde registerOperation() ile genişletilebilir.
 */
export class EffectProcessor {
  constructor() {
    this.operationHandlers = new Map();
    this.#registerDefaultOperations();
  }

  registerOperation(name, handler) {
    this.operationHandlers.set(name, handler);
  }

  #registerDefaultOperations() {
    this.registerOperation('etki_yok', () => ({ tur: 'etki_yok' }));

    this.registerOperation('defter', (effect, playerState) => {
      playerState.defter ??= { izler: [] };
      const iz = effect.kayit.replace(/ İzi$/, '');
      if (!playerState.defter.izler.includes(iz)) {
        playerState.defter.izler.push(iz);
      }
      return { tur: 'defter', kayit: effect.kayit };
    });

    this.registerOperation('manevi_yuk', (effect, playerState) => {
      playerState.maneviYukler ??= [];
      if (!playerState.maneviYukler.includes(effect.etiket)) {
        playerState.maneviYukler.push(effect.etiket);
      }
      return { tur: 'manevi_yuk', etiket: effect.etiket };
    });

    this.registerOperation('manevi_yuk_sil', (effect, playerState) => {
      playerState.maneviYukler ??= [];
      if (effect.tumu) {
        const silinenler = [...playerState.maneviYukler];
        playerState.maneviYukler = [];
        return { tur: 'manevi_yuk_sil', silinenler };
      }
      if (Array.isArray(effect.liste)) {
        const idx = playerState.maneviYukler.findIndex((y) => effect.liste.includes(y));
        if (idx !== -1) {
          const [silinen] = playerState.maneviYukler.splice(idx, 1);
          return { tur: 'manevi_yuk_sil', silinen };
        }
      }
      return { tur: 'manevi_yuk_sil', bekliyorSecim: Boolean(effect.secimli) };
    });

    this.registerOperation('manevi_yuk_secim', (effect) => ({
      tur: 'manevi_yuk_secim_gerekli',
      secenekler: effect.secenekler
    }));

    this.registerOperation('secim', (effect) => ({
      tur: 'secim_gerekli',
      secenekler: effect.secenekler
    }));

    const passthroughOps = [
      'adim', 'bolge_goster', 'hareket_zari_bonus', 'sonraki_kader_zarini_sec',
      'bohca_kapasitesi', 'gecici_yuk_kapasitesi', 'dag_limiti_bonus',
      'komsu_yola_gecis', 'rastgele_kavsaka_isinlan', 'gizli_gecit_ac',
      'pasif_tur_etkisi', 'sonraki_talihsizlik_yok_say', 'sonraki_kopru_limit_yok',
      'gecici_olumsuz_durumlari_sil', 'aktif_at_kaybi', 'kayip_esya_geri'
    ];
    for (const op of passthroughOps) {
      this.registerOperation(op, (effect) => ({ tur: op, ...effect }));
    }
  }

  apply(resolvedCardOutput, playerState) {
    const result = resolvedCardOutput.result;
    const logs = [];
    playerState.kaynaklar ??= {};

    for (const effect of result.etkiler ?? []) {
      if (effect.kaynak) {
        const current = playerState.kaynaklar[effect.kaynak] ?? 0;
        const next = Math.max(0, current + effect.delta);
        playerState.kaynaklar[effect.kaynak] = next;
        logs.push({ tur: 'kaynak', kaynak: effect.kaynak, delta: effect.delta, yeniDeger: next });
      } else if (effect.islem) {
        const handler = this.operationHandlers.get(effect.islem);
        if (!handler) {
          throw new Error(`Tanımsız etki işlemi: ${effect.islem}`);
        }
        logs.push(handler(effect, playerState));
      }
    }

    if (result.takas) {
      logs.push({ tur: 'takas', takas: result.takas });
    }
    return logs;
  }
}
