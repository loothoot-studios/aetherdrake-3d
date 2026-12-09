import * as THREE from 'three';
import { ELEMENTS } from '../data/elements.js';
import { RARITIES } from '../data/rarities.js';
import { getSpeciesById } from '../data/dragons.js';
import { eventBus } from '../core/EventBus.js';
import { assetPool } from './AssetPool.js';

// Objetos temporales pre-asignados a nivel de módulo (CERO alocaciones en update/render)
const _tmpPos = new THREE.Vector3();
const _tmpColA = new THREE.Color();
const _tmpColB = new THREE.Color();
const _tmpMat4 = new THREE.Matrix4();
const _tmpVec = new THREE.Vector3();
const _tmpEuler = new THREE.Euler();
const _tmpQuat = new THREE.Quaternion();
const _tmpScl = new THREE.Vector3();

const _stats = {
  activeDragons: 0,
  activeEggs: 0,
};

let _scene = null;
let _islandRenderer = null;
let _buildingRenderer = null;
let _rootGroup = null;
let _elapsedSec = 0;

/** @type {Map<string, object>} */
const _dragons = new Map();
/** @type {Map<string, object>} */
const _eggs = new Map();
/** @type {Map<string, object>} */
const _breedingOrbs = new Map();
/** @type {Map<string, object>} */
const _hatcheryPedestals = new Map();
/** @type {Map<string, string>} */
const _habitatLastRoot = new Map();
/** @type {Array<() => void>} */
const _unsubscribers = [];

// Posiciones locales fijas para 4 pedestales alrededor de la Torre de Incubación (2x2)
const HATCHERY_SLOT_OFFSETS = [
  { x: -1.24, y: 0.44, z: 0.72 },
  { x: -0.44, y: 0.44, z: 1.30 },
  { x: 0.58, y: 0.44, z: 1.26 },
  { x: 1.32, y: 0.44, z: 0.40 },
];

function hash2D(a, b, seed = 409) {
  let n = Math.imul(a * 374761393 + b * 668265263 + seed * 1442695041, 1274126177);
  n = (n ^ (n >>> 13)) >>> 0;
  return (n % 10000) / 10000;
}

function getStageFromLevel(level) {
  const lv = Number(level) || 1;
  if (lv >= 15) return 'adult';
  if (lv >= 5) return 'juvenile';
  return 'baby';
}

function mixHex(hexA, hexB, t) {
  _tmpColA.setHex(hexA);
  _tmpColB.setHex(hexB);
  _tmpColA.lerp(_tmpColB, t);
  return _tmpColA.getHex();
}

function scaleHex(hex, factor) {
  _tmpColA.setHex(hex);
  _tmpColA.multiplyScalar(factor);
  return _tmpColA.getHex();
}

function computeDragonPalette(species) {
  const elems = Array.isArray(species?.elements) && species.elements.length > 0
    ? species.elements
    : ['tierra'];
  const elem0 = ELEMENTS[elems[0]] || ELEMENTS.tierra;
  const elem1 = elems[1] ? (ELEMENTS[elems[1]] || elem0) : null;
  const rarityCfg = RARITIES[species?.rarity] || RARITIES.C;

  const primary = elem0.hex;
  const primaryAccent = elem0.accentHex;
  const secondary = elem1 ? elem1.hex : primaryAccent;
  const secondaryAccent = elem1 ? elem1.accentHex : primaryAccent;
  const belly = mixHex(primary, 0xf5efe4, 0.46);
  const darkTone = scaleHex(primary, 0.62);
  const rarityHex = rarityCfg.hex;

  let hornHex = 0xebe3d5;
  if (species?.rarity === 'L' || species?.rarity === 'H') {
    hornHex = 0xfde047;
  } else if (species?.rarity === 'E' || species?.rarity === 'VR') {
    hornHex = secondaryAccent;
  } else if (elems[0] === 'hielo' || elems[0] === 'eter') {
    hornHex = primaryAccent;
  }

  return {
    primary,
    primaryAccent,
    secondary,
    secondaryAccent,
    belly,
    darkTone,
    rarityHex,
    hornHex,
    eyeDark: 0x0b1020,
    eyeGlint: 0xffffff,
  };
}

/**
 * Une primitivas coloreadas en una sola BufferGeometry no indexada facetada.
 */
function mergeColoredParts(parts) {
  if (!parts || parts.length === 0) {
    const empty = new THREE.BufferGeometry();
    empty.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3));
    empty.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(0), 3));
    empty.setAttribute('color', new THREE.BufferAttribute(new Float32Array(0), 3));
    return empty;
  }

  const prepared = [];
  let totalVerts = 0;

  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const g = p.geom.index ? p.geom.toNonIndexed() : p.geom.clone();
    _tmpVec.set(p.x || 0, p.y || 0, p.z || 0);
    _tmpEuler.set(p.rx || 0, p.ry || 0, p.rz || 0);
    _tmpQuat.setFromEuler(_tmpEuler);
    _tmpScl.set(
      Math.max(0.001, p.sx ?? 1),
      Math.max(0.001, p.sy ?? 1),
      Math.max(0.001, p.sz ?? 1)
    );
    _tmpMat4.compose(_tmpVec, _tmpQuat, _tmpScl);
    g.applyMatrix4(_tmpMat4);
    g.computeVertexNormals();

    const vCount = g.attributes.position.count;
    totalVerts += vCount;
    prepared.push({ g, vCount, colorHex: p.color, jitter: p.jitter || 0 });
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);

  let offset = 0;
  for (let i = 0; i < prepared.length; i++) {
    const { g, vCount, colorHex, jitter } = prepared[i];
    positions.set(g.attributes.position.array, offset * 3);
    normals.set(g.attributes.normal.array, offset * 3);

    _tmpColA.setHex(colorHex);
    for (let v = 0; v < vCount; v++) {
      const triIdx = Math.floor(v / 3);
      const shade = jitter > 0 ? 1 + (hash2D(triIdx, i, 61) - 0.5) * jitter : 1;
      const dst = (offset + v) * 3;
      colors[dst] = Math.max(0, Math.min(1, _tmpColA.r * shade));
      colors[dst + 1] = Math.max(0, Math.min(1, _tmpColA.g * shade));
      colors[dst + 2] = Math.max(0, Math.min(1, _tmpColA.b * shade));
    }

    offset += vCount;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  merged.computeBoundingSphere();
  merged.computeBoundingBox();
  return merged;
}

/**
 * Construye piezas de cuernos según species.visual.hornType relativo al origen de la cabeza.
 */
