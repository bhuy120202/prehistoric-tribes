export const HD_SPRITE_MANIFEST = {
  // Player buildings (all 12 classic 2008 structures + construction)
  chief_hut: 'chief_hut.png',
  hut: 'hut.png',
  store: 'store.png',
  kitchen: 'kitchen.png',
  armoury: 'armoury.png',
  gym: 'gym.png',
  range: 'range.png',
  disco: 'disco.png',
  sanctuary: 'sanctuary.png',
  tower: 'tower.png',
  pia: 'pia.png',
  nursery: 'nursery.png',
  construction: 'construction.png',

  // Enemy camp buildings
  enemy_chief_hut: 'enemy_chief_hut.png',
  enemy_war_hut: 'enemy_war_hut.png',

  // Nature & resource props
  palm_tree: 'palm_tree.png',
  jungle_tree: 'jungle_tree.png',
  rock_pile: 'rock_pile.png',
  berry_bush: 'berry_bush.png',
  meat_drop: 'meat_drop.png',
  mushroom_cluster: 'mushroom_cluster.png',

  // Player villagers & wildlife
  male_worker: 'male_worker.png',
  female_worker: 'female_worker.png',
  male_club: 'male_club.png',
  male_spear: 'male_spear.png',
  baby: 'baby.png',
  mammoth: 'mammoth.png',
  tiger: 'tiger.png',
  boar: 'boar.png',
  deer: 'deer.png',
  fish: 'fish.png',

  // Cannibal enemies
  cannibal_club: 'cannibal_club.png',
  cannibal_spear: 'cannibal_spear.png',
  cannibal_brute: 'cannibal_brute.png',

  // Seamless hand-painted terrain tiles & environmental props
  tile_grass: 'tile_grass.png',
  tile_dirt: 'tile_dirt.png',
  cliff_ridge: 'cliff_ridge.png',
  cliff_outcrop: 'cliff_outcrop.png',
  fern_bush: 'fern_bush.png',
  palm_shrub: 'palm_shrub.png',
  pebble_group: 'pebble_group.png',
  water_lilies: 'water_lilies.png',
};

const TERRAIN_KEYS = new Set([
  'tile_grass',
  'tile_dirt',
  'mushroom_cluster',
  'fern_bush',
  'palm_shrub',
  'pebble_group',
  'water_lilies',
]);
const BASE_PATH = './assets/sprites/';

const imageCache = new Map();
const listeners = new Set();
let started = false;
let assetVersion = 0;
let terrainVersion = 0;
let terrainPending = TERRAIN_KEYS.size;

export function getHdSpriteUrl(key) {
  const file = HD_SPRITE_MANIFEST[key];
  return file ? `${BASE_PATH}${file}` : '';
}

export function getHdImage(key) {
  const img = imageCache.get(key);
  if (!img) return null;
  if (img.complete && img.naturalWidth > 0) return img;
  return null;
}

export function getHdAssetVersion() {
  return assetVersion;
}

export function getHdTerrainVersion() {
  return terrainVersion;
}

// The terrain is baked into one big canvas, so rebuild it once when all its images are in, not once per image
function settleTerrainImage(key) {
  if (TERRAIN_KEYS.has(key) && --terrainPending === 0) terrainVersion += 1;
}

export function getHdLoadStats() {
  const total = Object.keys(HD_SPRITE_MANIFEST).length;
  let ready = 0;
  for (const key of Object.keys(HD_SPRITE_MANIFEST)) {
    if (getHdImage(key)) ready += 1;
  }
  return { ready, total };
}

export function loadHdAssets(onAssetLoaded = null) {
  if (typeof onAssetLoaded === 'function') {
    listeners.add(onAssetLoaded);
  }
  const total = Object.keys(HD_SPRITE_MANIFEST).length;
  if (typeof Image === 'undefined') {
    return { total, readyCount: 0, get: getHdImage };
  }
  if (started) {
    return { total, readyCount: getHdLoadStats().ready, get: getHdImage };
  }
  started = true;

  for (const [key, file] of Object.entries(HD_SPRITE_MANIFEST)) {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      assetVersion += 1;
      settleTerrainImage(key);
      for (const cb of listeners) {
        try {
          cb(key, img);
        } catch {
          // ignore listener errors
        }
      }
    };
    img.onerror = () => {
      // Fall back gracefully to procedural pixelArt sprites
      settleTerrainImage(key);
    };
    img.src = `${BASE_PATH}${file}`;
    imageCache.set(key, img);
  }

  return { total, readyCount: getHdLoadStats().ready, get: getHdImage };
}
