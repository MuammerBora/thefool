// BUDALA — Harita grafiği
// map.json'ı okunabilir bir ağa çevirir: düğümler (kavşak/yerleşim/son nokta), yollar ve kutular.
// Kural yoktur, sadece "harita neye benziyor" sorusunu yanıtlar (SRP).
// Hareket kuralları ileride MovementEngine'de (FAZ 4) bu sınıfı kullanacak.

export const TileType = Object.freeze({
  PLAIN: 'plain',     // boş kutu
  CHANCE: 'sans',     // (x) şans
  MERCHANT: 'tuccar', // {x} tüccar
  ALIGNMENT: 'yonelim', // <x> Alageyik / Kurt
  NODE: 'node',       // kavşak / yerleşim
  END: 'end'          // x# son nokta
});

export const RoadKind = Object.freeze({
  ROAD: 'road',
  MOUNTAIN: 'mountain',
  BRIDGE: 'bridge'
});

export class MapGraph {
  #raw;
  #aliasToId = new Map();   // takma ad -> kanonik düğüm kimliği
  #roads = new Map();       // yol kodu -> yol bilgisi
  #tiles = new Map();       // kutu kimliği -> kutu bilgisi (düğümler hariç)
  #roadsAtNode = new Map(); // düğüm -> o düğüme bağlı yol/köprü kodları

  constructor(rawMap) {
    this.#raw = rawMap;
    this.#indexNodes();
    this.#indexRoads();
    this.#indexLinks();
    this.splits = [...(rawMap.splits ?? [])];
    this.rerouted = [...(rawMap.rerouted ?? [])];
    this.openOneWay = new Set(); // (FAZ 11.9) eve dönen yolcu varken tek yönlü ev yolu iki yönlü olur (MovementEngine ayarlar)
    this.regions = [...(rawMap.bolgeler ?? [])]; // FAZ 11 bölgeleri (yalnız çizim; Harita 2.6)
    this.rivers = [...(rawMap.irmaklar ?? [])];
    this.boatRoutes = [...(rawMap.sandal_rotalari ?? [])];
    this.regionReveals = [...(rawMap.acilislar ?? [])];
    this.decor = [...(rawMap.dekor ?? [])]; // göl, orman gibi yalnız çizim süsleri (Harita 2.5) // ucu değişen yollar (Harita 2.3) // ikiye bölünen yollar (eski kayıtları taşımak için)
  }

  // Düğümleri ve takma adlarını kaydeder
  #indexNodes() {
    for (const [id, node] of Object.entries(this.#raw.nodes)) {
      this.#aliasToId.set(id, id);
      for (const alias of node.aliases ?? []) this.#aliasToId.set(alias, id);
      this.#roadsAtNode.set(id, []);
    }
  }

  // Yolları ve ara kutuları kaydeder
  #indexRoads() {
    for (const [code, road] of Object.entries(this.#raw.roads)) {
      const from = this.canonicalId(road.from);
      const to = this.canonicalId(road.to);
      const middleTiles = road.tiles.slice(0, -1).map((t) => ({
        id: t.id,
        n: t.n,
        type: t.type,
        roadCode: code
      }));
      for (const tile of middleTiles) this.#tiles.set(tile.id, tile);

      this.#roads.set(code, {
        code,
        kind: road.kind,
        region: road.region,
        from,
        to,
        steps: road.steps,
        oneWay: Boolean(road.tek_yonlu),
        street: Boolean(road.sokak),
        inner: Boolean(road.ic),
        hoop: road.hoop ?? null, // ilk geçişte yolcuyu durduran konuşma (Mimar Selim Bey) // şehrin iç sokağı (Harita 2.4): girince o tur −1 hareket, kalabalık, şehir olayları // Mibo sokağı (Harita 2.3): kapı yok, mahalleye girmek enerji almaz
        shape: road.shape ?? null, // 'zigzag': U / ters U çizen yol (çizim)
        bridgesAfterTile: [...(road.bridges_after_tile ?? [])],
        biome: road.biome,
        middleTiles,
        rawTiles: road.tiles
      });
      this.#roadsAtNode.get(from)?.push(code);
      this.#roadsAtNode.get(to)?.push(code);
    }
  }

  // 0 adımlı köprü bağlantılarını (SRRD gibi) yol gibi kaydeder
  #indexLinks() {
    for (const link of this.#raw.links ?? []) {
      const from = this.canonicalId(link.a);
      const to = this.canonicalId(link.b);
      this.#roads.set(link.id, {
        code: link.id,
        kind: RoadKind.BRIDGE,
        region: null,
        from,
        to,
        steps: 0,
        oneWay: false,
        bridgesAfterTile: [],
        biome: null,
        middleTiles: [],
        rawTiles: []
      });
      this.#roadsAtNode.get(from)?.push(link.id);
      this.#roadsAtNode.get(to)?.push(link.id);
    }
  }

  // Takma adı kanonik kimliğe çevirir (LS20 -> S10). Bilinmiyorsa null.
  canonicalId(id) {
    return this.#aliasToId.get(id) ?? null;
  }

  get meta() {
    return this.#raw.meta;
  }

  get startNodeId() {
    return 'START';
  }

  getNode(id) {
    const canonical = this.canonicalId(id);
    return canonical ? { id: canonical, ...this.#raw.nodes[canonical] } : null;
  }

  getRoad(code) {
    return this.#roads.get(code) ?? null;
  }

  getTile(id) {
    return this.#tiles.get(id) ?? null;
  }

  allNodeIds() {
    return Object.keys(this.#raw.nodes);
  }

  allRoads() {
    return [...this.#roads.values()];
  }

  allTiles() {
    return [...this.#tiles.values()];
  }

  // Düğüme bağlı tüm yol kodları
  roadsAt(nodeId) {
    return [...(this.#roadsAtNode.get(this.canonicalId(nodeId)) ?? [])];
  }

  // Bir düğümden çıkılabilen yollar (tek yönlü yolun ters ucu hariç)
  exitsFrom(nodeId) {
    const id = this.canonicalId(nodeId);
    return this.roadsAt(id)
      .map((code) => this.getRoad(code))
      .filter((road) => !(road.oneWay && !this.openOneWay.has(road.code) && road.to === id && road.from !== id))
      .map((road) => ({ code: road.code, toward: road.from === id ? road.to : road.from }));
  }

  // Yolu verilen düğümden yürürken sırayla basılan kutular (başlangıç düğümü hariç, varış düğümü dahil)
  pathFrom(roadCode, fromNodeId) {
    const road = this.getRoad(roadCode);
    const from = this.canonicalId(fromNodeId);
    if (!road || (road.from !== from && road.to !== from)) {
      throw new Error(`${roadCode} yolu ${fromNodeId} düğümüne bağlı değil.`);
    }
    const forward = road.from === from;
    if (!forward && road.oneWay && !this.openOneWay.has(road.code)) {
      throw new Error(`${roadCode} tek yönlü; ${fromNodeId} tarafından girilemez.`);
    }
    const middle = road.middleTiles.map((t) => t.id);
    const ordered = forward ? middle : [...middle].reverse();
    return [...ordered, forward ? road.to : road.from];
  }
}