function appendHornParts(parts, prims, hornType, palette, headPos, headScl, isBaby) {
  const { cone, oct, box } = prims;
  const hScl = isBaby ? 0.62 : 1.0;
  const hx = headPos.x;
  const hy = headPos.y;
  const hz = headPos.z;
  const hs = headScl;

  if (hornType === 'curved') {
    for (let side = -1; side <= 1; side += 2) {
      parts.push({
        geom: cone,
        color: palette.hornHex,
        x: hx + side * 0.12 * hs,
        y: hy + 0.18 * hs,
        z: hz - 0.04 * hs,
        rx: -0.55,
        rz: -side * 0.35,
        sx: 0.72 * hScl,
        sy: 1.15 * hScl,
        sz: 0.72 * hScl,
        jitter: 0.05,
      });
      parts.push({
        geom: cone,
        color: palette.primaryAccent,
        x: hx + side * 0.19 * hs,
        y: hy + 0.30 * hs,
        z: hz - 0.18 * hs,
        rx: -1.15,
        rz: -side * 0.2,
        sx: 0.50 * hScl,
        sy: 1.05 * hScl,
        sz: 0.50 * hScl,
        jitter: 0.05,
      });
    }
  } else if (hornType === 'crest') {
    parts.push({
      geom: box,
      color: palette.secondaryAccent,
      x: hx,
      y: hy + 0.16 * hs,
      z: hz - 0.12 * hs,
      rx: -0.42,
      sx: 0.24 * hScl,
      sy: 0.75 * hScl,
      sz: 1.15 * hScl,
      jitter: 0.06,
    });
    for (let side = -1; side <= 1; side += 2) {
      parts.push({
        geom: cone,
        color: palette.primaryAccent,
        x: hx + side * 0.14 * hs,
        y: hy + 0.08 * hs,
        z: hz - 0.14 * hs,
        rx: -1.05,
        rz: -side * 0.45,
        sx: 0.48 * hScl,
        sy: 1.05 * hScl,
        sz: 0.48 * hScl,
        jitter: 0.05,
      });
    }
  } else if (hornType === 'antler') {
    for (let side = -1; side <= 1; side += 2) {
      parts.push({
        geom: cone,
        color: 0x8d5b32,
        x: hx + side * 0.13 * hs,
        y: hy + 0.21 * hs,
        z: hz - 0.04 * hs,
        rx: -0.25,
        rz: -side * 0.45,
        sx: 0.55 * hScl,
        sy: 1.35 * hScl,
        sz: 0.55 * hScl,
        jitter: 0.06,
      });
      parts.push({
        geom: cone,
        color: palette.secondaryAccent,
        x: hx + side * 0.22 * hs,
        y: hy + 0.30 * hs,
        z: hz + 0.04 * hs,
        rx: 0.35,
        rz: -side * 0.65,
        sx: 0.38 * hScl,
        sy: 0.90 * hScl,
        sz: 0.38 * hScl,
        jitter: 0.06,
      });
    }
  } else if (hornType === 'spike') {
    for (let side = -1; side <= 1; side += 2) {
      parts.push({
        geom: cone,
        color: palette.primaryAccent,
        x: hx + side * 0.12 * hs,
        y: hy + 0.20 * hs,
        z: hz - 0.05 * hs,
        rx: -0.75,
        rz: -side * 0.28,
        sx: 0.52 * hScl,
        sy: 1.45 * hScl,
        sz: 0.52 * hScl,
        jitter: 0.05,
      });
      parts.push({
        geom: cone,
        color: palette.secondaryAccent,
        x: hx + side * 0.17 * hs,
        y: hy + 0.02 * hs,
        z: hz - 0.05 * hs,
        rx: -1.35,
        rz: -side * 0.72,
        sx: 0.36 * hScl,
        sy: 0.85 * hScl,
        sz: 0.36 * hScl,
        jitter: 0.05,
      });
    }
  } else if (hornType === 'crystal') {
    for (let side = -1; side <= 1; side += 2) {
      parts.push({
        geom: oct,
        color: palette.primaryAccent,
        x: hx + side * 0.12 * hs,
        y: hy + 0.22 * hs,
        z: hz - 0.06 * hs,
        rx: -0.45,
        rz: -side * 0.3,
        sx: 0.42 * hScl,
        sy: 1.45 * hScl,
        sz: 0.42 * hScl,
        jitter: 0.08,
      });
    }
    if (!isBaby) {
      parts.push({
        geom: oct,
        color: palette.secondaryAccent,
        x: hx,
        y: hy + 0.24 * hs,
        z: hz + 0.02 * hs,
        rx: -0.2,
        sx: 0.36,
        sy: 1.1,
        sz: 0.36,
        jitter: 0.08,
      });
    }
  } else if (hornType === 'crown') {
    const crownColor = palette.rarityHex;
    parts.push({
      geom: oct,
      color: crownColor,
      x: hx,
      y: hy + 0.24 * hs,
      z: hz + 0.02 * hs,
      sx: 0.45 * hScl,
      sy: 1.25 * hScl,
      sz: 0.45 * hScl,
      jitter: 0.06,
    });
    for (let side = -1; side <= 1; side += 2) {
      parts.push({
        geom: cone,
        color: crownColor,
        x: hx + side * 0.13 * hs,
        y: hy + 0.22 * hs,
        z: hz - 0.02 * hs,
        rx: -0.25,
        rz: -side * 0.36,
        sx: 0.46 * hScl,
        sy: 1.30 * hScl,
        sz: 0.46 * hScl,
        jitter: 0.05,
      });
      parts.push({
        geom: cone,
        color: palette.primaryAccent,
        x: hx + side * 0.16 * hs,
        y: hy + 0.15 * hs,
        z: hz - 0.14 * hs,
        rx: -0.95,
        rz: -side * 0.32,
        sx: 0.40 * hScl,
        sy: 1.15 * hScl,
        sz: 0.40 * hScl,
        jitter: 0.05,
      });
    }
  } else {
    // 'short'
    for (let side = -1; side <= 1; side += 2) {
      parts.push({
        geom: cone,
        color: palette.hornHex,
        x: hx + side * 0.11 * hs,
        y: hy + 0.18 * hs,
        z: hz - 0.04 * hs,
        rx: -0.45,
        rz: -side * 0.28,
        sx: 0.62 * hScl,
        sy: 0.95 * hScl,
        sz: 0.62 * hScl,
        jitter: 0.05,
      });
    }
  }
}

/**
 * Construye las partes de la cola (en espacio local del pivote de cola, hacia -Z).
 */
function appendTailParts(parts, prims, tailStyle, palette, tailLen, radiusBase, offset = { x: 0, y: 0, z: 0 }, pitch = 0) {
  const { cone, dod, oct, box, cyl } = prims;
  const ox = offset.x || 0;
  const oy = offset.y || 0;
  const oz = offset.z || 0;

  if (tailStyle === 'segmented') {
    const segs = 3;
    for (let s = 0; s < segs; s++) {
      const frac = (s + 0.4) / segs;
      const sz = oz - frac * tailLen;
      const sy = oy + Math.sin(frac * 1.4) * 0.08 + frac * pitch * 0.3;
      const rad = radiusBase * (1 - frac * 0.55);
      parts.push({
        geom: oct,
        color: s % 2 === 0 ? palette.primary : palette.secondary,
        x: ox,
        y: sy,
        z: sz,
        sx: rad * 3.8,
        sy: rad * 3.4,
        sz: rad * 4.6,
        jitter: 0.06,
      });
    }
    parts.push({
      geom: oct,
      color: palette.rarityHex,
      x: ox,
      y: oy + 0.1 + pitch * 0.35,
      z: oz - tailLen - 0.12,
      rx: Math.PI * 0.48,
      sx: 0.65,
      sy: 1.5,
      sz: 0.65,
      jitter: 0.08,
    });
    return;
  }

  // Eje principal cónico de la cola hacia -Z
  parts.push({
    geom: cone,
    color: palette.primary,
    x: ox,
    y: oy + pitch * 0.15,
    z: oz - tailLen * 0.48,
    rx: -Math.PI * 0.48 + pitch,
    sx: radiusBase * 5.2,
    sy: tailLen * 3.3,
    sz: radiusBase * 4.8,
    jitter: 0.06,
  });

  const tipZ = oz - tailLen;
  const tipY = oy + Math.sin(pitch) * tailLen * 0.5 + 0.05;

  if (tailStyle === 'club') {
    parts.push({
      geom: dod,
      color: palette.darkTone,
      x: ox,
      y: tipY,
      z: tipZ,
      sx: 1.05,
      sy: 0.85,
      sz: 1.15,
      jitter: 0.12,
    });
    parts.push({
      geom: oct,
      color: palette.secondaryAccent,
      x: ox,
      y: tipY + 0.12,
      z: tipZ,
      sx: 0.65,
      sy: 0.75,
      sz: 0.65,
      jitter: 0.08,
    });
  } else if (tailStyle === 'flame') {
    parts.push({
      geom: cone,
      color: palette.primaryAccent,
      x: ox,
      y: tipY + 0.12,
      z: tipZ - 0.04,
      rx: -0.35,
      sx: 1.35,
      sy: 1.45,
      sz: 1.35,
      jitter: 0.08,
    });
    parts.push({
      geom: oct,
      color: 0xffeb3b,
      x: ox,
      y: tipY + 0.18,
      z: tipZ - 0.05,
      sx: 0.72,
      sy: 1.15,
      sz: 0.72,
      jitter: 0.08,
    });
  } else if (tailStyle === 'fin') {
    for (let side = -1; side <= 1; side += 2) {
      parts.push({
        geom: box,
        color: palette.secondaryAccent,
        x: ox + side * 0.10,
        y: tipY + 0.02,
        z: tipZ - 0.06,
        ry: side * 0.45,
        sx: 0.72,
        sy: 0.22,
        sz: 1.15,
        jitter: 0.06,
      });
    }
    parts.push({
      geom: box,
      color: palette.primaryAccent,
      x: ox,
      y: tipY + 0.08,
      z: tipZ - 0.04,
      rx: 0.25,
      sx: 0.20,
      sy: 0.75,
      sz: 0.95,
      jitter: 0.06,
    });
  } else if (tailStyle === 'leaf') {
    parts.push({
      geom: oct,
      color: palette.secondaryAccent,
      x: ox,
      y: tipY + 0.04,
      z: tipZ - 0.12,
      rx: 0.12,
      sx: 1.15,
      sy: 0.30,
      sz: 1.85,
      jitter: 0.07,
    });
    parts.push({
      geom: cyl,
      color: palette.primary,
      x: ox,
      y: tipY + 0.05,
      z: tipZ - 0.10,
      rx: Math.PI * 0.5,
      sx: 0.24,
      sy: 0.75,
      sz: 0.24,
      jitter: 0.05,
    });
  } else {
    // 'spike'
    parts.push({
      geom: cone,
      color: palette.hornHex,
      x: ox,
      y: tipY + 0.04,
      z: tipZ - 0.12,
      rx: -Math.PI * 0.48,
      sx: 0.72,
      sy: 1.45,
      sz: 0.72,
      jitter: 0.05,
    });
    for (let side = -1; side <= 1; side += 2) {
      parts.push({
        geom: cone,
        color: palette.secondaryAccent,
        x: ox + side * 0.08,
        y: tipY + 0.02,
        z: tipZ + 0.02,
        rx: -Math.PI * 0.5,
        rz: side * 0.65,
        sx: 0.45,
        sy: 0.95,
        sz: 0.45,
        jitter: 0.05,
      });
    }
  }
}

