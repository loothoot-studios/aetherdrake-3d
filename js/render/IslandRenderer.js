import * as THREE from 'three';
import { ISLAND_DEFS, getIslandDef } from '../data/islands.js';
import { eventBus } from '../core/EventBus.js';
import { assetPool } from './AssetPool.js';

// Objetos temporales pre-asignados a nivel de módulo (CERO alocaciones en update/render)
const _tmpPos = new THREE.Vector3();
const _tmpScale = new THREE.Vector3();
const _tmpEuler = new THREE.Euler();
const _tmpQuat = new THREE.Quaternion();
const _tmpMat4 = new THREE.Matrix4();
const _tmpHit = new THREE.Vector3();
const _upVec = new THREE.Vector3(0, 1, 0);
const _groundPlane = new THREE.Plane(_upVec, 0);
const _ndc = new THREE.Vector2();
const _raycaster = new THREE.Raycaster();
const _baseColor = new THREE.Color();
const _altColor = new THREE.Color();
const _mixColor = new THREE.Color();

let _scene = null;
let _rootGroup = null;
let _cloudsMesh = null;
let _elapsedSec = 0;

/** @type {Map<string, object>} */
const _islands = new Map();
/** @type {THREE.Mesh[]} */
const _obstaclePickList = [];
/** @type {Array<{ x: number, y: number, z: number, speed: number, sx: number, sy: number, sz: number, phase: number, ry: number }>} */
const _cloudInstances = [];
/** @type {Array<() => void>} */
const _unsubscribers = [];

function hash2D(x, z, seed = 1337) {
  let n = Math.imul(x * 374761393 + z * 668265263 + seed * 1442695041, 1274126177);
  n = (n ^ (n >>> 13)) >>> 0;
  return (n % 10000) / 10000;
}

/**
 * Une múltiples primitivas coloreadas en una sola BufferGeometry no indexada
 * con normales planas facetadas y colores por vértice (1 draw call).
 */
