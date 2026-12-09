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

function seedFromId(id) {
  let h = 2166136261;
  const s = String(id || 'isla');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 997 + 17;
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
      colors[dst] = Math.max(0, Math.min(1, col.r * shade));
      colors[dst + 1] = Math.max(0, Math.min(1, col.g * shade));
      colors[dst + 2] = Math.max(0, Math.min(1, col.b * shade));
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
 * Une dos BufferGeometries no indexadas (position, normal, color) en una sola.
 */
function concatBufferGeometries(geomA, geomB) {
  const p1 = geomA.attributes.position.array;
  const n1 = geomA.attributes.normal.array;
  const c1 = geomA.attributes.color.array;
  const p2 = geomB.attributes.position.array;
  const n2 = geomB.attributes.normal.array;
  const c2 = geomB.attributes.color.array;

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

  const finalGeom = new THREE.BufferGeometry();
  finalGeom.setAttribute('position', new THREE.BufferAttribute(outP, 3));
  finalGeom.setAttribute('normal', new THREE.BufferAttribute(outN, 3));
  finalGeom.setAttribute('color', new THREE.BufferAttribute(outC, 3));
  finalGeom.computeBoundingSphere();
  finalGeom.computeBoundingBox();
  return finalGeom;
}

/**
 * Calcula un perfil perimetral orgánico de 24 segmentos (6 por lado, CCW visto desde +Y)
 * completamente fuera de la grilla rectangular [-halfW..+halfW] x [-halfH..+halfH].
 */
function computeIslandRimProfile(islandDef) {
  const { id, gridW, gridH, tileSize } = islandDef;
  const halfW = (gridW * tileSize) * 0.5;
  const halfH = (gridH * tileSize) * 0.5;
  const seed = seedFromId(id);
  const segs = 24; // 6 segmentos por lado exactos (esquinas en 0, 6, 12, 18)
  const phaseA = (seed % 31) * 0.21;
  const phaseB = (seed % 17) * 0.37;

  const points = [];
  for (let i = 0; i < segs; i++) {
    const side = Math.floor(i / 6);
    const t = (i % 6) / 6;
    let sqX = 0;
    let sqZ = 0;

    if (side === 0) {
      // Este (+X): SE -> NE
      sqX = halfW;
      sqZ = halfH * (1 - 2 * t);
    } else if (side === 1) {
      // Norte (-Z): NE -> NW
      sqX = halfW * (1 - 2 * t);
      sqZ = -halfH;
    } else if (side === 2) {
      // Oeste (-X): NW -> SW
      sqX = -halfW;
      sqZ = -halfH * (1 - 2 * t);
    } else {
      // Sur (+Z): SW -> SE
      sqX = -halfW * (1 - 2 * t);
      sqZ = halfH;
    }

    const len = Math.hypot(sqX, sqZ) || 1;
    const ux = sqX / len;
    const uz = sqZ / len;
    const ang = Math.atan2(sqZ, sqX);

    // Suavizado orgánico: más ancho en los bordes rectos, más ceñido en las esquinas
    const cornerRatio = Math.min(Math.abs(sqX) / halfW, Math.abs(sqZ) / halfH);
    const baseOut = 2.15 - cornerRatio * 1.12;
    const lobe =
      Math.sin(ang * 3 + phaseA) * 0.44 +
      Math.cos(ang * 5 + phaseB) * 0.28 +
      (hash2D(i, 7, seed) - 0.5) * 0.42;
    const outDist = Math.max(0.74, baseOut + lobe);

    const skirtX = sqX + ux * outDist;
    const skirtZ = sqZ + uz * outDist;
    const skirtY = -0.03 - hash2D(i, 13, seed) * 0.06;

    // Voladizo biselado de césped con cornisas irregulares
    const lipOut = outDist + 0.28 + hash2D(i, 17, seed) * 0.34;
    const lipX = sqX + ux * lipOut;
    const lipZ = sqZ + uz * lipOut;
    const corniceDip = (i % 3 === 1 ? 0.24 : 0) + (i % 4 === 2 ? 0.14 : 0);
    const lipY = -0.28 - hash2D(i, 23, seed) * 0.24 - corniceDip * hash2D(i, 29, seed);

    // Remete inferior bajo el voladizo de césped
    const tuckOut = Math.max(0.32, outDist - 0.42);
    const tuckX = sqX + ux * tuckOut;
    const tuckZ = sqZ + uz * tuckOut;
    const tuckY = lipY - 0.18;

    points.push({
      i,
      ang,
      ux,
      uz,
      sqX,
      sqZ,
      outDist,
      skirtX,
      skirtZ,
      skirtY,
      lipX,
      lipZ,
      lipY,
      tuckX,
      tuckZ,
      tuckY,
    });
  }

  return { halfW, halfH, segs, seed, phaseA, phaseB, points };
}

/**
 * Construye plataforma superior orgánica de 24 segmentos con superficie jugable plana en y = 0,
 * voladizo biselado de césped facetado y cornisas verdes irregulares.
 */
function buildIslandTopGeometry(islandDef) {
  const { id, gridW, gridH, tileSize, biome } = islandDef;
  const key = `island:${id}:top_${gridW}x${gridH}_v2`;

  return assetPool.getGeometry(key, () => {
    const profile = computeIslandRimProfile(islandDef);
    const { halfW, halfH, segs, seed, points } = profile;

    const verts = [];
    const cols = [];

    _baseColor.setHex(biome?.topHex ?? 0x4caf50);
    _altColor.setHex(biome?.accentHex ?? 0x81c784);

    function pushTri(x1, y1, z1, x2, y2, z2, x3, y3, z3, c) {
      verts.push(x1, y1, z1, x2, y2, z2, x3, y3, z3);
      cols.push(c.r, c.g, c.b, c.r, c.g, c.b, c.r, c.g, c.b);
    }

    // 1. Grilla jugable superior exacta en y = 0.0
    for (let gx = 0; gx < gridW; gx++) {
      for (let gz = 0; gz < gridH; gz++) {
        const x0 = -halfW + gx * tileSize;
        const x1 = x0 + tileSize;
        const z0 = -halfH + gz * tileSize;
        const z1 = z0 + tileSize;

        const checker = (gx + gz) % 2 === 0 ? 0.08 : 0.22;
        const noise = hash2D(gx, gz, 41) * 0.14;
        _mixColor.copy(_baseColor).lerp(_altColor, checker + noise);

        pushTri(x0, 0, z0, x0, 0, z1, x1, 0, z1, _mixColor);
        _mixColor.multiplyScalar(0.975);
        pushTri(x0, 0, z0, x1, 0, z1, x1, 0, z0, _mixColor);
      }
    }

    // 2. Borde perimetral orgánico de 24 segmentos + voladizo biselado + cornisa irregular
    for (let i = 0; i < segs; i++) {
      const next = (i + 1) % segs;
      const p0 = points[i];
      const p1 = points[next];
      const shade = 0.94 + hash2D(i, 5, seed) * 0.12;

      // Faldón de césped orgánico (y = 0 -> skirtY)
      _mixColor.copy(_baseColor).lerp(_altColor, 0.16 + hash2D(i, 9, seed) * 0.16);
      _mixColor.multiplyScalar(shade);
      pushTri(p0.sqX, 0, p0.sqZ, p0.skirtX, p0.skirtY, p0.skirtZ, p1.skirtX, p1.skirtY, p1.skirtZ, _mixColor);
      pushTri(p0.sqX, 0, p0.sqZ, p1.skirtX, p1.skirtY, p1.skirtZ, p1.sqX, 0, p1.sqZ, _mixColor);

      // Voladizo biselado facetado exterior (skirt -> lip)
      _mixColor.copy(_baseColor).lerp(_altColor, 0.08).multiplyScalar(0.92 * shade);
      pushTri(p0.skirtX, p0.skirtY, p0.skirtZ, p0.lipX, p0.lipY, p0.lipZ, p1.lipX, p1.lipY, p1.lipZ, _mixColor);
      _mixColor.multiplyScalar(0.95);
      pushTri(p0.skirtX, p0.skirtY, p0.skirtZ, p1.lipX, p1.lipY, p1.lipZ, p1.skirtX, p1.skirtY, p1.skirtZ, _mixColor);

      // Remete inferior sombreado del voladizo (lip -> tuck)
      _mixColor.copy(_baseColor).multiplyScalar(0.62 * shade);
      pushTri(p0.lipX, p0.lipY, p0.lipZ, p0.tuckX, p0.tuckY, p0.tuckZ, p1.tuckX, p1.tuckY, p1.tuckZ, _mixColor);
      pushTri(p0.lipX, p0.lipY, p0.lipZ, p1.tuckX, p1.tuckY, p1.tuckZ, p1.lipX, p1.lipY, p1.lipZ, _mixColor);
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    geom.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    geom.computeVertexNormals();
    geom.computeBoundingSphere();
    geom.computeBoundingBox();
    return geom;
  });
}

/**
 * Construye la subestructura geológica esculpida en múltiples capas combinada en 1 sola BufferGeometry (1 draw call):
 * - Cornisa de piedra caliza con estrías
 * - Franja rocosa media facetada con salientes asimétricas
 * - Aguja cónica principal + 4 estalactitas/raíces colgantes alrededor de la base
 * - Núcleo de cristal etéreo facetado en la punta inferior
 */
function buildIslandBaseGeometry(islandDef) {
  const { id, gridW, gridH, biome } = islandDef;
  const key = `island:${id}:base_${gridW}x${gridH}_v2`;

  return assetPool.getGeometry(key, () => {
    const profile = computeIslandRimProfile(islandDef);
    const { halfW, halfH, segs, seed, phaseA, phaseB, points } = profile;

    const rimHex = biome?.rimHex ?? 0xc8b48a;
    const rockHex = biome?.rockHex ?? 0x6d5c4d;
    const accentHex = biome?.accentHex ?? 0x81c784;

    const colRimTop = new THREE.Color(rimHex).lerp(new THREE.Color(0xf5eedc), 0.14);
    const colRimWall = new THREE.Color(rimHex).multiplyScalar(0.88);
    const colRock = new THREE.Color(rockHex);
    const colRockMid = new THREE.Color(rockHex).multiplyScalar(0.84);
    const colDarkRock = new THREE.Color(rockHex).multiplyScalar(0.65);

    const verts = [];
    const cols = [];

    function addTri(a, b, c, colorObj, shade = 1) {
      verts.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
      const r = Math.max(0, Math.min(1, colorObj.r * shade));
      const g = Math.max(0, Math.min(1, colorObj.g * shade));
      const bl = Math.max(0, Math.min(1, colorObj.b * shade));
      cols.push(r, g, bl, r, g, bl, r, g, bl);
    }

    // Precalcular anillos de estratos geológicos para los 24 segmentos
    const ringCliffTop = [];
    const ringLedgeFlare = [];
    const ringRimBot = [];
    const ringMidOutcrop = [];
    const ringMidLower = [];
    const ringSpireNeck = [];

    for (let i = 0; i < segs; i++) {
      const p = points[i];
      // Estrías alternadas en la cornisa caliza
      const flute = (i % 2 === 0 ? 0.24 : -0.14) + (hash2D(i, 31, seed) - 0.5) * 0.14;

      // Anillo 0: inicio oculto bajo el voladizo de césped (sin huecos)
      ringCliffTop.push([
        p.tuckX + p.ux * 0.12,
        p.lipY + 0.04,
        p.tuckZ + p.uz * 0.12,
      ]);

      // Anillo 1: cornisa superior estriada de piedra caliza
      const flareOut = Math.max(0.28, p.outDist - 0.16 + flute);
      ringLedgeFlare.push([
        p.sqX + p.ux * flareOut,
        -0.96 - hash2D(i, 33, seed) * 0.26,
        p.sqZ + p.uz * flareOut,
      ]);

      // Anillo 2: base de pared caliza estriada
      const rimBotScale = 0.87 + flute * 0.04;
      ringRimBot.push([
        (p.sqX + p.ux * Math.max(0.25, p.outDist - 0.35)) * rimBotScale,
        -2.45 - hash2D(i, 37, seed) * 0.42,
        (p.sqZ + p.uz * Math.max(0.25, p.outDist - 0.35)) * rimBotScale,
      ]);

      // Anillo 3: franja rocosa media facetada con salientes asimétricas
      const asym =
        Math.sin(p.ang * 2 + phaseA) * 0.15 +
        Math.cos(p.ang * 3 - phaseB) * 0.13 +
        (hash2D(i, 41, seed) - 0.42) * 0.16;
      const midScale = Math.max(0.56, 0.74 + asym);
      const midDrop = Math.max(0, asym * 2.1) + hash2D(i, 43, seed) * 0.85;
      ringMidOutcrop.push([
        p.skirtX * midScale,
        -4.3 - midDrop,
        p.skirtZ * midScale,
      ]);

      // Anillo 4: contrafuerte rocoso inferior
      const lowScale = 0.40 + hash2D(i, 47, seed) * 0.11;
      ringMidLower.push([
        p.skirtX * lowScale,
        -7.85 - hash2D(i, 53, seed) * 1.15,
        p.skirtZ * lowScale,
      ]);

      // Anillo 5: cuello de aguja cónica principal
      const neckScale = 0.17 + hash2D(i, 59, seed) * 0.05;
      ringSpireNeck.push([
        p.skirtX * neckScale,
        -11.35 - hash2D(i, 61, seed) * 0.65,
        p.skirtZ * neckScale,
      ]);
    }

    const spireTip = [0, -14.1, 0];

    for (let i = 0; i < segs; i++) {
      const next = (i + 1) % segs;
      const shadeA = 0.91 + hash2D(i, 11, seed) * 0.16;
      const shadeB = 0.92 + hash2D(i, 19, seed) * 0.14;
      // Contraste vertical sutil entre estrías pares/impares
      const fluteShade = i % 2 === 0 ? 1.04 : 0.91;

      // Estrato 1a: bisel superior de caliza
      addTri(ringCliffTop[i], ringLedgeFlare[i], ringLedgeFlare[next], colRimTop, shadeA * fluteShade);
      addTri(ringCliffTop[i], ringLedgeFlare[next], ringCliffTop[next], colRimTop, shadeA * 0.96 * fluteShade);

      // Estrato 1b: pared caliza con estrías verticales
      addTri(ringLedgeFlare[i], ringRimBot[i], ringRimBot[next], colRimWall, shadeB * fluteShade);
      addTri(ringLedgeFlare[i], ringRimBot[next], ringLedgeFlare[next], colRimWall, shadeB * 0.94 * fluteShade);

      // Estrato 2a: transición a franja rocosa media con salientes asimétricas
      addTri(ringRimBot[i], ringMidOutcrop[i], ringMidOutcrop[next], colRock, shadeA);
      addTri(ringRimBot[i], ringMidOutcrop[next], ringRimBot[next], colRock, shadeA * 0.92);

      // Estrato 2b: pared rocosa media facetada
      addTri(ringMidOutcrop[i], ringMidLower[i], ringMidLower[next], colRockMid, shadeB);
      addTri(ringMidOutcrop[i], ringMidLower[next], ringMidOutcrop[next], colRockMid, shadeB * 0.93);

      // Estrato 3a: cuerpo de la aguja cónica principal
      addTri(ringMidLower[i], ringSpireNeck[i], ringSpireNeck[next], colDarkRock, shadeA * 1.04);
      addTri(ringMidLower[i], ringSpireNeck[next], ringMidLower[next], colDarkRock, shadeA * 0.95);

      // Estrato 3b: convergencia hacia punta de la aguja
      addTri(ringSpireNeck[i], spireTip, ringSpireNeck[next], colDarkRock, shadeB * 0.84);
    }

    const strataGeom = new THREE.BufferGeometry();
    strataGeom.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    strataGeom.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    strataGeom.computeVertexNormals();

    // Estalactitas / raíces de roca colgantes (4 alrededor de la base) + núcleo cristalino inferior
    const parts = [];
    const stalUpperGeom = new THREE.CylinderGeometry(0.95, 0.58, 2.2, 5);
    const stalTipGeom = new THREE.ConeGeometry(0.58, 3.6, 5);
    const crystalCoreGeom = new THREE.OctahedronGeometry(0.98, 0);
    const crystalShardGeom = new THREE.OctahedronGeometry(0.52, 0);

    const avgRadius = (halfW + halfH) * 0.5;
    const stalCount = 4;
    for (let s = 0; s < stalCount; s++) {
      const ang = (s / stalCount) * Math.PI * 2 + phaseA * 0.7 + (hash2D(s, 3, seed) - 0.5) * 0.45;
      const dist = avgRadius * (0.52 + hash2D(s, 5, seed) * 0.16);
      const sx = Math.cos(ang) * dist;
      const sz = Math.sin(ang) * dist;
      const scaleW = 0.85 + hash2D(s, 7, seed) * 0.55;
      const scaleH = 0.85 + hash2D(s, 9, seed) * 0.65;
      const tiltX = Math.sin(ang) * 0.08;
      const tiltZ = -Math.cos(ang) * 0.08;

      // Raíz superior anclada a la franja rocosa media
      parts.push({
        geom: stalUpperGeom,
        color: rockHex,
        x: sx,
        y: -4.2,
        z: sz,
        rx: tiltX,
        ry: ang,
        rz: tiltZ,
        sx: scaleW,
        sy: scaleH,
        sz: scaleW,
        jitter: 0.1,
      });

      // Punta colgante invertida (ConeGeometry invertida en X por Math.PI)
      parts.push({
        geom: stalTipGeom,
        color: colDarkRock.getHex(),
        x: sx * 0.94,
        y: -4.2 - 2.65 * scaleH,
        z: sz * 0.94,
        rx: Math.PI + tiltX,
        ry: ang,
        rz: tiltZ,
        sx: scaleW,
        sy: scaleH,
        sz: scaleW,
        jitter: 0.12,
      });
    }

    // Núcleo de cristal etéreo facetado en la punta inferior (espiga central + 3 fragmentos angulados)
    const brightCrystalColor = new THREE.Color(accentHex).lerp(new THREE.Color(0xffffff), 0.28).getHex();
    parts.push({
      geom: crystalCoreGeom,
      color: accentHex,
      x: 0,
      y: -14.25,
      z: 0,
      sx: 0.92,
      sy: 1.85,
      sz: 0.92,
      ry: 0.35,
      jitter: 0.08,
    });

    for (let c = 0; c < 3; c++) {
      const cAng = (c / 3) * Math.PI * 2 + phaseB;
      parts.push({
        geom: crystalShardGeom,
        color: c === 0 ? brightCrystalColor : accentHex,
        x: Math.cos(cAng) * 0.62,
        y: -13.65 - (c % 2) * 0.2,
        z: Math.sin(cAng) * 0.62,
        rx: Math.sin(cAng) * 0.42,
        ry: cAng,
        rz: -Math.cos(cAng) * 0.42,
        sx: 0.72,
        sy: 1.48,
        sz: 0.72,
        jitter: 0.1,
      });
    }

    const extrasGeom = mergeColoredParts(parts);
    stalUpperGeom.dispose();
    stalTipGeom.dispose();
    crystalCoreGeom.dispose();
    crystalShardGeom.dispose();

    const finalGeom = concatBufferGeometries(strataGeom, extrasGeom);
    strataGeom.dispose();
    extrasGeom.dispose();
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

function getSatelliteIsletGeometry(islandDef) {
  const { id, biome } = islandDef;
  return assetPool.getGeometry(`island:${id}:mini_islet_geom`, () => {
    const cap = new THREE.CylinderGeometry(1.12, 0.98, 0.28, 6);
    const rim = new THREE.CylinderGeometry(0.95, 0.68, 0.34, 6);
    const spire = new THREE.ConeGeometry(0.68, 1.75, 6);
    const shrub = new THREE.ConeGeometry(0.28, 0.62, 5);
    const crystal = new THREE.OctahedronGeometry(0.22, 0);

    const topHex = biome?.topHex ?? 0x4caf50;
    const rimHex = biome?.rimHex ?? 0xc8b48a;
    const rockHex = biome?.rockHex ?? 0x6d5c4d;
    const accentHex = biome?.accentHex ?? 0x81c784;

    const merged = mergeColoredParts([
      { geom: cap, color: topHex, y: 0.0, jitter: 0.06 },
      { geom: rim, color: rimHex, y: -0.30, jitter: 0.06 },
      { geom: spire, color: rockHex, y: -1.32, rx: Math.PI, jitter: 0.1 },
      { geom: shrub, color: accentHex, x: 0.28, y: 0.42, z: -0.15, jitter: 0.08 },
      { geom: crystal, color: accentHex, x: 0, y: -2.28, sx: 0.85, sy: 1.4, sz: 0.85, jitter: 0.08 },
    ]);

    cap.dispose();
    rim.dispose();
    spire.dispose();
    shrub.dispose();
    crystal.dispose();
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

    // 1. Plataforma superior orgánica (grilla plana en y = 0 + voladizo biselado de 24 segmentos)
    const topGeom = buildIslandTopGeometry(islandDef);
    const topMesh = new THREE.Mesh(topGeom, terrainMat);
    topMesh.name = `IslandTop_${id}`;
    islandGroup.add(topMesh);

    // 2. Subestructura geológica esculpida en 1 sola BufferGeometry (1 draw call)
    const baseGeom = buildIslandBaseGeometry(islandDef);
    const baseMesh = new THREE.Mesh(baseGeom, terrainMat);
    baseMesh.name = `IslandBase_${id}`;
    islandGroup.add(baseMesh);

    // 3. Matas de césped perimetrales (InstancedMesh, estrictamente fuera de la grilla)
    const profile = computeIslandRimProfile(islandDef);
    const halfW = profile.halfW;
    const halfH = profile.halfH;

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
      const p = profile.points[i % profile.segs];
      const frac = 0.48 + hash2D(i, 19, profile.seed) * 0.28; // estrictamente en faldón exterior
      const tx = p.sqX + (p.skirtX - p.sqX) * frac;
      const tz = p.sqZ + (p.skirtZ - p.sqZ) * frac;
      const ty = p.skirtY * frac - 0.04;
      const sc = 0.72 + hash2D(i, 23, profile.seed) * 0.6;
      _tmpPos.set(tx, ty, tz);
      _tmpEuler.set(0, hash2D(i, 29, profile.seed) * Math.PI * 2, 0);
      _tmpQuat.setFromEuler(_tmpEuler);
      _tmpScale.set(sc, sc, sc);
      _tmpMat4.compose(_tmpPos, _tmpQuat, _tmpScale);
      tuftsMesh.setMatrixAt(i, _tmpMat4);
    }
    tuftsMesh.instanceMatrix.needsUpdate = true;
    islandGroup.add(tuftsMesh);

    // 4. Fragmentos de roca flotantes orbitando (InstancedMesh, 1 draw call)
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
        radius: Math.max(halfW, halfH) + 3.4 + hash2D(i, 2, 91) * 4.5,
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

    // 5. Mini-islotes satélite orbitando en InstancedMesh (1 draw call)
    const satGeom = getSatelliteIsletGeometry(islandDef);
    const satCount = 4;
    const satelliteIsletsMesh = new THREE.InstancedMesh(satGeom, terrainMat, satCount);
    satelliteIsletsMesh.name = `SatelliteIslets_${id}`;
    satelliteIsletsMesh.frustumCulled = false;

    const satelliteIslets = [];
    for (let i = 0; i < satCount; i++) {
      satelliteIslets.push({
        angle: (i / satCount) * Math.PI * 2 + hash2D(i, 1, profile.seed) * 0.6,
        radius: Math.max(halfW, halfH) + 7.2 + hash2D(i, 2, profile.seed) * 4.8,
        baseY: -1.4 + hash2D(i, 3, profile.seed) * 3.6,
        orbitSpeed: (0.025 + hash2D(i, 4, profile.seed) * 0.025) * (i % 2 === 0 ? 1 : -1),
        bobAmp: 0.45 + hash2D(i, 5, profile.seed) * 0.3,
        bobFreq: 0.55 + hash2D(i, 6, profile.seed) * 0.4,
        rotSpeed: 0.14 + hash2D(i, 7, profile.seed) * 0.18,
        scale: 0.92 + hash2D(i, 8, profile.seed) * 0.45,
        phase: hash2D(i, 9, profile.seed) * Math.PI * 2,
      });
    }
    islandGroup.add(satelliteIsletsMesh);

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
      satelliteIsletsMesh,
      satelliteIslets,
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
   * Anima rocas flotantes, mini-islotes satélite, nubes a la deriva y obstáculos en despeje sin alocar memoria.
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

    // 2. Mini rocas flotantes, mini-islotes satélite y obstáculos en proceso de despeje
    for (const entry of _islands.values()) {
      const rocks = entry.floatingRocks;
      const rocksMesh = entry.floatingRocksMesh;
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
        rocksMesh.setMatrixAt(i, _tmpMat4);
      }
      rocksMesh.instanceMatrix.needsUpdate = true;

      const sats = entry.satelliteIslets;
      const satMesh = entry.satelliteIsletsMesh;
      if (sats && satMesh) {
        for (let i = 0; i < sats.length; i++) {
          const s = sats[i];
          s.angle += s.orbitSpeed * dt;
          const x = Math.cos(s.angle) * s.radius;
          const z = Math.sin(s.angle) * s.radius;
          const y = s.baseY + Math.sin(_elapsedSec * s.bobFreq + s.phase) * s.bobAmp;

          _tmpPos.set(x, y, z);
          _tmpEuler.set(0, _elapsedSec * s.rotSpeed + s.phase, 0);
          _tmpQuat.setFromEuler(_tmpEuler);
          _tmpScale.set(s.scale, s.scale, s.scale);
          _tmpMat4.compose(_tmpPos, _tmpQuat, _tmpScale);
          satMesh.setMatrixAt(i, _tmpMat4);
        }
        satMesh.instanceMatrix.needsUpdate = true;
      }

      for (const obsMesh of entry.obstacles.values()) {
        if (obsMesh.userData.clearing) {
          const pulse = 0.94 + Math.sin(_elapsedSec * 7.5) * 0.06;
          obsMesh.scale.set(pulse, 1.04 - (pulse - 0.94), pulse);
        }
      }
    }
  },
};