/**
 * Construye geometría del ala izquierda (side = +1, raíz en origen hacia +X)
 * o derecha (side = -1, raíz en origen hacia -X) usando escalas estrictamente positivas.
 */
function buildWingGeometry(species, stage, side, palette, prims) {
  const wingStyle = species?.visual?.wingStyle || 'bat';
  const stageScale = stage === 'baby' ? 0.54 : (stage === 'juvenile' ? 0.86 : 1.18);
  const span = wingStyle === 'vestigial' ? 0.42 * stageScale : 1.05 * stageScale;
  const { box, cone, oct } = prims;
  const parts = [];

  if (wingStyle === 'vestigial') {
    parts.push({
      geom: box,
      color: palette.secondary,
      x: side * span * 0.42,
      y: 0.04,
      z: -0.05,
      ry: -side * 0.3,
      rz: side * 0.25,
      sx: span * 2.2,
      sy: 0.28 * stageScale,
      sz: 0.65 * stageScale,
      jitter: 0.08,
    });
    parts.push({
      geom: cone,
      color: palette.primaryAccent,
      x: side * span * 0.85,
      y: 0.09,
      z: -0.10,
      rz: -side * 1.1,
      sx: 0.45 * stageScale,
      sy: 0.75 * stageScale,
      sz: 0.45 * stageScale,
      jitter: 0.06,
    });
    return mergeColoredParts(parts);
  }

  if (wingStyle === 'crystal') {
    const blades = stage === 'baby' ? 2 : 3;
    for (let b = 0; b < blades; b++) {
      const frac = (b + 0.5) / blades;
      parts.push({
        geom: oct,
        color: b % 2 === 0 ? palette.primaryAccent : palette.secondaryAccent,
        x: side * span * (0.35 + frac * 0.55),
        y: 0.06 - b * 0.04,
        z: -b * 0.14 * stageScale,
        ry: -side * (0.18 + b * 0.22),
        rz: side * (0.14 - b * 0.08),
        sx: span * 1.65,
        sy: 0.42 * stageScale,
        sz: 0.72 * stageScale,
        jitter: 0.1,
      });
    }
    return mergeColoredParts(parts);
  }

  if (wingStyle === 'ethereal') {
    // Marco cercano + cintas de energía separadas flotando
    parts.push({
      geom: box,
      color: palette.primary,
      x: side * span * 0.26,
      y: 0.05,
      z: 0.0,
      ry: -side * 0.15,
      rz: side * 0.22,
      sx: span * 1.1,
      sy: 0.24 * stageScale,
      sz: 0.34 * stageScale,
      jitter: 0.06,
    });
    const ribbons = stage === 'baby' ? 2 : 3;
    for (let r = 0; r < ribbons; r++) {
      parts.push({
        geom: oct,
        color: r % 2 === 0 ? palette.primaryAccent : palette.secondaryAccent,
        x: side * span * (0.55 + r * 0.24),
        y: 0.10 - r * 0.05,
        z: -0.10 - r * 0.14 * stageScale,
        ry: -side * (0.28 + r * 0.18),
        rz: side * 0.15,
        sx: span * 1.35,
        sy: 0.28 * stageScale,
        sz: 0.52 * stageScale,
        jitter: 0.08,
      });
    }
    return mergeColoredParts(parts);
  }

  if (wingStyle === 'feathered') {
    parts.push({
      geom: box,
      color: palette.primary,
      x: side * span * 0.42,
      y: 0.04,
      z: 0.04,
      ry: -side * 0.16,
      rz: side * 0.14,
      sx: span * 2.0,
      sy: 0.24 * stageScale,
      sz: 0.42 * stageScale,
      jitter: 0.05,
    });
    const feathers = stage === 'baby' ? 2 : 3;
    for (let f = 0; f < feathers; f++) {
      parts.push({
        geom: box,
        color: f === 0 ? palette.primaryAccent : palette.secondary,
        x: side * span * (0.38 + f * 0.26),
        y: 0.01 - f * 0.02,
        z: -0.10 - f * 0.12 * stageScale,
        ry: -side * (0.25 + f * 0.16),
        sx: span * (1.5 - f * 0.2),
        sy: 0.16 * stageScale,
        sz: 0.68 * stageScale,
        jitter: 0.07,
      });
    }
    return mergeColoredParts(parts);
  }

  // 'bat' o 'double'
  // Brazo superior del ala
  parts.push({
    geom: box,
    color: palette.primary,
    x: side * span * 0.34,
    y: 0.08,
    z: 0.05,
    ry: -side * 0.15,
    rz: side * 0.24,
    sx: span * 1.65,
    sy: 0.22 * stageScale,
    sz: 0.28 * stageScale,
    jitter: 0.05,
  });
  // Garra / punta del ala
  parts.push({
    geom: cone,
    color: palette.hornHex,
    x: side * span * 0.68,
    y: 0.17,
    z: 0.10,
    rx: 0.5,
    rz: -side * 0.6,
    sx: 0.36 * stageScale,
    sy: 0.65 * stageScale,
    sz: 0.36 * stageScale,
    jitter: 0.05,
  });
  // Membrana principal
  parts.push({
    geom: box,
    color: palette.secondary,
    x: side * span * 0.56,
    y: 0.02,
    z: -0.12 * stageScale,
    ry: -side * 0.28,
    rz: side * 0.06,
    sx: span * 2.25,
    sy: 0.14 * stageScale,
    sz: 0.96 * stageScale,
    jitter: 0.08,
  });

  if (wingStyle === 'double' && stage !== 'baby') {
    // Segundo par inferior para alas dobles (E/L/H)
    parts.push({
      geom: box,
      color: palette.primaryAccent,
      x: side * span * 0.44,
      y: -0.12 * stageScale,
      z: -0.22 * stageScale,
      ry: -side * 0.38,
      rz: -side * 0.14,
      sx: span * 1.65,
      sy: 0.13 * stageScale,
      sz: 0.72 * stageScale,
      jitter: 0.08,
    });
  }

  return mergeColoredParts(parts);
}

/**
 * Construye el anillo orbital de rarezas Legendaria (L) / Heroica (H) en etapa adulta.
 */
function buildOrbitalRingGeometry(species, palette, prims) {
  const { box, oct } = prims;
  const isHeroic = species?.rarity === 'H';
  const segs = isHeroic ? 8 : 6;
  const radius = isHeroic ? 0.96 : 0.86;
  const parts = [];

  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const x = Math.cos(a) * radius;
    const z = Math.sin(a) * radius;
    parts.push({
      geom: box,
      color: palette.rarityHex,
      x,
      y: 0,
      z,
      ry: -a,
      sx: 0.82,
      sy: 0.16,
      sz: 0.22,
      jitter: 0.04,
    });
    if (i % 2 === 0) {
      parts.push({
        geom: oct,
        color: i % 4 === 0 ? palette.primaryAccent : palette.secondaryAccent,
        x: x * 1.06,
        y: 0.04,
        z: z * 1.06,
        sx: 0.42,
        sy: 0.62,
        sz: 0.42,
        jitter: 0.06,
      });
    }
  }

  if (isHeroic) {
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const r2 = 0.68;
      parts.push({
        geom: oct,
        color: 0xffffff,
        x: Math.cos(a) * r2,
        y: Math.sin(a) * 0.28,
        z: Math.sin(a) * r2,
        sx: 0.34,
        sy: 0.56,
        sz: 0.34,
        jitter: 0.05,
      });
    }
  }

  return mergeColoredParts(parts);
}

/**
 * Construye y cachea en assetPool los meshes compartidos para (speciesId, stage).
 */