function mergeColoredParts(parts) {
  const prepared = [];
  let totalVertices = 0;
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
    totalVertices += vCount;
    prepared.push({ g, vCount, colorHex: p.color, jitter: p.jitter || 0 });
  }

  const positions = new Float32Array(totalVertices * 3);
  const normals = new Float32Array(totalVertices * 3);
  const colors = new Float32Array(totalVertices * 3);

  let offset = 0;
  for (let i = 0; i < prepared.length; i++) {
    const { g, vCount, colorHex, jitter } = prepared[i];
    const posArr = g.attributes.position.array;
    const normArr = g.attributes.normal.array;
    positions.set(posArr, offset * 3);
    normals.set(normArr, offset * 3);

    col.setHex(colorHex);
    for (let v = 0; v < vCount; v++) {
      const triIdx = Math.floor(v / 3);
      const shade = jitter > 0 ? 1 + (hash2D(triIdx, i, 97) - 0.5) * jitter : 1;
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

/**
 * Construye plataforma superior facetada de la isla con superficie plana en y = 0.
 */
function buildIslandTopGeometry(islandDef) {
  const { id, gridW, gridH, tileSize, biome } = islandDef;
  const key = `island:${id}:top_${gridW}x${gridH}`;

  return assetPool.getGeometry(key, () => {
    const halfW = (gridW * tileSize) * 0.5;
    const halfH = (gridH * tileSize) * 0.5;
    const margin = 0.75;
    const outerW = halfW + margin;
    const outerH = halfH + margin;

    const verts = [];
    const cols = [];

    _baseColor.setHex(biome?.topHex ?? 0x4caf50);
    _altColor.setHex(biome?.accentHex ?? 0x81c784);

    function pushTri(x1, y1, z1, x2, y2, z2, x3, y3, z3, c) {
      verts.push(x1, y1, z1, x2, y2, z2, x3, y3, z3);
      cols.push(c.r, c.g, c.b, c.r, c.g, c.b, c.r, c.g, c.b);
    }

    // Grilla jugable superior exacta en y = 0.0
    for (let gx = 0; gx < gridW; gx++) {
      for (let gz = 0; gz < gridH; gz++) {
        const x0 = -halfW + gx * tileSize;
        const x1 = x0 + tileSize;
        const z0 = -halfH + gz * tileSize;
        const z1 = z0 + tileSize;

        const checker = (gx + gz) % 2 === 0 ? 0.08 : 0.22;
        const noise = hash2D(gx, gz, 41) * 0.14;
        _mixColor.copy(_baseColor).lerp(_altColor, checker + noise);

        // Triángulo 1 (CCW mirando hacia +Y)
        pushTri(x0, 0, z0, x0, 0, z1, x1, 0, z1, _mixColor);
        // Triángulo 2 ligeramente variado para estética low-poly
        _mixColor.multiplyScalar(0.975);
        pushTri(x0, 0, z0, x1, 0, z1, x1, 0, z0, _mixColor);
      }
    }

    // Borde verde biselado perimetral (fuera del área jugable)
    _mixColor.copy(_baseColor).multiplyScalar(0.92);
    const bevelY = -0.32;
    // Norte (-Z)
    pushTri(-halfW, 0, -halfH, halfW, 0, -halfH, outerW, bevelY, -outerH, _mixColor);
    pushTri(-halfW, 0, -halfH, outerW, bevelY, -outerH, -outerW, bevelY, -outerH, _mixColor);
    // Sur (+Z)
    pushTri(-halfW, 0, halfH, -outerW, bevelY, outerH, outerW, bevelY, outerH, _mixColor);
    pushTri(-halfW, 0, halfH, outerW, bevelY, outerH, halfW, 0, halfH, _mixColor);
    // Oeste (-X)
    pushTri(-halfW, 0, -halfH, -outerW, bevelY, -outerH, -outerW, bevelY, outerH, _mixColor);
    pushTri(-halfW, 0, -halfH, -outerW, bevelY, outerH, -halfW, 0, halfH, _mixColor);
    // Este (+X)
    pushTri(halfW, 0, -halfH, halfW, 0, halfH, outerW, bevelY, outerH, _mixColor);
    pushTri(halfW, 0, -halfH, outerW, bevelY, outerH, outerW, bevelY, -outerH, _mixColor);

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geom.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    geom.computeVertexNormals();
    geom.computeBoundingSphere();
    return geom;
  });
}

/**
 * Construye el borde de piedra caliza y la parte inferior cónica rocosa facetada.
 */
function buildIslandBaseGeometry(islandDef) {
  const { id, gridW, gridH, tileSize, biome } = islandDef;
  const key = `island:${id}:base_${gridW}x${gridH}`;

  return assetPool.getGeometry(key, () => {
    const halfW = (gridW * tileSize) * 0.5;
    const halfH = (gridH * tileSize) * 0.5;
    const rimRadiusX = halfW + 1.15;
    const rimRadiusZ = halfH + 1.15;

    const rimHex = biome?.rimHex ?? 0xc8b48a;
    const rockHex = biome?.rockHex ?? 0x6d5c4d;
    const accentHex = biome?.accentHex ?? 0x81c784;

    const parts = [];

    // Borde perimetral de caliza cálida (y = -0.3 .. -1.9)
    const rimSegs = 16;
    const rimOuter = [];
    const rimInner = [];
    for (let i = 0; i < rimSegs; i++) {
      const a = (i / rimSegs) * Math.PI * 2;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      // Superelipse suave cuadrada para rodear la grilla rectangular
      const powX = Math.sign(cos) * Math.pow(Math.abs(cos), 0.48);
      const powZ = Math.sign(sin) * Math.pow(Math.abs(sin), 0.48);
      const jitter = 0.96 + hash2D(i, 7, 19) * 0.1;
      rimOuter.push([powX * (rimRadiusX + 0.45) * jitter, powZ * (rimRadiusZ + 0.45) * jitter]);
      rimInner.push([powX * (halfW + 0.35), powZ * (halfH + 0.35)]);
    }

    const verts = [];
    const cols = [];
    const colRim = new THREE.Color(rimHex);
    const colRock = new THREE.Color(rockHex);
    const colDarkRock = new THREE.Color(rockHex).multiplyScalar(0.68);
    const colAccent = new THREE.Color(accentHex);

    function addTri(a, b, c, colorObj, shade = 1) {
      verts.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
      const r = Math.min(1, colorObj.r * shade);
      const g = Math.min(1, colorObj.g * shade);
      const bl = Math.min(1, colorObj.b * shade);
      cols.push(r, g, bl, r, g, bl, r, g, bl);
    }

    // Anillos de la caliza + cono rocoso inferior
    for (let i = 0; i < rimSegs; i++) {
      const next = (i + 1) % rimSegs;
      const [ox0, oz0] = rimOuter[i];
      const [ox1, oz1] = rimOuter[next];
      const [ix0, iz0] = rimInner[i];
      const [ix1, iz1] = rimInner[next];

      const shade = 0.92 + hash2D(i, 11, 31) * 0.14;
      const yTop = -0.25;
      const yRimMid = -0.85;
      const yRimBot = -2.05;

      // Repisa superior caliza
      addTri([ix0, yTop, iz0], [ox0, yRimMid, oz0], [ox1, yRimMid, oz1], colRim, shade * 1.05);
      addTri([ix0, yTop, iz0], [ox1, yRimMid, oz1], [ix1, yTop, iz1], colRim, shade * 1.05);

      // Pared vertical caliza
      const r2x0 = ox0 * 0.92;
      const r2z0 = oz0 * 0.92;
      const r2x1 = ox1 * 0.92;
      const r2z1 = oz1 * 0.92;
      addTri([ox0, yRimMid, oz0], [r2x0, yRimBot, r2z0], [r2x1, yRimBot, r2z1], colRim, shade * 0.88);
      addTri([ox0, yRimMid, oz0], [r2x1, yRimBot, r2z1], [ox1, yRimMid, oz1], colRim, shade * 0.88);

      // Nivel rocoso superior
      const r3x0 = ox0 * (0.64 + hash2D(i, 3, 53) * 0.08);
      const r3z0 = oz0 * (0.64 + hash2D(i, 3, 53) * 0.08);
      const r3x1 = ox1 * (0.64 + hash2D(next, 3, 53) * 0.08);
      const r3z1 = oz1 * (0.64 + hash2D(next, 3, 53) * 0.08);
      const yRockMid = -5.6 - hash2D(i, 5, 67) * 1.1;
      const yRockMidNext = -5.6 - hash2D(next, 5, 67) * 1.1;
      addTri([r2x0, yRimBot, r2z0], [r3x0, yRockMid, r3z0], [r3x1, yRockMidNext, r3z1], colRock, shade);
      addTri([r2x0, yRimBot, r2z0], [r3x1, yRockMidNext, r3z1], [r2x1, yRimBot, r2z1], colRock, shade * 0.94);

      // Nivel rocoso inferior hacia aguja cónica
      const r4x0 = ox0 * 0.25;
      const r4z0 = oz0 * 0.25;
      const r4x1 = ox1 * 0.25;
      const r4z1 = oz1 * 0.25;
      const yRockLow = -9.8;
      addTri([r3x0, yRockMid, r3z0], [r4x0, yRockLow, r4z0], [r4x1, yRockLow, r4z1], colDarkRock, shade * 1.05);
      addTri([r3x0, yRockMid, r3z0], [r4x1, yRockLow, r4z1], [r3x1, yRockMidNext, r3z1], colDarkRock, shade * 0.95);

      // Punta cónica rocosa final
      addTri([r4x0, yRockLow, r4z0], [0, -13.4, 0], [r4x1, yRockLow, r4z1], colDarkRock, shade * 0.85);
    }

    // Cristal etéreo pequeño en la punta inferior (acento visual)
    const tipGeom = new THREE.OctahedronGeometry(0.95, 0);
    parts.push({ geom: tipGeom, color: accentHex, x: 0, y: -13.6, z: 0, sx: 0.9, sy: 1.7, sz: 0.9, jitter: 0.08 });

    const baseGeom = new THREE.BufferGeometry();
    baseGeom.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    baseGeom.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    baseGeom.computeVertexNormals();

    const tipMerged = mergeColoredParts(parts);
    tipGeom.dispose();

    // Unir baseGeom + tipMerged en una sola geometría
    const p1 = baseGeom.attributes.position.array;
    const n1 = baseGeom.attributes.normal.array;
    const c1 = baseGeom.attributes.color.array;
    const p2 = tipMerged.attributes.position.array;
    const n2 = tipMerged.attributes.normal.array;
    const c2 = tipMerged.attributes.color.array;

    const totalLen = p1.length + p2.length;
    const outP = new Float32Array(totalLen);
    const outN = new Float32Array(totalLen);
    const outC = new Float32Array(totalLen);

    outP.set(p1, 0);
    outP.set(p2, p1.length);
    outN.set(n1, 0);
    outN.set(n2, n1.length);
    outC.set(c1, 0);
    outC.set(c2, c1.length);

    baseGeom.dispose();
    tipMerged.dispose();

    const finalGeom = new THREE.BufferGeometry();
    finalGeom.setAttribute('position', new THREE.BufferAttribute(outP, 3));
    finalGeom.setAttribute('normal', new THREE.BufferAttribute(outN, 3));
    finalGeom.setAttribute('color', new THREE.BufferAttribute(outC, 3));
    finalGeom.computeBoundingSphere();
    return finalGeom;
  });
}

function getObstacleGeometry(defId) {
  return assetPool.getGeometry(`obstacle:${defId}`, () => {
    if (defId === 'tree_alba') {
      const trunk = new THREE.CylinderGeometry(0.16, 0.28, 0.95, 6);
      const crown1 = new THREE.ConeGeometry(0.78, 1.15, 7);
      const crown2 = new THREE.ConeGeometry(0.56, 0.92, 7);
      const base = new THREE.CylinderGeometry(0.55, 0.6, 0.08, 7);
      const merged = mergeColoredParts([
        { geom: base, color: 0x3b7a3e, y: 0.04, jitter: 0.04 },
        { geom: trunk, color: 0x7a5230, y: 0.48, jitter: 0.05 },
        { geom: crown1, color: 0x2e8b47, y: 1.25, jitter: 0.08 },
        { geom: crown2, color: 0x4caf50, y: 1.85, ry: 0.45, jitter: 0.08 },
      ]);
      trunk.dispose();
      crown1.dispose();
      crown2.dispose();
      base.dispose();
      return merged;
    }

    if (defId === 'crystal_alba') {
      const base = new THREE.CylinderGeometry(0.62, 0.72, 0.22, 6);
      const shard1 = new THREE.OctahedronGeometry(0.42, 0);
      const shard2 = new THREE.OctahedronGeometry(0.32, 0);
      const shard3 = new THREE.OctahedronGeometry(0.28, 0);
      const merged = mergeColoredParts([
        { geom: base, color: 0x4d5466, y: 0.11, jitter: 0.08 },
        { geom: shard1, color: 0x38bdf8, x: 0.0, y: 0.72, z: 0.0, sx: 0.72, sy: 1.65, sz: 0.72, rz: 0.1, jitter: 0.12 },
        { geom: shard2, color: 0xa855f7, x: 0.34, y: 0.5, z: 0.18, sx: 0.65, sy: 1.4, sz: 0.65, rz: -0.38, rx: 0.2, jitter: 0.12 },
        { geom: shard3, color: 0x67e8f9, x: -0.3, y: 0.44, z: -0.15, sx: 0.62, sy: 1.3, sz: 0.62, rz: 0.42, rx: -0.15, jitter: 0.12 },
      ]);
      base.dispose();
      shard1.dispose();
      shard2.dispose();
      shard3.dispose();
      return merged;
    }

    // Default: rock_alba
    const b1 = new THREE.DodecahedronGeometry(0.58, 0);
    const b2 = new THREE.DodecahedronGeometry(0.38, 0);
    const b3 = new THREE.DodecahedronGeometry(0.26, 0);
    const merged = mergeColoredParts([
      { geom: b1, color: 0x7e8891, x: -0.06, y: 0.38, z: 0.02, sx: 1.1, sy: 0.82, sz: 0.95, ry: 0.4, jitter: 0.1 },
      { geom: b2, color: 0x9aa4ad, x: 0.38, y: 0.25, z: 0.22, sx: 0.95, sy: 0.75, sz: 0.9, rx: 0.3, jitter: 0.1 },
      { geom: b3, color: 0x66707a, x: -0.34, y: 0.18, z: -0.25, sx: 1.0, sy: 0.7, sz: 1.0, rz: 0.5, jitter: 0.1 },
    ]);
    b1.dispose();
    b2.dispose();
    b3.dispose();
    return merged;
  });
}

function createCloudSystem(scene) {
  const cloudGeom = assetPool.getGeometry('island:cloud_cluster', () => {
    const p1 = new THREE.IcosahedronGeometry(1.15, 0);
    const p2 = new THREE.IcosahedronGeometry(0.88, 0);
    const p3 = new THREE.IcosahedronGeometry(0.82, 0);
    const p4 = new THREE.IcosahedronGeometry(0.65, 0);
    const merged = mergeColoredParts([
      { geom: p1, color: 0xf8fbff, x: 0.0, y: 0.12, z: 0.0, sx: 1.35, sy: 0.62, sz: 1.0, jitter: 0.04 },
      { geom: p2, color: 0xeaf4ff, x: -0.95, y: -0.05, z: 0.15, sx: 1.05, sy: 0.55, sz: 0.88, jitter: 0.04 },
      { geom: p3, color: 0xf1f7ff, x: 0.98, y: -0.02, z: -0.1, sx: 1.1, sy: 0.56, sz: 0.92, jitter: 0.04 },
      { geom: p4, color: 0xdbeafe, x: 0.25, y: 0.35, z: 0.25, sx: 0.9, sy: 0.5, sz: 0.8, jitter: 0.04 },
    ]);
    p1.dispose();
    p2.dispose();
    p3.dispose();
    p4.dispose();
    return merged;
  });

  const cloudMat = assetPool.getMaterial('island:cloud_mat', () => {
    return new THREE.MeshLambertMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.88,
    });
  });

  const count = 20;
  _cloudsMesh = new THREE.InstancedMesh(cloudGeom, cloudMat, count);
  _cloudsMesh.name = 'DriftingClouds';
  _cloudsMesh.frustumCulled = false;

  _cloudInstances.length = 0;
  for (let i = 0; i < count; i++) {
    const isLowerBand = i < 14;
    const x = -85 + (i / count) * 170 + (hash2D(i, 1, 71) - 0.5) * 18;
    const y = isLowerBand
      ? -13.5 - hash2D(i, 2, 71) * 8.5
      : 7.5 + hash2D(i, 3, 71) * 9.0;
    const z = isLowerBand
      ? -65 + hash2D(i, 4, 71) * 130
      : (hash2D(i, 5, 71) > 0.5 ? 1 : -1) * (36 + hash2D(i, 6, 71) * 44);
    const scaleBase = isLowerBand ? 2.1 + hash2D(i, 7, 71) * 2.2 : 1.7 + hash2D(i, 8, 71) * 1.6;

    _cloudInstances.push({
      x,
      y,
      z,
      speed: 0.45 + hash2D(i, 9, 71) * 0.65,
      sx: scaleBase * (1.1 + hash2D(i, 10, 71) * 0.4),
      sy: scaleBase * 0.72,
      sz: scaleBase * (0.9 + hash2D(i, 11, 71) * 0.3),
      phase: hash2D(i, 12, 71) * Math.PI * 2,
      ry: hash2D(i, 13, 71) * Math.PI,
    });
  }

  updateCloudsMatrices(0);
  scene.add(_cloudsMesh);
}

