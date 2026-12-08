import * as THREE from 'three';
import { ELEMENTS } from '../data/elements.js';
import { getSpeciesById } from '../data/dragons.js';
import { getHabitatDef, getBuildingDef } from '../data/buildings.js';
import { assetPool } from './AssetPool.js';

// Objetos pre-asignados a nivel de módulo (CERO alocaciones en update/render)
const _tmpPos = new THREE.Vector3();
const _ndc = new THREE.Vector2();
const _raycaster = new THREE.Raycaster();

let _scene = null;
let _islandRenderer = null;
let _rootGroup = null;
let _elapsedSec = 0;

/** @type {Map<string, object>} */
const _buildings = new Map();
/** @type {THREE.Object3D[]} */
const _pickTargets = [];

function hashIdx(a, b) {
  let n = Math.imul(a * 374761393 + b * 668265263, 1274126177);
  n = (n ^ (n >>> 13)) >>> 0;
  return (n % 10000) / 10000;
}

/**
 * Une primitivas coloreadas en una sola BufferGeometry no indexada facetada (1 draw call).
 */
function mergeColoredParts(parts) {
  const prepared = [];
  let totalVerts = 0;
  const mat = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const euler = new THREE.Euler();
  const quat = new THREE.Quaternion();
  const scl = new THREE.Vector3();
  const col = new THREE.Color();

  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const g = p.geom.index ? p.geom.toNonIndexed() : p.geom.clone();
    pos.set(p.x || 0, p.y || 0, p.z || 0);
    euler.set(p.rx || 0, p.ry || 0, p.rz || 0);
    quat.setFromEuler(euler);
    scl.set(p.sx ?? 1, p.sy ?? 1, p.sz ?? 1);
    mat.compose(pos, quat, scl);
    g.applyMatrix4(mat);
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

    col.setHex(colorHex);
    for (let v = 0; v < vCount; v++) {
      const tri = Math.floor(v / 3);
      const shade = jitter > 0 ? 1 + (hashIdx(tri, i) - 0.5) * jitter : 1;
      const dst = (offset + v) * 3;
      colors[dst] = Math.min(1, col.r * shade);
      colors[dst + 1] = Math.min(1, col.g * shade);
      colors[dst + 2] = Math.min(1, col.b * shade);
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

function getSharedShadowDisc(w, h) {
  const geom = assetPool.getGeometry('building:shadow_disc_geom', () => {
    const g = new THREE.CircleGeometry(1, 16);
    g.rotateX(-Math.PI / 2);
    return g;
  });
  const mat = assetPool.getMaterial('building:shadow_disc_mat', () => {
    return new THREE.MeshBasicMaterial({
      color: 0x08101c,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
  });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.position.set(0, 0.018, 0);
  mesh.scale.set(w * 0.92, 1, h * 0.92);
  return mesh;
}

function getHabitatGeometry(elementId, level) {
  const clampedLv = Math.max(1, Math.min(3, level || 1));
  const key = `building:habitat:${elementId}:lv${clampedLv}`;

  return assetPool.getGeometry(key, () => {
    const elem = ELEMENTS[elementId] || ELEMENTS.tierra;
    const primary = elem.hex;
    const accent = elem.accentHex;
    const parts = [];

    // Zócalo base octagonal (3x3 tiles => 6x6 unidades, radio ~2.55)
    const rim = new THREE.CylinderGeometry(2.45, 2.7, 0.34, 8);
    const floor = new THREE.CylinderGeometry(2.12, 2.2, 0.14, 8);
    const stoneColor = elementId === 'fuego' ? 0x3b2d2b : (elementId === 'eter' ? 0x2c1d42 : 0xb5a48b);
    parts.push({ geom: rim, color: stoneColor, y: 0.17, ry: Math.PI / 8, jitter: 0.06 });
    parts.push({ geom: floor, color: primary, y: 0.36, ry: Math.PI / 8, jitter: 0.04 });

    // Ornamentos por elemento
    const rock = new THREE.DodecahedronGeometry(0.55, 0);
    const spire = new THREE.ConeGeometry(0.36, 1.35, 6);
    const crystal = new THREE.OctahedronGeometry(0.38, 0);
    const box = new THREE.BoxGeometry(0.55, 0.55, 0.55);
    const cyl = new THREE.CylinderGeometry(0.24, 0.3, 1.0, 6);

    if (elementId === 'tierra') {
      parts.push({ geom: rock, color: 0x8d6e48, x: -1.35, y: 0.7, z: -1.1, sx: 1.2, sy: 0.9, sz: 1.1, jitter: 0.12 });
      parts.push({ geom: rock, color: 0xa6855c, x: 1.4, y: 0.6, z: -1.25, sx: 0.9, sy: 0.8, sz: 0.9, jitter: 0.12 });
      parts.push({ geom: crystal, color: accent, x: -1.2, y: 1.25, z: -1.05, sx: 0.7, sy: 1.3, sz: 0.7, jitter: 0.1 });
      parts.push({ geom: rock, color: 0x6d5234, x: 1.35, y: 0.52, z: 1.2, sx: 0.85, sy: 0.65, sz: 0.85, jitter: 0.12 });
    } else if (elementId === 'fuego') {
      parts.push({ geom: rock, color: 0x2c2020, x: -1.3, y: 0.65, z: -1.1, sx: 1.1, sy: 1.0, sz: 1.0, jitter: 0.12 });
      parts.push({ geom: spire, color: primary, x: -1.3, y: 1.25, z: -1.1, sx: 1.0, sy: 1.1, sz: 1.0, jitter: 0.1 });
      parts.push({ geom: spire, color: accent, x: 1.3, y: 0.95, z: -1.1, sx: 0.85, sy: 1.0, sz: 0.85, jitter: 0.1 });
      parts.push({ geom: crystal, color: accent, x: 0, y: 0.52, z: 0, sx: 1.4, sy: 0.45, sz: 1.4, jitter: 0.08 });
    } else if (elementId === 'agua') {
      parts.push({ geom: floor, color: 0x38bdf8, y: 0.42, sx: 0.78, sy: 0.6, sz: 0.78, ry: Math.PI / 8, jitter: 0.05 });
      parts.push({ geom: spire, color: accent, x: -1.35, y: 0.9, z: -1.05, sx: 0.75, sy: 0.95, sz: 0.75, rz: 0.15, jitter: 0.08 });
      parts.push({ geom: spire, color: 0x29b6f6, x: 1.35, y: 0.82, z: -1.15, sx: 0.65, sy: 0.85, sz: 0.65, rz: -0.15, jitter: 0.08 });
      parts.push({ geom: rock, color: 0xd7ccc8, x: 1.3, y: 0.55, z: 1.15, sx: 0.85, sy: 0.6, sz: 0.85, jitter: 0.08 });
    } else if (elementId === 'natura') {
      parts.push({ geom: cyl, color: 0x6d4c41, x: -1.3, y: 0.82, z: -1.15, sx: 0.9, sy: 1.0, sz: 0.9, jitter: 0.06 });
      parts.push({ geom: spire, color: primary, x: -1.3, y: 1.65, z: -1.15, sx: 1.9, sy: 1.0, sz: 1.9, jitter: 0.1 });
      parts.push({ geom: spire, color: accent, x: -1.3, y: 2.25, z: -1.15, sx: 1.35, sy: 0.8, sz: 1.35, jitter: 0.1 });
      parts.push({ geom: rock, color: accent, x: 1.35, y: 0.58, z: -1.0, sx: 0.9, sy: 0.65, sz: 0.9, jitter: 0.08 });
    } else if (elementId === 'rayo') {
      parts.push({ geom: cyl, color: 0x37474f, x: -1.35, y: 0.88, z: -1.15, sx: 0.9, sy: 1.1, sz: 0.9, jitter: 0.06 });
      parts.push({ geom: crystal, color: primary, x: -1.35, y: 1.62, z: -1.15, sx: 0.85, sy: 1.35, sz: 0.85, jitter: 0.08 });
      parts.push({ geom: cyl, color: 0x37474f, x: 1.35, y: 0.88, z: -1.15, sx: 0.9, sy: 1.1, sz: 0.9, jitter: 0.06 });
      parts.push({ geom: crystal, color: accent, x: 1.35, y: 1.62, z: -1.15, sx: 0.85, sy: 1.35, sz: 0.85, jitter: 0.08 });
    } else if (elementId === 'hielo') {
      parts.push({ geom: crystal, color: primary, x: -1.3, y: 1.1, z: -1.1, sx: 0.85, sy: 1.85, sz: 0.85, rz: 0.12, jitter: 0.1 });
      parts.push({ geom: crystal, color: accent, x: 1.35, y: 0.95, z: -1.15, sx: 0.78, sy: 1.55, sz: 0.78, rz: -0.18, jitter: 0.1 });
      parts.push({ geom: crystal, color: accent, x: 1.25, y: 0.78, z: 1.25, sx: 0.65, sy: 1.15, sz: 0.65, rx: 0.15, jitter: 0.1 });
    } else if (elementId === 'metal') {
      parts.push({ geom: box, color: primary, x: -1.35, y: 0.75, z: -1.2, sx: 1.1, sy: 1.2, sz: 1.1, jitter: 0.06 });
      parts.push({ geom: box, color: accent, x: 1.35, y: 0.75, z: -1.2, sx: 1.1, sy: 1.2, sz: 1.1, jitter: 0.06 });
      parts.push({ geom: cyl, color: accent, x: 0, y: 0.65, z: -1.5, sx: 1.2, sy: 0.6, sz: 1.2, jitter: 0.06 });
    } else {
      // eter
      parts.push({ geom: crystal, color: accent, x: -1.35, y: 1.2, z: -1.15, sx: 0.8, sy: 1.9, sz: 0.8, rz: 0.12, jitter: 0.12 });
      parts.push({ geom: crystal, color: primary, x: 1.35, y: 1.2, z: -1.15, sx: 0.8, sy: 1.9, sz: 0.8, rz: -0.12, jitter: 0.12 });
      parts.push({ geom: crystal, color: 0xf0abfc, x: 0, y: 0.85, z: -1.55, sx: 0.9, sy: 1.2, sz: 0.9, jitter: 0.1 });
    }

    // Mejoras estructurales por nivel 2 y 3
    if (clampedLv >= 2) {
      for (let c = 0; c < 4; c++) {
        const ang = (c / 4) * Math.PI * 2 + Math.PI / 4;
        const px = Math.cos(ang) * 2.05;
        const pz = Math.sin(ang) * 2.05;
        parts.push({ geom: cyl, color: stoneColor, x: px, y: 0.72, z: pz, sx: 0.8, sy: 0.85, sz: 0.8, jitter: 0.06 });
        parts.push({ geom: crystal, color: accent, x: px, y: 1.32, z: pz, sx: 0.55, sy: 0.7, sz: 0.55, jitter: 0.08 });
      }
    }
    if (clampedLv >= 3) {
      // Arco trasero majestuoso de nivel 3
      parts.push({ geom: cyl, color: primary, x: -1.0, y: 1.35, z: -1.75, sx: 0.95, sy: 1.8, sz: 0.95, jitter: 0.06 });
      parts.push({ geom: cyl, color: primary, x: 1.0, y: 1.35, z: -1.75, sx: 0.95, sy: 1.8, sz: 0.95, jitter: 0.06 });
      parts.push({ geom: box, color: accent, x: 0, y: 2.3, z: -1.75, sx: 4.5, sy: 0.55, sz: 0.85, jitter: 0.06 });
      parts.push({ geom: crystal, color: accent, x: 0, y: 2.85, z: -1.75, sx: 0.95, sy: 1.25, sz: 0.95, jitter: 0.1 });
    }

    const merged = mergeColoredParts(parts);
    rim.dispose();
    floor.dispose();
    rock.dispose();
    spire.dispose();
    crystal.dispose();
    box.dispose();
    cyl.dispose();
    return merged;
  });
}

function getFarmGeometry(level) {
  const clampedLv = Math.max(1, Math.min(3, level || 1));
  const key = `building:farm:lv${clampedLv}`;

  return assetPool.getGeometry(key, () => {
    const soil = new THREE.BoxGeometry(3.2, 0.22, 3.2);
    const furrow = new THREE.BoxGeometry(2.75, 0.1, 0.36);
    const post = new THREE.CylinderGeometry(0.1, 0.12, 0.72, 6);
    const rail = new THREE.BoxGeometry(3.4, 0.1, 0.1);
    const silo = new THREE.CylinderGeometry(0.42, 0.46, 1.3, 7);
    const roof = new THREE.ConeGeometry(0.54, 0.6, 7);

    const woodHex = 0x8d5b32;
    const postHex = 0x6d4221;
    const soilHex = 0x523424;
    const furrowHex = 0x3e2518;

    const parts = [
      { geom: soil, color: soilHex, y: 0.11, jitter: 0.05 },
      { geom: furrow, color: furrowHex, y: 0.23, z: -0.95, jitter: 0.05 },
      { geom: furrow, color: furrowHex, y: 0.23, z: -0.32, jitter: 0.05 },
      { geom: furrow, color: furrowHex, y: 0.23, z: 0.32, jitter: 0.05 },
      { geom: furrow, color: furrowHex, y: 0.23, z: 0.95, jitter: 0.05 },
    ];

    // Cercado de madera perimetral
    const corners = [-1.62, 0, 1.62];
    for (let ix = 0; ix < corners.length; ix++) {
      for (let iz = 0; iz < corners.length; iz++) {
        if (ix === 1 && iz === 1) continue;
        // Dejar abertura frontal en el centro sur
        if (ix === 1 && iz === 2) continue;
        parts.push({ geom: post, color: postHex, x: corners[ix], y: 0.36, z: corners[iz], jitter: 0.06 });
      }
    }

    parts.push({ geom: rail, color: woodHex, x: 0, y: 0.48, z: -1.62, jitter: 0.05 });
    parts.push({ geom: rail, color: woodHex, x: -1.62, y: 0.48, z: 0, ry: Math.PI / 2, jitter: 0.05 });
    parts.push({ geom: rail, color: woodHex, x: 1.62, y: 0.48, z: 0, ry: Math.PI / 2, jitter: 0.05 });
    parts.push({ geom: rail, color: woodHex, x: -1.08, y: 0.48, z: 1.62, sx: 0.34, jitter: 0.05 });
    parts.push({ geom: rail, color: woodHex, x: 1.08, y: 0.48, z: 1.62, sx: 0.34, jitter: 0.05 });

    if (clampedLv >= 2) {
      parts.push({ geom: silo, color: 0xc29b61, x: -1.25, y: 0.7, z: -1.25, jitter: 0.06 });
      parts.push({ geom: roof, color: 0xc64935, x: -1.25, y: 1.62, z: -1.25, jitter: 0.06 });
    }
    if (clampedLv >= 3) {
      parts.push({ geom: silo, color: 0xd6b67c, x: 1.25, y: 0.85, z: -1.25, sx: 1.1, sy: 1.25, sz: 1.1, jitter: 0.06 });
      parts.push({ geom: roof, color: 0xd94826, x: 1.25, y: 1.95, z: -1.25, sx: 1.15, sy: 1.15, sz: 1.15, jitter: 0.06 });
    }

    const merged = mergeColoredParts(parts);
    soil.dispose();
    furrow.dispose();
    post.dispose();
    rail.dispose();
    silo.dispose();
    roof.dispose();
    return merged;
  });
}

function getFarmSproutsGeometry() {
  return assetPool.getGeometry('building:farm_sprouts_geom', () => {
    const cone = new THREE.ConeGeometry(0.18, 0.46, 5);
    const parts = [];
    const offsets = [-0.95, -0.32, 0.32, 0.95];
    for (let r = 0; r < offsets.length; r++) {
      for (let c = -1; c <= 1; c++) {
        parts.push({
          geom: cone,
          color: (r + c) % 2 === 0 ? 0x66bb6a : 0x81c784,
          x: c * 0.72 + ((r % 2) * 0.12 - 0.06),
          y: 0.42,
          z: offsets[r],
          rz: (c * 0.12),
          jitter: 0.08,
        });
      }
    }
    const merged = mergeColoredParts(parts);
    cone.dispose();
    return merged;
  });
}

function getFarmHarvestGeometry() {
  return assetPool.getGeometry('building:farm_harvest_geom', () => {
    const orb = new THREE.IcosahedronGeometry(0.28, 0);
    const leaf = new THREE.ConeGeometry(0.22, 0.52, 5);
    const parts = [];
    const offsets = [-0.95, -0.32, 0.32, 0.95];
    for (let r = 0; r < offsets.length; r++) {
      for (let c = -1; c <= 1; c++) {
        const px = c * 0.74;
        const pz = offsets[r];
        parts.push({ geom: leaf, color: 0x4caf50, x: px, y: 0.44, z: pz, sx: 1.1, sy: 0.9, sz: 1.1, jitter: 0.06 });
        parts.push({ geom: orb, color: (r + c) % 2 === 0 ? 0xfdd835 : 0xffb300, x: px, y: 0.74, z: pz, jitter: 0.08 });
      }
    }
    const merged = mergeColoredParts(parts);
    orb.dispose();
    leaf.dispose();
    return merged;
  });
}

function getSpecialBuildingGeometry(type, level) {
  const clampedLv = Math.max(1, Math.min(3, level || 1));
  const key = `building:special:${type}:lv${clampedLv}`;

  return assetPool.getGeometry(key, () => {
    if (type === 'breeding') {
      const base = new THREE.CylinderGeometry(2.3, 2.6, 0.45, 8);
      const peak1 = new THREE.ConeGeometry(1.15, 2.6, 6);
      const peak2 = new THREE.ConeGeometry(0.9, 2.1, 6);
      const gem = new THREE.OctahedronGeometry(0.48, 0);
      const merged = mergeColoredParts([
        { geom: base, color: 0x9c8b7a, y: 0.22, jitter: 0.06 },
        { geom: peak1, color: 0x7b6d63, x: -0.75, y: 1.5, z: -0.5, jitter: 0.1 },
        { geom: peak2, color: 0x8d7d72, x: 0.85, y: 1.3, z: -0.45, jitter: 0.1 },
        { geom: gem, color: 0xf472b6, x: 0, y: 1.25, z: 0.5, sx: 1.0, sy: 1.35, sz: 1.0, jitter: 0.08 },
      ]);
      base.dispose();
      peak1.dispose();
      peak2.dispose();
      gem.dispose();
      return merged;
    }

    // hatchery
    const base = new THREE.CylinderGeometry(1.45, 1.68, 0.42, 8);
    const tower = new THREE.CylinderGeometry(0.75, 0.95, 1.5, 7);
    const cap = new THREE.ConeGeometry(1.05, 0.9, 7);
    const nest = new THREE.CylinderGeometry(0.75, 0.65, 0.22, 7);
    const egg = new THREE.IcosahedronGeometry(0.36, 0);
    const merged = mergeColoredParts([
      { geom: base, color: 0xa19384, y: 0.21, jitter: 0.06 },
      { geom: tower, color: 0xc8b8a2, x: -0.35, y: 1.15, z: -0.35, jitter: 0.06 },
      { geom: cap, color: 0x3b82f6, x: -0.35, y: 2.3, z: -0.35, jitter: 0.08 },
      { geom: nest, color: 0xd4a359, x: 0.55, y: 0.52, z: 0.55, jitter: 0.06 },
      { geom: egg, color: 0xfde047, x: 0.55, y: 0.85, z: 0.55, sx: 0.85, sy: 1.25, sz: 0.85, jitter: 0.06 },
    ]);
    base.dispose();
    tower.dispose();
    cap.dispose();
    nest.dispose();
    egg.dispose();
    return merged;
  });
}

function getDragonSilhouetteGeometry() {
  return assetPool.getGeometry('building:dragon_silhouette_geom', () => {
    const body = new THREE.IcosahedronGeometry(0.36, 0);
    const chest = new THREE.IcosahedronGeometry(0.28, 0);
    const head = new THREE.BoxGeometry(0.34, 0.28, 0.42);
    const horn = new THREE.ConeGeometry(0.06, 0.24, 5);
    const wing = new THREE.BoxGeometry(0.68, 0.06, 0.34);
    const tail = new THREE.ConeGeometry(0.12, 0.62, 5);
    const leg = new THREE.CylinderGeometry(0.07, 0.09, 0.32, 5);

    const merged = mergeColoredParts([
      { geom: body, color: 0xffffff, y: 0.44, sx: 0.9, sy: 0.82, sz: 1.35, jitter: 0.05 },
      { geom: chest, color: 0xe2e8f0, y: 0.52, z: 0.28, sx: 0.9, sy: 0.9, sz: 0.9, jitter: 0.05 },
      { geom: head, color: 0xffffff, y: 0.8, z: 0.48, jitter: 0.05 },
      { geom: horn, color: 0xfef08a, x: -0.1, y: 1.0, z: 0.4, rx: -0.35, jitter: 0.05 },
      { geom: horn, color: 0xfef08a, x: 0.1, y: 1.0, z: 0.4, rx: -0.35, jitter: 0.05 },
      { geom: wing, color: 0xcbd5e1, x: -0.46, y: 0.66, z: -0.04, rz: 0.42, ry: 0.2, jitter: 0.06 },
      { geom: wing, color: 0xcbd5e1, x: 0.46, y: 0.66, z: -0.04, rz: -0.42, ry: -0.2, jitter: 0.06 },
      { geom: tail, color: 0xe2e8f0, y: 0.4, z: -0.68, rx: -Math.PI * 0.45, jitter: 0.05 },
      { geom: leg, color: 0xe2e8f0, x: -0.2, y: 0.16, z: 0.22, jitter: 0.05 },
      { geom: leg, color: 0xe2e8f0, x: 0.2, y: 0.16, z: 0.22, jitter: 0.05 },
      { geom: leg, color: 0xe2e8f0, x: -0.2, y: 0.16, z: -0.22, jitter: 0.05 },
      { geom: leg, color: 0xe2e8f0, x: 0.2, y: 0.16, z: -0.22, jitter: 0.05 },
    ]);

    body.dispose();
    chest.dispose();
    head.dispose();
    horn.dispose();
    wing.dispose();
    tail.dispose();
    leg.dispose();
    return merged;
  });
}

function getGoldCoinGeometry() {
  return assetPool.getGeometry('building:gold_coin_geom', () => {
    const rim = new THREE.CylinderGeometry(0.42, 0.42, 0.14, 10);
    const core = new THREE.OctahedronGeometry(0.24, 0);
    const merged = mergeColoredParts([
      { geom: rim, color: 0xfacc15, rx: Math.PI / 2, jitter: 0.06 },
      { geom: core, color: 0xfef08a, z: 0.08, sx: 0.9, sy: 1.1, sz: 0.45, jitter: 0.05 },
      { geom: core, color: 0xfef08a, z: -0.08, sx: 0.9, sy: 1.1, sz: 0.45, jitter: 0.05 },
    ]);
    rim.dispose();
    core.dispose();
    return merged;
  });
}

function getDragonStageScale(level) {
  if ((level || 1) >= 15) return 1.0;
  if ((level || 1) >= 5) return 0.82;
  return 0.64;
}

function rebuildPickTargets() {
  _pickTargets.length = 0;
  for (const entry of _buildings.values()) {
    if (entry.root) {
      _pickTargets.push(entry.root);
    }
  }
}

function syncResidentDragons(entry, building, state) {
  if (building.type !== 'habitat') return;

  const dragonUids = Array.isArray(building.dragonUids) ? building.dragonUids : [];
  const signature = dragonUids
    .map((uid) => {
      const d = state.dragons?.[uid];
      return d ? `${uid}:${d.speciesId}:${d.level}` : uid;
    })
    .join('|');

  if (entry.dragonSignature === signature) return;
  entry.dragonSignature = signature;

  // Limpiar mallas anteriores de dragones
  while (entry.dragonGroup.children.length > 0) {
    entry.dragonGroup.remove(entry.dragonGroup.children[0]);
  }
  entry.dragonAnimators.length = 0;

  if (dragonUids.length === 0) return;

  const dragonGeom = getDragonSilhouetteGeometry();
  const count = dragonUids.length;

  for (let i = 0; i < count; i++) {
    const uid = dragonUids[i];
    const dragon = state.dragons?.[uid];
    const species = dragon ? getSpeciesById(dragon.speciesId) : null;
    const primaryElem = species?.elements?.[0] || building.elementId || 'tierra';
    const elemDef = ELEMENTS[primaryElem] || ELEMENTS.tierra;

    const dragonMat = assetPool.getMaterial(`building:dragon_mat:${primaryElem}`, () => {
      return new THREE.MeshLambertMaterial({
        color: elemDef.hex,
        vertexColors: true,
      });
    });

    const mesh = new THREE.Mesh(dragonGeom, dragonMat);
    const scale = getDragonStageScale(dragon?.level || 1);
    mesh.scale.set(scale, scale, scale);
    mesh.userData = { buildingUid: building.uid, islandId: building.islandId };

    entry.dragonGroup.add(mesh);
    entry.dragonAnimators.push({
      mesh,
      baseScale: scale,
      phase: (i / Math.max(1, count)) * Math.PI * 2,
      orbitRadius: count === 1 ? 0.45 : 0.95,
      orbitSpeed: 0.45 + i * 0.08,
      bobSpeed: 3.0 + i * 0.4,
    });
  }
}

function buildBuildingEntry(building, state) {
  const { uid, islandId, type, defId, elementId, gx, gz, level = 1 } = building;
  const def = type === 'habitat'
    ? getHabitatDef(elementId || defId)
    : getBuildingDef(type, defId);

  const w = building.w || def?.w || (type === 'farm' || type === 'hatchery' ? 2 : 3);
  const h = building.h || def?.h || (type === 'farm' || type === 'hatchery' ? 2 : 3);

  const root = new THREE.Group();
  root.name = `Building_${uid}`;
  root.userData = { buildingUid: uid, islandId, type };

  // Sombra falsa en el suelo
  const shadow = getSharedShadowDisc(w, h);
  shadow.userData = { buildingUid: uid, islandId };
  root.add(shadow);

  // Geometría principal según tipo
  let mainGeom;
  if (type === 'habitat') {
    mainGeom = getHabitatGeometry(elementId || defId || 'tierra', level);
  } else if (type === 'farm') {
    mainGeom = getFarmGeometry(level);
  } else {
    mainGeom = getSpecialBuildingGeometry(type, level);
  }

  const buildingMat = assetPool.getMaterial('building:shared_lambert', () => {
    return new THREE.MeshLambertMaterial({ vertexColors: true });
  });

  const mainMesh = new THREE.Mesh(mainGeom, buildingMat);
  mainMesh.userData = { buildingUid: uid, islandId, type };
  root.add(mainMesh);

  let coinMesh = null;
  let dragonGroup = null;
  let sproutMesh = null;
  let harvestMesh = null;
  let anchorHeight = 3.2;

  if (type === 'habitat') {
    anchorHeight = 3.15 + level * 0.25;

    dragonGroup = new THREE.Group();
    dragonGroup.position.set(0, 0.42, 0.1);
    root.add(dragonGroup);

    const coinMat = assetPool.getMaterial('building:gold_coin_mat', () => {
      return new THREE.MeshBasicMaterial({ vertexColors: true });
    });
    coinMesh = new THREE.Mesh(getGoldCoinGeometry(), coinMat);
    coinMesh.position.set(0, 2.55 + level * 0.22, 0);
    coinMesh.visible = Math.floor(building.storedGold || 0) >= 1;
    coinMesh.userData = { buildingUid: uid, islandId };
    root.add(coinMesh);
  } else if (type === 'farm') {
    anchorHeight = 2.5 + level * 0.18;

    const cropMat = assetPool.getMaterial('building:crop_lambert', () => {
      return new THREE.MeshLambertMaterial({ vertexColors: true });
    });
    sproutMesh = new THREE.Mesh(getFarmSproutsGeometry(), cropMat);
    sproutMesh.visible = false;
    sproutMesh.userData = { buildingUid: uid, islandId };
    root.add(sproutMesh);

    harvestMesh = new THREE.Mesh(getFarmHarvestGeometry(), cropMat);
    harvestMesh.visible = false;
    harvestMesh.userData = { buildingUid: uid, islandId };
    root.add(harvestMesh);
  } else if (type === 'breeding') {
    anchorHeight = 3.4;
  } else if (type === 'hatchery') {
    anchorHeight = 2.9;
  }

  const worldPos = new THREE.Vector3();
  if (_islandRenderer) {
    _islandRenderer.gridToWorld(islandId, gx, gz, w, h, worldPos);
  }
  root.position.copy(worldPos);
  _rootGroup.add(root);

  const entry = {
    uid,
    islandId,
    type,
    defId,
    elementId: elementId || defId,
    gx,
    gz,
    w,
    h,
    level,
    storedGold: building.storedGold || 0,
    crop: building.crop || null,
    upgradeTimer: building.upgradeTimer || null,
    worldPos,
    anchorHeight,
    root,
    mainMesh,
    coinMesh,
    dragonGroup,
    dragonAnimators: [],
    dragonSignature: '',
    sproutMesh,
    harvestMesh,
  };

  if (type === 'habitat') {
    syncResidentDragons(entry, building, state);
  }

  return entry;
}

export const BuildingRenderer = {
  /**
   * Inicializa el renderizador de edificios.
   * @param {THREE.Scene} scene
   * @param {object} islandRenderer
   */
  init(scene, islandRenderer) {
    _scene = scene;
    _islandRenderer = islandRenderer;
    if (!_rootGroup) {
      _rootGroup = new THREE.Group();
      _rootGroup.name = 'BuildingsRoot';
    }
    if (_rootGroup.parent !== _scene) {
      _scene.add(_rootGroup);
    }
  },

  /**
   * Sincroniza edificios 3D con state.buildings (solo lectura).
   * @param {object} state
   */
  syncBuildings(state) {
    if (!state || !state.buildings || !_scene) return;

    const activeUids = new Set();
    let pickDirty = false;

    for (const [uid, building] of Object.entries(state.buildings)) {
      if (!building) continue;
      if (state.islands && state.islands[building.islandId] && !state.islands[building.islandId].unlocked) {
        continue;
      }

      activeUids.add(uid);
      let entry = _buildings.get(uid);
      const nextLv = building.level || 1;
      const needsRebuild =
        !entry ||
        entry.type !== building.type ||
        entry.defId !== building.defId ||
        entry.elementId !== (building.elementId || building.defId) ||
        entry.level !== nextLv;

      if (needsRebuild) {
        if (entry) {
          _rootGroup.remove(entry.root);
        }
        entry = buildBuildingEntry(building, state);
        _buildings.set(uid, entry);
        pickDirty = true;
      } else {
        // Actualizar posición si el edificio se movió en la grilla
        if (
          entry.gx !== building.gx ||
          entry.gz !== building.gz ||
          entry.islandId !== building.islandId
        ) {
          entry.gx = building.gx;
          entry.gz = building.gz;
          entry.islandId = building.islandId;
          entry.root.userData.islandId = building.islandId;
          entry.mainMesh.userData.islandId = building.islandId;
          if (_islandRenderer) {
            _islandRenderer.gridToWorld(building.islandId, building.gx, building.gz, entry.w, entry.h, entry.worldPos);
            entry.root.position.copy(entry.worldPos);
          }
        }

        entry.storedGold = building.storedGold || 0;
        entry.crop = building.crop || null;
        entry.upgradeTimer = building.upgradeTimer || null;

        if (entry.coinMesh) {
          entry.coinMesh.visible = Math.floor(entry.storedGold) >= 1;
        }
        if (entry.type === 'habitat') {
          syncResidentDragons(entry, building, state);
        }
      }
    }

    for (const [uid, entry] of _buildings.entries()) {
      if (!activeUids.has(uid)) {
        _rootGroup.remove(entry.root);
        _buildings.delete(uid);
        pickDirty = true;
      }
    }

    if (pickDirty) {
      rebuildPickTargets();
    }
  },

  /**
   * Retorna el grupo raíz 3D de un edificio por su uid.
   * @param {string} uid
   * @returns {THREE.Group | null}
   */
  getBuildingMesh(uid) {
    const entry = _buildings.get(uid);
    return entry ? entry.root : null;
  },

  /**
   * Llena outVec con la posición 3D sobre el edificio para proyectar indicadores 2D.
   * @param {string} uid
   * @param {THREE.Vector3} [outVec]
   * @returns {THREE.Vector3 | null}
   */
  getBuildingAnchorWorldPos(uid, outVec = null) {
    const entry = _buildings.get(uid);
    if (!entry) return null;
    const target = outVec || new THREE.Vector3();
    target.set(
      entry.worldPos.x,
      entry.worldPos.y + entry.anchorHeight,
      entry.worldPos.z
    );
    return target;
  },

  /**
   * Raycast NDC contra edificios activos.
   * @returns {{ buildingUid: string, islandId: string, worldPos: THREE.Vector3 } | null}
   */
  pickBuilding(ndcX, ndcY, camera) {
    if (!camera || _pickTargets.length === 0) return null;
    _ndc.set(ndcX, ndcY);
    _raycaster.setFromCamera(_ndc, camera);

    const hits = _raycaster.intersectObjects(_pickTargets, true);
    if (hits.length === 0) return null;

    let obj = hits[0].object;
    while (obj && (!obj.userData || !obj.userData.buildingUid)) {
      obj = obj.parent;
    }
    if (!obj || !obj.userData.buildingUid) return null;

    const uid = obj.userData.buildingUid;
    const entry = _buildings.get(uid);
    if (!entry) return null;

    return {
      buildingUid: uid,
      islandId: entry.islandId,
      worldPos: entry.worldPos.clone(),
    };
  },

  /**
   * Anima dragones residentes, monedas flotantes y estados de cultivo sin asignaciones.
   * @param {number} dt
   */
  update(dt) {
    _elapsedSec += dt;
    const nowMs = Date.now();

    for (const entry of _buildings.values()) {
      // Animación suave de moneda dorada flotante
      if (entry.coinMesh && entry.coinMesh.visible) {
        entry.coinMesh.rotation.y = _elapsedSec * 2.1;
        entry.coinMesh.position.y = (2.55 + entry.level * 0.22) + Math.sin(_elapsedSec * 3.0) * 0.14;
      }

      // Animación de siluetas de dragones en hábitats
      if (entry.dragonAnimators.length > 0) {
        const list = entry.dragonAnimators;
        for (let i = 0; i < list.length; i++) {
          const anim = list[i];
          const t = _elapsedSec * anim.orbitSpeed + anim.phase;
          const x = Math.cos(t) * anim.orbitRadius;
          const z = Math.sin(t) * anim.orbitRadius;
          const hop = Math.abs(Math.sin(_elapsedSec * anim.bobSpeed + anim.phase)) * 0.14;
          anim.mesh.position.set(x, hop, z);
          // Mirar en dirección tangente de la órbita
          anim.mesh.rotation.y = -t;
          anim.mesh.rotation.z = Math.sin(_elapsedSec * anim.bobSpeed + anim.phase) * 0.05;
        }
      }

      // Estados visuales de cultivo en granjas
      if (entry.type === 'farm' && entry.sproutMesh && entry.harvestMesh) {
        const crop = entry.crop;
        if (!crop) {
          entry.sproutMesh.visible = false;
          entry.harvestMesh.visible = false;
        } else if (nowMs >= crop.endsAt) {
          entry.sproutMesh.visible = false;
          entry.harvestMesh.visible = true;
          const pulse = 1.0 + Math.sin(_elapsedSec * 3.6) * 0.055;
          entry.harvestMesh.scale.set(pulse, pulse, pulse);
          entry.harvestMesh.position.y = Math.sin(_elapsedSec * 2.8) * 0.04;
        } else {
          entry.sproutMesh.visible = true;
          entry.harvestMesh.visible = false;
          const dur = crop.durationMs > 0 ? crop.durationMs : 1;
          const progress = Math.min(1, Math.max(0, (nowMs - crop.startedAt) / dur));
          const growScale = 0.55 + progress * 0.5;
          entry.sproutMesh.scale.set(1, growScale, 1);
          entry.sproutMesh.rotation.z = Math.sin(_elapsedSec * 2.0) * 0.03;
        }
      }

      // Pulso visual si el edificio está mejorándose
      if (entry.upgradeTimer && nowMs < entry.upgradeTimer.endsAt) {
        const upPulse = 0.97 + Math.sin(_elapsedSec * 6.0) * 0.03;
        entry.mainMesh.scale.set(upPulse, 1.03 - (upPulse - 0.97), upPulse);
      } else if (entry.mainMesh.scale.x !== 1) {
        entry.mainMesh.scale.set(1, 1, 1);
      }
    }
  },
};