function getDragonRigAssets(species, stage) {
  const speciesId = species.id;
  const bodyKey = `dragon:${speciesId}:${stage}:body`;
  const wingLKey = `dragon:${speciesId}:${stage}:wingL`;
  const wingRKey = `dragon:${speciesId}:${stage}:wingR`;
  const tailKey = `dragon:${speciesId}:${stage}:tail`;
  const ringKey = `dragon:${speciesId}:${stage}:ring`;

  const isBaby = stage === 'baby';
  const isJuvenile = stage === 'juvenile';
  const isAdult = stage === 'adult';
  const hasOrbitalRing = isAdult && (species.rarity === 'L' || species.rarity === 'H');

  const bodyShape = species.visual?.bodyShape || 'quadruped';
  const hornType = species.visual?.hornType || 'short';
  const tailStyle = species.visual?.tailStyle || 'club';

  // Posiciones de anclaje calculadas determinísticamente según shape/stage
  const stageScale = isBaby ? 0.64 : (isJuvenile ? 0.86 : 1.04);
  const bodyLen = (isBaby ? 0.66 : (isJuvenile ? 0.96 : 1.18));
  const bodyRad = (isBaby ? 0.34 : (isJuvenile ? 0.34 : 0.42));
  const legH = bodyShape === 'serpentine' ? 0.14 : (isBaby ? 0.22 : (isJuvenile ? 0.38 : 0.48));
  const hoverLift = bodyShape === 'celestial' ? (isBaby ? 0.16 : 0.30) : 0;
  const bodyY = legH + bodyRad * 0.65 + hoverLift;
  const shoulderX = bodyRad * (bodyShape === 'armored' ? 0.98 : 0.78);
  const shoulderY = bodyY + (bodyShape === 'biped' ? 0.24 : 0.14);
  const shoulderZ = bodyShape === 'biped' ? 0.04 : 0.12 * bodyLen;
  const tailY = bodyY + (bodyShape === 'biped' ? -0.14 : 0.02);
  const tailZ = -bodyLen * 0.46;
  const tailLen = isBaby ? 0.46 : (isJuvenile ? 0.78 : 1.05);
  const ringCenterY = bodyY + 0.34;

  const prims = {
    ico: new THREE.IcosahedronGeometry(0.32, 0),
    box: new THREE.BoxGeometry(0.34, 0.34, 0.34),
    cyl: new THREE.CylinderGeometry(0.09, 0.11, 0.38, 5),
    cone: new THREE.ConeGeometry(0.11, 0.30, 5),
    oct: new THREE.OctahedronGeometry(0.18, 0),
    dod: new THREE.DodecahedronGeometry(0.20, 0),
  };

  const palette = computeDragonPalette(species);

  const bodyGeom = assetPool.getGeometry(bodyKey, () => {
    const parts = [];
    const { ico, box, cyl, cone, oct } = prims;

    // 1. Torso y postura según bodyShape
    if (bodyShape === 'serpentine') {
      parts.push({
        geom: ico,
        color: palette.primary,
        x: 0,
        y: bodyY,
        z: 0.18 * bodyLen,
        sx: bodyRad * 2.4,
        sy: bodyRad * 2.1,
        sz: bodyLen * 1.4,
        jitter: 0.06,
      });
      parts.push({
        geom: ico,
        color: palette.secondary,
        x: 0,
        y: bodyY - 0.05,
        z: -0.22 * bodyLen,
        sx: bodyRad * 2.1,
        sy: bodyRad * 1.9,
        sz: bodyLen * 1.3,
        jitter: 0.06,
      });
      // Aletas laterales cortas en vez de patas pesadas
      for (let side = -1; side <= 1; side += 2) {
        parts.push({
          geom: box,
          color: palette.primaryAccent,
          x: side * (bodyRad * 0.95),
          y: bodyY - 0.10,
          z: 0.16 * bodyLen,
          ry: side * 0.4,
          sx: 0.72,
          sy: 0.18,
          sz: 0.62,
          jitter: 0.05,
        });
      }
    } else if (bodyShape === 'biped') {
      parts.push({
        geom: ico,
        color: palette.primary,
        x: 0,
        y: bodyY + 0.08,
        z: 0,
        rx: -0.45,
        sx: bodyRad * 2.5,
        sy: bodyRad * 2.8,
        sz: bodyLen * 1.5,
        jitter: 0.06,
      });
      parts.push({
        geom: ico,
        color: palette.belly,
        x: 0,
        y: bodyY + 0.12,
        z: 0.14,
        rx: -0.45,
        sx: bodyRad * 1.9,
        sy: bodyRad * 2.1,
        sz: bodyLen * 1.0,
        jitter: 0.04,
      });
      // 2 patas traseras fuertes + bracitos delanteros
      for (let side = -1; side <= 1; side += 2) {
        parts.push({
          geom: cyl,
          color: palette.darkTone,
          x: side * bodyRad * 0.65,
          y: legH * 0.5,
          z: -0.08,
          sx: 1.25,
          sy: legH * 2.6,
          sz: 1.25,
          jitter: 0.05,
        });
        parts.push({
          geom: box,
          color: palette.primary,
          x: side * bodyRad * 0.65,
          y: 0.05,
          z: 0.02,
          sx: 0.52,
          sy: 0.28,
          sz: 0.75,
          jitter: 0.05,
        });
        parts.push({
          geom: cyl,
          color: palette.primary,
          x: side * bodyRad * 0.68,
          y: bodyY + 0.12,
          z: 0.24,
          rx: 0.9,
          sx: 0.58,
          sy: 0.62,
          sz: 0.58,
          jitter: 0.05,
        });
      }
    } else if (bodyShape === 'wyvern') {
      parts.push({
        geom: ico,
        color: palette.primary,
        x: 0,
        y: bodyY + 0.04,
        z: 0,
        rx: -0.22,
        sx: bodyRad * 2.35,
        sy: bodyRad * 2.2,
        sz: bodyLen * 1.85,
        jitter: 0.06,
      });
      parts.push({
        geom: ico,
        color: palette.belly,
        x: 0,
        y: bodyY - 0.04,
        z: 0.12,
        sx: bodyRad * 1.8,
        sy: bodyRad * 1.6,
        sz: bodyLen * 1.3,
        jitter: 0.04,
      });
      for (let side = -1; side <= 1; side += 2) {
        parts.push({
          geom: cyl,
          color: palette.darkTone,
          x: side * bodyRad * 0.62,
          y: legH * 0.5,
          z: -0.08,
          sx: 1.05,
          sy: legH * 2.6,
          sz: 1.05,
          jitter: 0.05,
        });
        parts.push({
          geom: box,
          color: palette.hornHex,
          x: side * bodyRad * 0.62,
          y: 0.04,
          z: 0.02,
          sx: 0.45,
          sy: 0.24,
          sz: 0.65,
          jitter: 0.05,
        });
      }
    } else if (bodyShape === 'celestial') {
      parts.push({
        geom: ico,
        color: palette.primary,
        x: 0,
        y: bodyY + 0.06,
        z: 0,
        rx: -0.25,
        sx: bodyRad * 2.3,
        sy: bodyRad * 2.3,
        sz: bodyLen * 1.75,
        jitter: 0.05,
      });
      parts.push({
        geom: oct,
        color: palette.rarityHex,
        x: 0,
        y: bodyY + 0.10,
        z: bodyLen * 0.28,
        sx: 0.72,
        sy: 0.95,
        sz: 0.55,
        jitter: 0.05,
      });
      // Extremidades traseras recogidas en vuelo
      for (let side = -1; side <= 1; side += 2) {
        parts.push({
          geom: cone,
          color: palette.secondary,
          x: side * bodyRad * 0.6,
          y: bodyY - 0.18,
          z: -0.14,
          rx: -0.75,
          sx: 0.72,
          sy: 1.15,
          sz: 0.72,
          jitter: 0.05,
        });
      }
    } else {
      // 'quadruped' o 'armored'
      const torsoW = bodyShape === 'armored' ? bodyRad * 2.85 : bodyRad * 2.5;
      parts.push({
        geom: ico,
        color: palette.primary,
        x: 0,
        y: bodyY,
        z: 0,
        sx: torsoW,
        sy: bodyRad * 2.25,
        sz: bodyLen * 1.95,
        jitter: 0.06,
      });
      parts.push({
        geom: ico,
        color: palette.belly,
        x: 0,
        y: bodyY - 0.08,
        z: 0.10,
        sx: torsoW * 0.78,
        sy: bodyRad * 1.6,
        sz: bodyLen * 1.5,
        jitter: 0.04,
      });
      // 4 patas
      for (let side = -1; side <= 1; side += 2) {
        for (let fb = -1; fb <= 1; fb += 2) {
          const lx = side * (bodyRad * (bodyShape === 'armored' ? 0.76 : 0.62));
          const lz = fb * (bodyLen * 0.30);
          parts.push({
            geom: cyl,
            color: bodyShape === 'armored' ? palette.secondary : palette.darkTone,
            x: lx,
            y: legH * 0.5,
            z: lz,
            sx: bodyShape === 'armored' ? 1.25 : 0.95,
            sy: legH * 2.6,
            sz: bodyShape === 'armored' ? 1.25 : 0.95,
            jitter: 0.05,
          });
          parts.push({
            geom: box,
            color: palette.primary,
            x: lx,
            y: 0.04,
            z: lz + 0.04,
            sx: 0.44,
            sy: 0.24,
            sz: 0.52,
            jitter: 0.05,
          });
        }
      }
      if (bodyShape === 'armored') {
        for (let side = -1; side <= 1; side += 2) {
          parts.push({
            geom: box,
            color: palette.secondary,
            x: side * (bodyRad * 0.92),
            y: bodyY + 0.16,
            z: bodyLen * 0.24,
            rz: -side * 0.28,
            sx: 0.65,
            sy: 0.52,
            sz: 0.85,
            jitter: 0.06,
          });
        }
      }
    }

    // 2. Cuello y Cabeza (proporciones chibi para crías, estilizadas para juveniles/adultos)
    const neckX = 0;
    const neckY = bodyY + (isBaby ? 0.18 : (bodyShape === 'biped' ? 0.36 : 0.28));
    const neckZ = bodyLen * 0.36;

    if (!isBaby) {
      parts.push({
        geom: cyl,
        color: palette.primary,
        x: neckX,
        y: neckY,
        z: neckZ,
        rx: 0.48,
        sx: 1.35,
        sy: isJuvenile ? 1.15 : 1.45,
        sz: 1.35,
        jitter: 0.05,
      });
    }

    const headScl = isBaby ? 1.28 : (isJuvenile ? 0.96 : 1.08);
    const headPos = {
      x: 0,
      y: neckY + (isBaby ? 0.18 : (isJuvenile ? 0.24 : 0.32)),
      z: neckZ + (isBaby ? 0.14 : 0.22),
    };

    // Cráneo principal
    parts.push({
      geom: ico,
      color: palette.primary,
      x: headPos.x,
      y: headPos.y,
      z: headPos.z,
      sx: 0.92 * headScl,
      sy: 0.86 * headScl,
      sz: 0.98 * headScl,
      jitter: 0.05,
    });
    // Hocico y mandíbula inferior
    parts.push({
      geom: box,
      color: palette.primary,
      x: headPos.x,
      y: headPos.y - 0.03 * headScl,
      z: headPos.z + 0.24 * headScl,
      sx: 0.56 * headScl,
      sy: 0.44 * headScl,
      sz: (isBaby ? 0.48 : 0.72) * headScl,
      jitter: 0.04,
    });
    parts.push({
      geom: box,
      color: palette.belly,
      x: headPos.x,
      y: headPos.y - 0.11 * headScl,
      z: headPos.z + 0.22 * headScl,
      sx: 0.48 * headScl,
      sy: 0.22 * headScl,
      sz: (isBaby ? 0.42 : 0.64) * headScl,
      jitter: 0.04,
    });

    // Ojos: en cría son grandes, oscuros brillantes con reflejo blanco adorable
    const eyeY = headPos.y + 0.05 * headScl;
    const eyeZ = headPos.z + 0.22 * headScl;
    const eyeX = 0.16 * headScl;
    const eyeSize = isBaby ? 0.26 : 0.18;

    for (let side = -1; side <= 1; side += 2) {
      parts.push({
        geom: box,
        color: isBaby ? palette.eyeDark : palette.primaryAccent,
        x: side * eyeX,
        y: eyeY,
        z: eyeZ,
        sx: eyeSize,
        sy: eyeSize * (isBaby ? 1.15 : 0.82),
        sz: eyeSize * 0.75,
        jitter: 0,
      });
      if (!isBaby) {
        // Pupila oscura + arco superciliar
        parts.push({
          geom: box,
          color: palette.eyeDark,
          x: side * (eyeX + 0.01),
          y: eyeY,
          z: eyeZ + 0.02,
          sx: eyeSize * 0.55,
          sy: eyeSize * 0.72,
          sz: eyeSize * 0.65,
          jitter: 0,
        });
        parts.push({
          geom: box,
          color: palette.darkTone,
          x: side * eyeX,
          y: eyeY + 0.06 * headScl,
          z: eyeZ - 0.01,
          rz: -side * 0.22,
          sx: 0.28,
          sy: 0.12,
          sz: 0.34,
          jitter: 0.04,
        });
      }
      // Reflejo blanco brillante en los ojos (clave para crías adorables)
      parts.push({
        geom: box,
        color: palette.eyeGlint,
        x: side * (eyeX + 0.02),
        y: eyeY + (isBaby ? 0.032 : 0.018),
        z: eyeZ + (isBaby ? 0.038 : 0.025),
        sx: isBaby ? 0.11 : 0.06,
        sy: isBaby ? 0.11 : 0.06,
        sz: 0.05,
        jitter: 0,
      });
    }

    // 3. Cuernos según species.visual.hornType
    appendHornParts(parts, prims, hornType, palette, headPos, headScl, isBaby);

    // 4. Placas dorsales / cresta elemental en adultos y juveniles R+
    if (isAdult || (isJuvenile && species.rarity !== 'C')) {
      const spineCount = isAdult ? 4 : 3;
      const spineScale = isAdult ? 1.0 : 0.68;
      for (let sp = 0; sp < spineCount; sp++) {
        const frac = sp / Math.max(1, spineCount - 1);
        const sz = bodyLen * 0.32 - frac * (bodyLen * 0.68);
        const sy = bodyY + bodyRad * 0.72 + (1 - frac) * 0.06;
        parts.push({
          geom: oct,
          color: sp % 2 === 0 ? palette.primaryAccent : palette.secondaryAccent,
          x: 0,
          y: sy,
          z: sz,
          rx: -0.25,
          sx: 0.36 * spineScale,
          sy: (0.95 - frac * 0.25) * spineScale,
          sz: 0.62 * spineScale,
          jitter: 0.06,
        });
      }
    }

    // Armadura pectoral para rarezas Épica/Legendaria/Heroica en adultos
    if (isAdult && (species.rarity === 'E' || species.rarity === 'L' || species.rarity === 'H')) {
      parts.push({
        geom: oct,
        color: palette.rarityHex,
        x: 0,
        y: bodyY + 0.04,
        z: bodyLen * 0.44,
        sx: 0.85,
        sy: 0.95,
        sz: 0.55,
        jitter: 0.06,
      });
    }

    // Para adultos L/H el 4º draw call es el anillo orbital, así que integramos la cola al cuerpo
    if (hasOrbitalRing) {
      appendTailParts(
        parts,
        prims,
        tailStyle,
        palette,
        tailLen,
        0.13,
        { x: 0, y: tailY, z: tailZ },
        0.18
      );
    }

    return mergeColoredParts(parts);
  });

  const wingLGeom = assetPool.getGeometry(wingLKey, () => buildWingGeometry(species, stage, 1, palette, prims));
  const wingRGeom = assetPool.getGeometry(wingRKey, () => buildWingGeometry(species, stage, -1, palette, prims));
  const tailGeom = hasOrbitalRing
    ? null
    : assetPool.getGeometry(tailKey, () => {
        const parts = [];
        appendTailParts(parts, prims, tailStyle, palette, tailLen, isBaby ? 0.11 : 0.13, { x: 0, y: 0, z: 0 }, 0.12);
        return mergeColoredParts(parts);
      });
  const ringGeom = hasOrbitalRing
    ? assetPool.getGeometry(ringKey, () => buildOrbitalRingGeometry(species, palette, prims))
    : null;

  prims.ico.dispose();
  prims.box.dispose();
  prims.cyl.dispose();
  prims.cone.dispose();
  prims.oct.dispose();
  prims.dod.dispose();

  return {
    bodyGeom,
    wingLGeom,
    wingRGeom,
    tailGeom,
    ringGeom,
    stageScale,
    shoulderX,
    shoulderY,
    shoulderZ,
    tailY,
    tailZ,
    ringCenterY,
    isCelestial: bodyShape === 'celestial',
  };
}