function updateCloudsMatrices(elapsedSec) {
  if (!_cloudsMesh) return;
  for (let i = 0; i < _cloudInstances.length; i++) {
    const c = _cloudInstances[i];
    const bob = Math.sin(elapsedSec * 0.55 + c.phase) * 0.25;
    _tmpPos.set(c.x, c.y + bob, c.z);
    _tmpEuler.set(0, c.ry, 0);
    _tmpQuat.setFromEuler(_tmpEuler);
    _tmpScale.set(c.sx, c.sy, c.sz);
    _tmpMat4.compose(_tmpPos, _tmpQuat, _tmpScale);
    _cloudsMesh.setMatrixAt(i, _tmpMat4);
  }
  _cloudsMesh.instanceMatrix.needsUpdate = true;
}

function createGridOverlay(islandDef) {
  const { id, gridW, gridH, tileSize } = islandDef;
  const halfW = (gridW * tileSize) * 0.5;
  const halfH = (gridH * tileSize) * 0.5;

  const gridGroup = new THREE.Group();
  gridGroup.name = `GridOverlay_${id}`;
  gridGroup.visible = false;

  const lineGeom = assetPool.getGeometry(`island:${id}:grid_lines_${gridW}x${gridH}`, () => {
    const pts = [];
    for (let x = 0; x <= gridW; x++) {
      const wx = -halfW + x * tileSize;
      pts.push(wx, 0.035, -halfH, wx, 0.035, halfH);
    }
    for (let z = 0; z <= gridH; z++) {
      const wz = -halfH + z * tileSize;
      pts.push(-halfW, 0.035, wz, halfW, 0.035, wz);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    return g;
  });

  const lineMat = assetPool.getMaterial('island:grid_line_mat', () => {
    return new THREE.LineBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
  });

  const gridLines = new THREE.LineSegments(lineGeom, lineMat);
  gridGroup.add(gridLines);

  // Rectángulo de vista previa escalable (unidad 1x1)
  const previewPlaneGeom = assetPool.getGeometry('island:preview_plane', () => {
    const g = new THREE.PlaneGeometry(1, 1);
    g.rotateX(-Math.PI / 2);
    return g;
  });
  const previewBorderGeom = assetPool.getGeometry('island:preview_border', () => {
    const pts = [
      -0.5, 0, -0.5, 0.5, 0, -0.5,
      0.5, 0, -0.5, 0.5, 0, 0.5,
      0.5, 0, 0.5, -0.5, 0, 0.5,
      -0.5, 0, 0.5, -0.5, 0, -0.5,
    ];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    return g;
  });

  const previewFillMat = new THREE.MeshBasicMaterial({
    color: 0x22c55e,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const previewLineMat = new THREE.LineBasicMaterial({
    color: 0x4ade80,
    transparent: true,
    opacity: 0.95,
  });

  const previewGroup = new THREE.Group();
  previewGroup.visible = false;
  previewGroup.position.set(0, 0.055, 0);

  const previewFill = new THREE.Mesh(previewPlaneGeom, previewFillMat);
  const previewBorder = new THREE.LineSegments(previewBorderGeom, previewLineMat);
  previewBorder.position.set(0, 0.015, 0);
  previewGroup.add(previewFill, previewBorder);

  gridGroup.add(previewGroup);

  return {
    gridGroup,
    previewGroup,
    previewFillMat,
    previewLineMat,
  };
}

function rebuildObstaclePickList() {
  _obstaclePickList.length = 0;
  for (const entry of _islands.values()) {
    for (const mesh of entry.obstacles.values()) {
      _obstaclePickList.push(mesh);
    }
  }
}

export const IslandRenderer = {
  /**
   * Inicializa el renderizador de islas dentro de la escena.
   * @param {THREE.Scene} scene
   */
  init(scene) {
    _scene = scene;
    if (!_rootGroup) {
      _rootGroup = new THREE.Group();
      _rootGroup.name = 'IslandsRoot';
      _scene.add(_rootGroup);
    } else if (_rootGroup.parent !== _scene) {
      _scene.add(_rootGroup);
    }

    if (!_cloudsMesh) {
      createCloudSystem(_scene);
    } else if (_cloudsMesh.parent !== _scene) {
      _scene.add(_cloudsMesh);
    }

    while (_unsubscribers.length > 0) {
      const unsub = _unsubscribers.pop();
      if (typeof unsub === 'function') unsub();
    }

    _unsubscribers.push(
      eventBus.on('ui:placement_mode_changed', (payload) => {
        if (!payload || !payload.active) {
          for (const islandId of _islands.keys()) {
            this.setGridOverlay(islandId, false, null);
          }
        }
      })
    );
  },

  /**
   * Sincroniza islas desbloqueadas y sus obstáculos desde el estado (solo lectura).
   * @param {object} state
   */
  syncIslands(state) {
    if (!state || !state.islands || !_scene) return;

    for (const [islandId, islandState] of Object.entries(state.islands)) {
      if (!islandState || !islandState.unlocked) continue;

      const islandDef = getIslandDef(islandId) || ISLAND_DEFS?.[islandId];
      if (!islandDef) continue;

      let entry = _islands.get(islandId);
      if (!entry) {
        entry = this.renderIsland(islandDef);
      }

      // Sincronizar obstáculos actuales
      const nextObstacles = Array.isArray(islandState.obstacles) ? islandState.obstacles : [];
      const activeUids = new Set();
      let pickListDirty = false;

      for (let i = 0; i < nextObstacles.length; i++) {
        const obs = nextObstacles[i];
        activeUids.add(obs.uid);

        let mesh = entry.obstacles.get(obs.uid);
        if (!mesh) {
          const geom = getObstacleGeometry(obs.defId);
          const mat = assetPool.getMaterial('island:obstacle_mat', () => {
            return new THREE.MeshLambertMaterial({ vertexColors: true });
          });
          mesh = new THREE.Mesh(geom, mat);
          mesh.userData = { obstacleUid: obs.uid, islandId };
          entry.obstaclesGroup.add(mesh);
          entry.obstacles.set(obs.uid, mesh);
          pickListDirty = true;
        }

        this.gridToWorld(islandId, obs.gx, obs.gz, obs.w || 1, obs.h || 1, _tmpPos);
        // Convertir a coordenadas locales del grupo de la isla
        mesh.position.set(
          _tmpPos.x - entry.worldOffset.x,
          0,
          _tmpPos.z - entry.worldOffset.z
        );
        mesh.userData.clearing = Boolean(obs.clearTimer);
        if (!obs.clearTimer) {
          mesh.scale.set(1, 1, 1);
        }
      }

      for (const [uid, mesh] of entry.obstacles.entries()) {
        if (!activeUids.has(uid)) {
          entry.obstaclesGroup.remove(mesh);
          entry.obstacles.delete(uid);
          pickListDirty = true;
        }
      }

      if (pickListDirty) {
        rebuildObstaclePickList();
      }
    }
  },

  /**
   * Construye o retorna una isla procedural low-poly completa.
   * @param {object} islandDef
   */
  renderIsland(islandDef) {
    if (!islandDef || !_rootGroup) return null;
    if (_islands.has(islandDef.id)) {
      return _islands.get(islandDef.id);
    }

    const { id, gridW, gridH, tileSize, biome, worldOffset = { x: 0, y: 0, z: 0 } } = islandDef;
    const islandGroup = new THREE.Group();
    islandGroup.name = `Island_${id}`;
    islandGroup.position.set(worldOffset.x || 0, worldOffset.y || 0, worldOffset.z || 0);

    const terrainMat = assetPool.getMaterial('island:terrain_lambert', () => {
      return new THREE.MeshLambertMaterial({ vertexColors: true });
    });

    // Plataforma superior facetada (y = 0)
    const topGeom = buildIslandTopGeometry(islandDef);
    const topMesh = new THREE.Mesh(topGeom, terrainMat);
    topMesh.name = `IslandTop_${id}`;
    islandGroup.add(topMesh);

    // Borde de caliza + cono rocoso inferior
    const baseGeom = buildIslandBaseGeometry(islandDef);
    const baseMesh = new THREE.Mesh(baseGeom, terrainMat);
    baseMesh.name = `IslandBase_${id}`;
    islandGroup.add(baseMesh);

    // Hierba / piedras decorativas perimetrales (InstancedMesh, 1 draw call)
    const halfW = (gridW * tileSize) * 0.5;
    const halfH = (gridH * tileSize) * 0.5;
    const tuftGeom = assetPool.getGeometry('island:tuft_geom', () => {
      const c1 = new THREE.ConeGeometry(0.22, 0.55, 5);
      const c2 = new THREE.ConeGeometry(0.16, 0.42, 5);
      const m = mergeColoredParts([
        { geom: c1, color: 0xffffff, y: 0.25, jitter: 0.08 },
        { geom: c2, color: 0xe2f5e6, x: 0.16, y: 0.18, rz: -0.25, jitter: 0.08 },
      ]);
      c1.dispose();
      c2.dispose();
      return m;
    });
    const tuftMat = assetPool.getMaterial(`island:${id}:tuft_mat`, () => {
      return new THREE.MeshLambertMaterial({
        color: biome?.accentHex ?? 0x81c784,
        vertexColors: true,
      });
    });

    const tuftCount = 24;
    const tuftsMesh = new THREE.InstancedMesh(tuftGeom, tuftMat, tuftCount);
    tuftsMesh.name = `IslandTufts_${id}`;
    for (let i = 0; i < tuftCount; i++) {
      const side = i % 4;
      const t = ((Math.floor(i / 4) + 0.5) / (tuftCount / 4)) * 2 - 1; // -1..+1
      const jitter = (hash2D(i, 19, 83) - 0.5) * 0.8;
      let tx = 0;
      let tz = 0;
      if (side === 0) {
        tx = t * (halfW - 0.5) + jitter;
        tz = -(halfH + 0.35);
      } else if (side === 1) {
        tx = t * (halfW - 0.5) + jitter;
        tz = halfH + 0.35;
      } else if (side === 2) {
        tx = -(halfW + 0.35);
        tz = t * (halfH - 0.5) + jitter;
      } else {
        tx = halfW + 0.35;
        tz = t * (halfH - 0.5) + jitter;
      }
      const sc = 0.7 + hash2D(i, 23, 83) * 0.65;
      _tmpPos.set(tx, -0.15, tz);
      _tmpEuler.set(0, hash2D(i, 29, 83) * Math.PI * 2, 0);
      _tmpQuat.setFromEuler(_tmpEuler);
      _tmpScale.set(sc, sc, sc);
      _tmpMat4.compose(_tmpPos, _tmpQuat, _tmpScale);
      tuftsMesh.setMatrixAt(i, _tmpMat4);
    }
    tuftsMesh.instanceMatrix.needsUpdate = true;
    islandGroup.add(tuftsMesh);

    // Mini rocas flotantes orbitando suavemente (InstancedMesh, 1 draw call)
    const miniRockGeom = assetPool.getGeometry('island:mini_rock_geom', () => {
      const d = new THREE.DodecahedronGeometry(0.62, 0);
      const m = mergeColoredParts([
        { geom: d, color: 0xffffff, sx: 1.1, sy: 0.78, sz: 0.92, jitter: 0.14 },
      ]);
      d.dispose();
      return m;
    });
    const miniRockMat = assetPool.getMaterial(`island:${id}:mini_rock_mat`, () => {
      return new THREE.MeshLambertMaterial({
        color: biome?.rockHex ?? 0x6d5c4d,
        vertexColors: true,
      });
    });

    const rockCount = 12;
    const floatingRocksMesh = new THREE.InstancedMesh(miniRockGeom, miniRockMat, rockCount);
    floatingRocksMesh.name = `FloatingRocks_${id}`;
    floatingRocksMesh.frustumCulled = false;

    const floatingRocks = [];
    for (let i = 0; i < rockCount; i++) {
      floatingRocks.push({
        angle: (i / rockCount) * Math.PI * 2 + hash2D(i, 1, 91) * 0.4,
        radius: Math.max(halfW, halfH) + 3.0 + hash2D(i, 2, 91) * 4.5,
        baseY: -2.0 - hash2D(i, 3, 91) * 5.8,
        orbitSpeed: (0.04 + hash2D(i, 4, 91) * 0.05) * (i % 2 === 0 ? 1 : -1),
        bobAmp: 0.35 + hash2D(i, 5, 91) * 0.35,
        bobFreq: 0.7 + hash2D(i, 6, 91) * 0.6,
        rotSpeed: 0.35 + hash2D(i, 7, 91) * 0.5,
        scale: 0.55 + hash2D(i, 8, 91) * 0.75,
        phase: hash2D(i, 9, 91) * Math.PI * 2,
      });
    }
    islandGroup.add(floatingRocksMesh);

    // Contenedor de obstáculos
    const obstaclesGroup = new THREE.Group();
    obstaclesGroup.name = `Obstacles_${id}`;
    islandGroup.add(obstaclesGroup);

    // Overlay interactivo de grilla
    const overlay = createGridOverlay(islandDef);
    islandGroup.add(overlay.gridGroup);

    _rootGroup.add(islandGroup);

    const entry = {
      id,
      def: islandDef,
      gridW,
      gridH,
      tileSize,
      worldOffset: {
        x: worldOffset.x || 0,
        y: worldOffset.y || 0,
        z: worldOffset.z || 0,
      },
      group: islandGroup,
      obstaclesGroup,
      obstacles: new Map(),
      floatingRocksMesh,
      floatingRocks,
      overlay,
    };

    _islands.set(id, entry);
    return entry;
  },

  /**
   * Muestra/oculta la grilla interactiva y rectángulo de vista previa (verde válido / rojo bloqueado).
   * @param {string} islandId
   * @param {boolean} visible
   * @param {{ gx: number, gz: number, w?: number, h?: number, valid?: boolean } | null} previewRect
   */
  setGridOverlay(islandId, visible, previewRect = null) {
    const entry = _islands.get(islandId);
    if (!entry) return;

    const { gridGroup, previewGroup, previewFillMat, previewLineMat } = entry.overlay;
    gridGroup.visible = Boolean(visible);

    if (!visible || !previewRect) {
      previewGroup.visible = false;
      return;
    }

    const w = previewRect.w || 1;
    const h = previewRect.h || 1;
    const isValid = previewRect.valid !== false;

    this.gridToWorld(islandId, previewRect.gx, previewRect.gz, w, h, _tmpPos);
    previewGroup.position.set(
      _tmpPos.x - entry.worldOffset.x,
      0.055,
      _tmpPos.z - entry.worldOffset.z
    );
    previewGroup.scale.set(
      w * entry.tileSize - 0.14,
      1,
      h * entry.tileSize - 0.14
    );

    previewFillMat.color.setHex(isValid ? 0x22c55e : 0xef4444);
    previewLineMat.color.setHex(isValid ? 0x4ade80 : 0xf87171);
    previewGroup.visible = true;
  },

  /**
   * Convierte coordenadas de grilla (esquina gx, gz y tamaño w×h) al centro mundial en XZ y superficie y.
   */
  gridToWorld(islandId, gx, gz, w = 1, h = 1, outVec = null) {
    const entry = _islands.get(islandId);
    const def = entry ? entry.def : (getIslandDef(islandId) || ISLAND_DEFS?.[islandId]);

    const gridW = def ? def.gridW : 12;
    const gridH = def ? def.gridH : 12;
    const tileSize = def ? def.tileSize : 2.0;
    const ox = def?.worldOffset?.x ?? 0;
    const oy = def?.worldOffset?.y ?? 0;
    const oz = def?.worldOffset?.z ?? 0;

    const wx = ox + (gx + w * 0.5 - gridW * 0.5) * tileSize;
    const wz = oz + (gz + h * 0.5 - gridH * 0.5) * tileSize;

    const target = outVec || new THREE.Vector3();
    target.set(wx, oy, wz);
    return target;
  },

  /**
   * Convierte coordenadas mundiales (wx, wz) a celda entera { gx, gz, inBounds }.
   */
  worldToGrid(islandId, wx, wz) {
    const entry = _islands.get(islandId);
    const def = entry ? entry.def : (getIslandDef(islandId) || ISLAND_DEFS?.[islandId]);
    if (!def) {
      return { islandId, gx: 0, gz: 0, inBounds: false };
    }

    const ox = def.worldOffset?.x ?? 0;
    const oz = def.worldOffset?.z ?? 0;
    const gx = Math.floor((wx - ox) / def.tileSize + def.gridW * 0.5);
    const gz = Math.floor((wz - oz) / def.tileSize + def.gridH * 0.5);
    const inBounds = gx >= 0 && gx < def.gridW && gz >= 0 && gz < def.gridH;

    return { islandId, gx, gz, inBounds };
  },

  /**
   * Raycast NDC contra el plano de grilla de las islas activas.
   * @returns {{ islandId: string, gx: number, gz: number } | null}
   */
  pickGridCell(ndcX, ndcY, camera) {
    if (!camera || _islands.size === 0) return null;
    _ndc.set(ndcX, ndcY);
    _raycaster.setFromCamera(_ndc, camera);

    let bestHit = null;
    let bestDistSq = Infinity;

    for (const entry of _islands.values()) {
      _groundPlane.set(_upVec, -entry.worldOffset.y);
      if (_raycaster.ray.intersectPlane(_groundPlane, _tmpHit)) {
        const cell = this.worldToGrid(entry.id, _tmpHit.x, _tmpHit.z);
        if (cell.inBounds) {
          const distSq = _raycaster.ray.origin.distanceToSquared(_tmpHit);
          if (distSq < bestDistSq) {
            bestDistSq = distSq;
            bestHit = { islandId: entry.id, gx: cell.gx, gz: cell.gz };
          }
        }
      }
    }

    return bestHit;
  },

  /**
   * Raycast NDC contra los obstáculos 3D activos.
   * @returns {{ islandId: string, obstacleUid: string } | null}
   */
  pickObstacle(ndcX, ndcY, camera) {
    if (!camera || _obstaclePickList.length === 0) return null;
    _ndc.set(ndcX, ndcY);
    _raycaster.setFromCamera(_ndc, camera);

    const hits = _raycaster.intersectObjects(_obstaclePickList, false);
    if (hits.length === 0) return null;

    const ud = hits[0].object.userData;
    if (!ud || !ud.obstacleUid) return null;

    return {
      islandId: ud.islandId,
      obstacleUid: ud.obstacleUid,
    };
  },

  /**
   * Obtiene el centro mundial de una isla (cero asignaciones si se pasa outVec).
   */
  getIslandWorldOffset(islandId, outVec = null) {
    const entry = _islands.get(islandId);
    const def = entry ? entry.def : (getIslandDef(islandId) || ISLAND_DEFS?.[islandId]);
    const ox = def?.worldOffset?.x ?? 0;
    const oy = def?.worldOffset?.y ?? 0;
    const oz = def?.worldOffset?.z ?? 0;

    const target = outVec || new THREE.Vector3();
    target.set(ox, oy, oz);
    return target;
  },

  /**
   * Llena outVec con la posición 3D sobre un obstáculo para proyectar indicadores 2D.
   * @param {string} obstacleUid
   * @param {THREE.Vector3} [outVec]
   * @returns {THREE.Vector3 | null}
   */
  getObstacleAnchorWorldPos(obstacleUid, outVec = null) {
    for (const entry of _islands.values()) {
      const mesh = entry.obstacles.get(obstacleUid);
      if (mesh) {
        const target = outVec || new THREE.Vector3();
        target.set(
          entry.worldOffset.x + mesh.position.x,
          entry.worldOffset.y + 2.35,
          entry.worldOffset.z + mesh.position.z
        );
        return target;
      }
    }
    return null;
  },

  /**
   * Anima rocas flotantes, nubes a la deriva y obstáculos en despeje sin alocar memoria.
   * @param {number} dt
   */
  update(dt) {
    _elapsedSec += dt;

    // 1. Nubes bajas instanciadas derivando lentamente
    if (_cloudsMesh) {
      for (let i = 0; i < _cloudInstances.length; i++) {
        const c = _cloudInstances[i];
        c.x += c.speed * dt;
        if (c.x > 95) {
          c.x = -95;
        }
      }
      updateCloudsMatrices(_elapsedSec);
    }

    // 2. Mini rocas flotantes orbitando y obstáculos en proceso de despeje
    for (const entry of _islands.values()) {
      const rocks = entry.floatingRocks;
      const mesh = entry.floatingRocksMesh;
      for (let i = 0; i < rocks.length; i++) {
        const r = rocks[i];
        r.angle += r.orbitSpeed * dt;
        const x = Math.cos(r.angle) * r.radius;
        const z = Math.sin(r.angle) * r.radius;
        const y = r.baseY + Math.sin(_elapsedSec * r.bobFreq + r.phase) * r.bobAmp;

        _tmpPos.set(x, y, z);
        _tmpEuler.set(_elapsedSec * r.rotSpeed * 0.5, _elapsedSec * r.rotSpeed, 0);
        _tmpQuat.setFromEuler(_tmpEuler);
        _tmpScale.set(r.scale, r.scale, r.scale);
        _tmpMat4.compose(_tmpPos, _tmpQuat, _tmpScale);
        mesh.setMatrixAt(i, _tmpMat4);
      }
      mesh.instanceMatrix.needsUpdate = true;

      for (const obsMesh of entry.obstacles.values()) {
        if (obsMesh.userData.clearing) {
          const pulse = 0.94 + Math.sin(_elapsedSec * 7.5) * 0.06;
          obsMesh.scale.set(pulse, 1.04 - (pulse - 0.94), pulse);
        }
      }
    }
  },
};