/**
 * Construye o recupera geometría procedural de un huevo elemental facetado.
 */
function getEggGeometry(elements, rarityCode) {
  const elem0 = ELEMENTS[elements?.[0]] || ELEMENTS.tierra;
  const elem1 = elements?.[1] ? (ELEMENTS[elements[1]] || elem0) : elem0;
  const rarityCfg = RARITIES[rarityCode] || RARITIES.C;
  const key = `dragon:egg:${elem0.id}:${elem1.id}:${rarityCfg.code}`;

  return assetPool.getGeometry(key, () => {
    const shell = new THREE.IcosahedronGeometry(0.28, 1);
    const band = new THREE.CylinderGeometry(0.262, 0.272, 0.10, 7);
    const spot = new THREE.OctahedronGeometry(0.082, 0);
    const crest = new THREE.ConeGeometry(0.11, 0.20, 5);

    const parts = [
      { geom: shell, color: elem0.hex, y: 0.34, sx: 0.92, sy: 1.32, sz: 0.92, jitter: 0.06 },
      { geom: band, color: elem1.accentHex, y: 0.31, jitter: 0.05 },
    ];

    // Manchas/gemas elementales alrededor del cascarón
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.35;
      parts.push({
        geom: spot,
        color: i % 2 === 0 ? elem0.accentHex : elem1.hex,
        x: Math.cos(a) * 0.23,
        y: 0.40 + (i % 2) * 0.08,
        z: Math.sin(a) * 0.23,
        sx: 0.9,
        sy: 1.15,
        sz: 0.9,
        jitter: 0.08,
      });
    }

    if (rarityCfg.code === 'E' || rarityCfg.code === 'L' || rarityCfg.code === 'H') {
      parts.push({
        geom: crest,
        color: rarityCfg.hex,
        y: 0.72,
        sx: 1.0,
        sy: 1.1,
        sz: 1.0,
        jitter: 0.06,
      });
    }

    const merged = mergeColoredParts(parts);
    shell.dispose();
    band.dispose();
    spot.dispose();
    crest.dispose();
    return merged;
  });
}

function getHatcheryPedestalsGeometry(maxSlots) {
  const clamped = Math.max(1, Math.min(4, maxSlots || 1));
  return assetPool.getGeometry(`dragon:hatchery_pedestals:${clamped}`, () => {
    const stone = new THREE.CylinderGeometry(0.30, 0.36, 0.14, 7);
    const cushion = new THREE.CylinderGeometry(0.24, 0.26, 0.07, 7);
    const parts = [];

    for (let i = 0; i < clamped; i++) {
      const off = HATCHERY_SLOT_OFFSETS[i];
      parts.push({
        geom: stone,
        color: 0xa19384,
        x: off.x,
        y: off.y + 0.05,
        z: off.z,
        jitter: 0.06,
      });
      parts.push({
        geom: cushion,
        color: 0xd4a359,
        x: off.x,
        y: off.y + 0.14,
        z: off.z,
        jitter: 0.05,
      });
    }

    const merged = mergeColoredParts(parts);
    stone.dispose();
    cushion.dispose();
    return merged;
  });
}

function getBreedingOrbGeometry(elemAId, elemBId) {
  const elemA = ELEMENTS[elemAId] || ELEMENTS.fuego;
  const elemB = ELEMENTS[elemBId] || ELEMENTS.tierra;
  return assetPool.getGeometry(`dragon:breeding_orb:${elemA.id}:${elemB.id}`, () => {
    const core = new THREE.IcosahedronGeometry(0.30, 1);
    const band = new THREE.CylinderGeometry(0.31, 0.31, 0.09, 8);
    const shard = new THREE.OctahedronGeometry(0.11, 0);

    const merged = mergeColoredParts([
      { geom: core, color: mixHex(elemA.hex, elemB.hex, 0.5), y: 0, sx: 0.94, sy: 1.24, sz: 0.94, jitter: 0.06 },
      { geom: band, color: 0xf472b6, y: 0, rx: 0.22, rz: 0.15, jitter: 0.05 },
      { geom: shard, color: elemA.accentHex, x: -0.26, y: 0.10, z: 0.10, ry: 0.4, sx: 0.85, sy: 1.25, sz: 0.85, jitter: 0.06 },
      { geom: shard, color: elemB.accentHex, x: 0.26, y: -0.08, z: -0.10, ry: -0.4, sx: 0.85, sy: 1.25, sz: 0.85, jitter: 0.06 },
    ]);

    core.dispose();
    band.dispose();
    shard.dispose();
    return merged;
  });
}

function getBreedingHaloGeometry() {
  return assetPool.getGeometry('dragon:breeding_ready_halo', () => {
    const seg = new THREE.BoxGeometry(0.24, 0.06, 0.08);
    const gem = new THREE.OctahedronGeometry(0.08, 0);
    const parts = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      parts.push({
        geom: seg,
        color: 0xfdd835,
        x: Math.cos(a) * 0.48,
        y: 0,
        z: Math.sin(a) * 0.48,
        ry: -a + Math.PI / 2,
        jitter: 0.04,
      });
      if (i % 2 === 0) {
        parts.push({
          geom: gem,
          color: 0xfef08a,
          x: Math.cos(a) * 0.54,
          y: 0.08,
          z: Math.sin(a) * 0.54,
          sx: 0.9,
          sy: 1.3,
          sz: 0.9,
          jitter: 0.04,
        });
      }
    }
    const merged = mergeColoredParts(parts);
    seg.dispose();
    gem.dispose();
    return merged;
  });
}

function getSharedLambertMaterial() {
  return assetPool.getMaterial('dragon:shared_lambert', () => {
    return new THREE.MeshLambertMaterial({ vertexColors: true });
  });
}

function getSharedHaloMaterial() {
  return assetPool.getMaterial('dragon:breeding_halo_basic', () => {
    return new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.88,
    });
  });
}

function hideHabitatPlaceholderGroup(buildingUid) {
  if (!_buildingRenderer || typeof _buildingRenderer.getBuildingMesh !== 'function') return null;
  const bRoot = _buildingRenderer.getBuildingMesh(buildingUid);
  if (!bRoot || !Array.isArray(bRoot.children)) return null;

  for (let i = 0; i < bRoot.children.length; i++) {
    const child = bRoot.children[i];
    if (child && child.isGroup && !child.name) {
      child.visible = false;
    }
  }
  return bRoot;
}

function resolveBuildingWorldPos(building, bRoot, outVec) {
  if (_islandRenderer && typeof _islandRenderer.gridToWorld === 'function') {
    const w = building.w || (building.type === 'farm' || building.type === 'hatchery' ? 2 : 3);
    const h = building.h || (building.type === 'farm' || building.type === 'hatchery' ? 2 : 3);
    _islandRenderer.gridToWorld(building.islandId, building.gx, building.gz, w, h, outVec);
    return outVec;
  }
  if (bRoot && bRoot.position) {
    outVec.copy(bRoot.position);
    return outVec;
  }
  outVec.set(0, 0, 0);
  return outVec;
}

function createDragonEntry(dragonUid, species, stage, building, idx, count, habPos) {
  const assets = getDragonRigAssets(species, stage);
  const mat = getSharedLambertMaterial();

  const rigGroup = new THREE.Group();
  rigGroup.name = `Dragon_${dragonUid}`;
  rigGroup.userData = { dragonUid, speciesId: species.id, stage, habitatUid: building.uid };

  const bodyMesh = new THREE.Mesh(assets.bodyGeom, mat);
  rigGroup.add(bodyMesh);

  const wingLMesh = new THREE.Mesh(assets.wingLGeom, mat);
  wingLMesh.position.set(assets.shoulderX, assets.shoulderY, assets.shoulderZ);
  rigGroup.add(wingLMesh);

  const wingRMesh = new THREE.Mesh(assets.wingRGeom, mat);
  wingRMesh.position.set(-assets.shoulderX, assets.shoulderY, assets.shoulderZ);
  rigGroup.add(wingRMesh);

  let tailMesh = null;
  if (assets.tailGeom) {
    tailMesh = new THREE.Mesh(assets.tailGeom, mat);
    tailMesh.position.set(0, assets.tailY, assets.tailZ);
    rigGroup.add(tailMesh);
  }

  let ringMesh = null;
  if (assets.ringGeom) {
    ringMesh = new THREE.Mesh(assets.ringGeom, mat);
    ringMesh.position.set(0, assets.ringCenterY, 0.04);
    ringMesh.rotation.x = 0.16;
    rigGroup.add(ringMesh);
  }

  _rootGroup.add(rigGroup);

  const entry = {
    uid: dragonUid,
    speciesId: species.id,
    stage,
    habitatUid: building.uid,
    rigGroup,
    bodyMesh,
    wingLMesh,
    wingRMesh,
    tailMesh,
    ringMesh,
    isCelestial: assets.isCelestial,
    baseScale: assets.stageScale,
    habX: habPos.x,
    habY: habPos.y + 0.44,
    habZ: habPos.z,
    phase: (idx / Math.max(1, count)) * Math.PI * 2,
    orbitRadius: count === 1 ? 0.65 : 0.92 + (idx % 2) * 0.24,
    orbitSpeed: (0.42 + (idx % 3) * 0.09) * (idx % 2 === 0 ? 1 : -1),
    bobSpeed: stage === 'baby' ? 5.6 + idx * 0.35 : (stage === 'juvenile' ? 3.8 + idx * 0.25 : 2.6 + idx * 0.2),
    feedPulseTimer: 0,
  };

  return entry;
}

export const DragonRenderer = {
  /**
   * Inicializa el renderizador procedural de dragones y huevos.
   * @param {THREE.Scene} scene
   * @param {object} islandRenderer
   * @param {object} buildingRenderer
   */
  init(scene, islandRenderer, buildingRenderer) {
    _scene = scene;
    _islandRenderer = islandRenderer || null;
    _buildingRenderer = buildingRenderer || null;

    if (!_rootGroup) {
      _rootGroup = new THREE.Group();
      _rootGroup.name = 'DragonsRoot';
    }
    if (_scene && _rootGroup.parent !== _scene) {
      _scene.add(_rootGroup);
    }

    while (_unsubscribers.length > 0) {
      const unsub = _unsubscribers.pop();
      if (typeof unsub === 'function') unsub();
    }

    _unsubscribers.push(
      eventBus.on('dragon:fed', (payload) => {
        if (payload && payload.dragonUid) {
          this.playFeedEffect(payload.dragonUid);
        }
      })
    );
  },

  /**
   * Sincroniza dragones residentes, huevos en incubadora y orbes de cría con el estado actual (solo lectura).
   * @param {object} state
   */
  syncDragons(state) {
    if (!state || !_scene || !_rootGroup) return;

    const buildings = state.buildings || {};
    const dragonsState = state.dragons || {};
    const islandsState = state.islands || {};

    const activeDragonUids = new Set();
    const activeEggUids = new Set();
    const activeBreedingUids = new Set();
    const activeHatcheryUids = new Set();

    let primaryHatchery = null;
    let primaryHatcheryPos = null;

    // 1. Recorrer edificios en islas desbloqueadas
    for (const [bUid, building] of Object.entries(buildings)) {
      if (!building) continue;
      if (islandsState[building.islandId] && !islandsState[building.islandId].unlocked) {
        continue;
      }

      if (building.type === 'habitat') {
        // Ocultar placeholder de Fase 1 en BuildingRenderer sin modificarlo
        const bRoot = hideHabitatPlaceholderGroup(bUid);
        _habitatLastRoot.set(bUid, bRoot);
        resolveBuildingWorldPos(building, bRoot, _tmpPos);

        const dragonUids = Array.isArray(building.dragonUids) ? building.dragonUids : [];
        const count = dragonUids.length;

        for (let i = 0; i < count; i++) {
          const dUid = dragonUids[i];
          const dData = dragonsState[dUid];
          if (!dData) continue;

          const species = getSpeciesById(dData.speciesId) || getSpeciesById('terrak');
          if (!species) continue;

          const stage = getStageFromLevel(dData.level || 1);
          activeDragonUids.add(dUid);

          let entry = _dragons.get(dUid);
          if (entry && (entry.speciesId !== species.id || entry.stage !== stage)) {
            _rootGroup.remove(entry.rigGroup);
            _dragons.delete(dUid);
            entry = null;
          }

          if (!entry) {
            entry = createDragonEntry(dUid, species, stage, building, i, count, _tmpPos);
            _dragons.set(dUid, entry);
          } else {
            entry.habitatUid = bUid;
            entry.habX = _tmpPos.x;
            entry.habY = _tmpPos.y + 0.44;
            entry.habZ = _tmpPos.z;
            entry.orbitRadius = count === 1 ? 0.65 : 0.92 + (i % 2) * 0.24;
            entry.phase = (i / Math.max(1, count)) * Math.PI * 2;
          }
        }
      } else if (building.type === 'hatchery') {
        activeHatcheryUids.add(bUid);
        const bRoot = _buildingRenderer?.getBuildingMesh?.(bUid) || null;
        resolveBuildingWorldPos(building, bRoot, _tmpPos);

        const maxSlots = Math.max(1, Math.min(4, state.hatchery?.maxSlots || 1));
        let ped = _hatcheryPedestals.get(bUid);
        if (ped && ped.maxSlots !== maxSlots) {
          _rootGroup.remove(ped.mesh);
          _hatcheryPedestals.delete(bUid);
          ped = null;
        }
        if (!ped) {
          const pedGeom = getHatcheryPedestalsGeometry(maxSlots);
          const pedMesh = new THREE.Mesh(pedGeom, getSharedLambertMaterial());
          pedMesh.name = `HatcheryPedestals_${bUid}`;
          _rootGroup.add(pedMesh);
          ped = { mesh: pedMesh, maxSlots };
          _hatcheryPedestals.set(bUid, ped);
        }
        ped.mesh.position.set(_tmpPos.x, _tmpPos.y, _tmpPos.z);

        if (!primaryHatchery) {
          primaryHatchery = building;
          primaryHatcheryPos = { x: _tmpPos.x, y: _tmpPos.y, z: _tmpPos.z };
        }
      } else if (building.type === 'breeding' && building.breedingJob) {
        const job = building.breedingJob;
        activeBreedingUids.add(bUid);
        const bRoot = _buildingRenderer?.getBuildingMesh?.(bUid) || null;
        resolveBuildingWorldPos(building, bRoot, _tmpPos);

        const parentA = dragonsState[job.parentAUid];
        const parentB = dragonsState[job.parentBUid];
        const specA = parentA ? getSpeciesById(parentA.speciesId) : null;
        const specB = parentB ? getSpeciesById(parentB.speciesId) : null;
        const elemA = specA?.elements?.[0] || 'fuego';
        const elemB = specB?.elements?.[0] || 'tierra';
        const orbKey = `${elemA}:${elemB}`;

        let orbEntry = _breedingOrbs.get(bUid);
        if (orbEntry && orbEntry.orbKey !== orbKey) {
          _rootGroup.remove(orbEntry.group);
          _breedingOrbs.delete(bUid);
          orbEntry = null;
        }
        if (!orbEntry) {
          const group = new THREE.Group();
          group.name = `BreedingOrb_${bUid}`;
          const orbMesh = new THREE.Mesh(getBreedingOrbGeometry(elemA, elemB), getSharedLambertMaterial());
          const haloMesh = new THREE.Mesh(getBreedingHaloGeometry(), getSharedHaloMaterial());
          haloMesh.visible = false;
          group.add(orbMesh, haloMesh);
          _rootGroup.add(group);
          orbEntry = {
            group,
            orbMesh,
            haloMesh,
            orbKey,
            baseX: _tmpPos.x,
            baseY: _tmpPos.y + 2.55,
            baseZ: _tmpPos.z + 0.35,
            endsAt: job.endsAt || 0,
            phase: hash2D(bUid.length, elemA.length, 131) * Math.PI * 2,
          };
          _breedingOrbs.set(bUid, orbEntry);
        } else {
          orbEntry.baseX = _tmpPos.x;
          orbEntry.baseY = _tmpPos.y + 2.55;
          orbEntry.baseZ = _tmpPos.z + 0.35;
          orbEntry.endsAt = job.endsAt || 0;
        }
        orbEntry.group.position.set(orbEntry.baseX, orbEntry.baseY, orbEntry.baseZ);
      }
    }

    // 2. Huevos activos en la Torre de Incubación
    const eggsList = Array.isArray(state.hatchery?.eggs) ? state.hatchery.eggs : [];
    if (primaryHatchery && primaryHatcheryPos) {
      for (let i = 0; i < eggsList.length; i++) {
        const egg = eggsList[i];
        if (!egg || !egg.uid) continue;

        activeEggUids.add(egg.uid);
        const species = getSpeciesById(egg.speciesId);
        let elems = species?.elements;
        if (!elems) {
          const pA = dragonsState[egg.parentAUid];
          const pB = dragonsState[egg.parentBUid];
          const sA = pA ? getSpeciesById(pA.speciesId) : null;
          const sB = pB ? getSpeciesById(pB.speciesId) : null;
          elems = [sA?.elements?.[0] || 'tierra', sB?.elements?.[0] || 'fuego'];
        }
        const rarity = species?.rarity || 'C';
        const eggSignature = `${elems[0]}:${elems[1] || elems[0]}:${rarity}`;

        const slotIdx = i % HATCHERY_SLOT_OFFSETS.length;
        const slotOff = HATCHERY_SLOT_OFFSETS[slotIdx];
        const ex = primaryHatcheryPos.x + slotOff.x;
        const ey = primaryHatcheryPos.y + slotOff.y + 0.16;
        const ez = primaryHatcheryPos.z + slotOff.z;

        let eggEntry = _eggs.get(egg.uid);
        if (eggEntry && eggEntry.eggSignature !== eggSignature) {
          _rootGroup.remove(eggEntry.mesh);
          _eggs.delete(egg.uid);
          eggEntry = null;
        }

        if (!eggEntry) {
          const eggGeom = getEggGeometry(elems, rarity);
          const eggMesh = new THREE.Mesh(eggGeom, getSharedLambertMaterial());
          eggMesh.name = `HatcheryEgg_${egg.uid}`;
          _rootGroup.add(eggMesh);
          eggEntry = {
            uid: egg.uid,
            mesh: eggMesh,
            eggSignature,
            baseX: ex,
            baseY: ey,
            baseZ: ez,
            endsAt: egg.endsAt || 0,
            phase: i * 1.37,
          };
          _eggs.set(egg.uid, eggEntry);
        } else {
          eggEntry.baseX = ex;
          eggEntry.baseY = ey;
          eggEntry.baseZ = ez;
          eggEntry.endsAt = egg.endsAt || 0;
        }
        eggEntry.mesh.position.set(eggEntry.baseX, eggEntry.baseY, eggEntry.baseZ);
      }
    }

    // 3. Limpiar instancias removidas
    for (const [uid, entry] of _dragons.entries()) {
      if (!activeDragonUids.has(uid)) {
        _rootGroup.remove(entry.rigGroup);
        _dragons.delete(uid);
      }
    }
    for (const [uid, entry] of _eggs.entries()) {
      if (!activeEggUids.has(uid)) {
        _rootGroup.remove(entry.mesh);
        _eggs.delete(uid);
      }
    }
    for (const [uid, entry] of _breedingOrbs.entries()) {
      if (!activeBreedingUids.has(uid)) {
        _rootGroup.remove(entry.group);
        _breedingOrbs.delete(uid);
      }
    }
    for (const [uid, entry] of _hatcheryPedestals.entries()) {
      if (!activeHatcheryUids.has(uid)) {
        _rootGroup.remove(entry.mesh);
        _hatcheryPedestals.delete(uid);
      }
    }
    for (const uid of _habitatLastRoot.keys()) {
      if (!buildings[uid]) {
        _habitatLastRoot.delete(uid);
      }
    }

    _stats.activeDragons = _dragons.size;
    _stats.activeEggs = _eggs.size;
  },

  /**
   * Dispara un breve salto/pulso celebratorio sobre la instancia 3D del dragón alimentado.
   * @param {string} dragonUid
   */
  playFeedEffect(dragonUid) {
    const entry = _dragons.get(dragonUid);
    if (!entry) return;
    entry.feedPulseTimer = 0.95;
  },

  /**
   * Anima patrulla orbital, rebote de crías, aleteo, coleteo, festejo y tambaleo de huevos
   * con CERO asignaciones de objetos por frame.
   * @param {number} dt
   */
  update(dt) {
    _elapsedSec += dt;
    const nowMs = Date.now();

    // Asegurar que placeholders reconstruidos por BuildingRenderer queden ocultos
    if (_buildingRenderer && typeof _buildingRenderer.getBuildingMesh === 'function') {
      for (const [habUid, lastRoot] of _habitatLastRoot.entries()) {
        const curRoot = _buildingRenderer.getBuildingMesh(habUid);
        if (curRoot && curRoot !== lastRoot) {
          hideHabitatPlaceholderGroup(habUid);
          _habitatLastRoot.set(habUid, curRoot);
        }
      }
    }

    // 1. Animación de dragones residentes
    for (const d of _dragons.values()) {
      const t = _elapsedSec * d.orbitSpeed + d.phase;
      const ox = Math.cos(t) * d.orbitRadius;
      const oz = Math.sin(t) * d.orbitRadius;

      let yHop = 0;
      let yScale = d.baseScale;
      let xzScale = d.baseScale;
      let wingFreq = 4.6;
      let wingAmp = 0.45;
      let feedSpin = 0;

      if (d.stage === 'baby') {
        const wave = Math.sin(_elapsedSec * d.bobSpeed + d.phase);
        const absWave = wave >= 0 ? wave : -wave;
        yHop = absWave * 0.22;
        const squash = (1 - absWave) * 0.07;
        yScale = d.baseScale * (1 - squash);
        xzScale = d.baseScale * (1 + squash * 0.65);
        wingFreq = 7.8;
        wingAmp = 0.24;
      } else if (d.stage === 'juvenile') {
        const wave = Math.sin(_elapsedSec * d.bobSpeed + d.phase);
        const absWave = wave >= 0 ? wave : -wave;
        yHop = (d.isCelestial ? 0.14 : 0.04) + absWave * 0.12;
        wingFreq = 4.8;
        wingAmp = 0.54;
      } else {
        // adult
        const floatWave = Math.sin(_elapsedSec * d.bobSpeed + d.phase);
        yHop = (d.isCelestial ? 0.22 : 0.08) + floatWave * 0.10;
        wingFreq = 3.7;
        wingAmp = 0.64;
      }

      if (d.feedPulseTimer > 0) {
        d.feedPulseTimer = d.feedPulseTimer > dt ? d.feedPulseTimer - dt : 0;
        const p = 1 - d.feedPulseTimer / 0.95;
        const bounce = Math.sin(p * Math.PI * 2);
        const absBounce = bounce >= 0 ? bounce : -bounce;
        yHop += absBounce * 0.62 * (1 - p * 0.25);
        const pulse = 1 + Math.sin(p * Math.PI * 3) * 0.16 * (1 - p);
        yScale *= pulse;
        xzScale *= pulse;
        feedSpin = Math.sin(p * Math.PI) * Math.PI * 2;
        wingFreq *= 1.9;
        wingAmp *= 1.35;
      }

      d.rigGroup.position.set(d.habX + ox, d.habY + yHop, d.habZ + oz);
      const facingYaw = (d.orbitSpeed >= 0 ? -t : -t + Math.PI) + feedSpin;
      d.rigGroup.rotation.set(0, facingYaw, Math.sin(_elapsedSec * d.bobSpeed + d.phase) * 0.05);
      d.rigGroup.scale.set(xzScale, yScale, xzScale);

      // Aleteo simétrico desde pivotes de hombros
      const flap = Math.sin(_elapsedSec * wingFreq + d.phase) * wingAmp + (d.stage === 'baby' ? 0.12 : 0.16);
      d.wingLMesh.rotation.z = flap;
      d.wingRMesh.rotation.z = -flap;

      // Coleteo
      if (d.tailMesh) {
        d.tailMesh.rotation.y = Math.sin(_elapsedSec * 4.4 + d.phase) * 0.34;
        d.tailMesh.rotation.x = Math.cos(_elapsedSec * 2.3 + d.phase) * 0.08;
      }

      // Anillo orbital majestuoso (adultos L/H)
      if (d.ringMesh) {
        d.ringMesh.rotation.y += dt * 1.45;
        d.ringMesh.rotation.z = 0.18 + Math.sin(_elapsedSec * 1.9 + d.phase) * 0.09;
      }
    }

    // 2. Tambaleo de huevos en Torre de Incubación
    for (const egg of _eggs.values()) {
      const isReady = egg.endsAt > 0 && nowMs >= egg.endsAt;
      if (isReady) {
        const wobbleZ = Math.sin(_elapsedSec * 12.5 + egg.phase) * 0.22;
        const wobbleX = Math.cos(_elapsedSec * 9.0 + egg.phase) * 0.10;
        const hopWave = Math.sin(_elapsedSec * 6.2 + egg.phase);
        const hop = (hopWave >= 0 ? hopWave : -hopWave) * 0.12;
        const pulse = 1.0 + Math.sin(_elapsedSec * 5.2 + egg.phase) * 0.08;
        egg.mesh.position.set(egg.baseX, egg.baseY + hop, egg.baseZ);
        egg.mesh.rotation.set(wobbleX, _elapsedSec * 0.8 + egg.phase, wobbleZ);
        egg.mesh.scale.set(pulse, pulse, pulse);
      } else {
        const burst = Math.sin(_elapsedSec * 1.15 + egg.phase);
        const burstGate = burst > 0.35 ? (burst - 0.35) * 1.54 : 0;
        const wobbleZ = Math.sin(_elapsedSec * 6.5 + egg.phase) * 0.14 * burstGate;
        egg.mesh.position.set(egg.baseX, egg.baseY, egg.baseZ);
        egg.mesh.rotation.set(0, egg.phase, wobbleZ);
        egg.mesh.scale.set(1, 1, 1);
      }
    }

    // 3. Orbe de cría flotando sobre Montaña de Cría
    for (const orb of _breedingOrbs.values()) {
      const isFinished = orb.endsAt > 0 && nowMs >= orb.endsAt;
      const hoverY = orb.baseY + Math.sin(_elapsedSec * 2.4 + orb.phase) * 0.14;
      orb.group.position.set(orb.baseX, hoverY, orb.baseZ);
      orb.orbMesh.rotation.y += dt * (isFinished ? 2.1 : 0.9);

      if (isFinished) {
        const goldPulse = 1.06 + Math.sin(_elapsedSec * 5.4 + orb.phase) * 0.11;
        orb.orbMesh.scale.set(goldPulse, goldPulse, goldPulse);
        orb.haloMesh.visible = true;
        orb.haloMesh.rotation.y -= dt * 2.6;
        orb.haloMesh.rotation.x = 0.25 + Math.sin(_elapsedSec * 2.5) * 0.12;
        const haloScale = 1.0 + Math.sin(_elapsedSec * 5.4 + orb.phase) * 0.14;
        orb.haloMesh.scale.set(haloScale, haloScale, haloScale);
      } else {
        orb.orbMesh.scale.set(1, 1, 1);
        orb.haloMesh.visible = false;
      }
    }
  },

  /**
   * Retorna conteo de dragones y huevos activos renderizados.
   * @returns {{ activeDragons: number, activeEggs: number }}
   */
  getStats() {
    _stats.activeDragons = _dragons.size;
    _stats.activeEggs = _eggs.size;
    return _stats;
  },
};

export default DragonRenderer;
