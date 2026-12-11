import * as THREE from 'three';
import type { BuildingKind, MapThemeId } from '../shared/gameTypes.ts';

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.CanvasTexture;
  dispose: () => void;
}

// Deterministic fast hash PRNG so textures look rich & consistent
function hash2D(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function tileableValueNoise(x: number, y: number, period: number, seed: number): number {
  const gx = x * period;
  const gy = y * period;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const fx = gx - x0;
  const fy = gy - y0;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const ix0 = ((x0 % period) + period) % period;
  const iy0 = ((y0 % period) + period) % period;
  const ix1 = (ix0 + 1) % period;
  const iy1 = (iy0 + 1) % period;

  const n00 = hash2D(ix0, iy0, seed);
  const n10 = hash2D(ix1, iy0, seed);
  const n01 = hash2D(ix0, iy1, seed);
  const n11 = hash2D(ix1, iy1, seed);

  const nx0 = n00 + (n10 - n00) * u;
  const nx1 = n01 + (n11 - n01) * u;
  return nx0 + (nx1 - nx0) * v;
}

function tileableFbm(x: number, y: number, basePeriod: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let period = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += tileableValueNoise(x, y, period, seed + o * 31) * amp;
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return sum / norm;
}

function makeSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function createCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

// Convert a grayscale height canvas (0..255) into a seamless Tangent-Space Normal Map DataTexture
function heightCanvasToNormalTexture(
  heightCanvas: HTMLCanvasElement,
  strength: number,
  repeatX: number,
  repeatY: number,
  maxAnisotropy: number
): THREE.DataTexture {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const ctx = heightCanvas.getContext('2d')!;
  const src = ctx.getImageData(0, 0, w, h).data;
  const out = new Uint8Array(w * h * 4);

  const sample = (x: number, y: number): number => {
    const wx = (x + w) % w;
    const wy = (y + h) % h;
    return src[(wy * w + wx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dX = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dY = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;

      let nx = -dX;
      let ny = -dY;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * w + x) * 4;
      out[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      out[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      out[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      out[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(out, w, h, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function finalizePbrSet(
  albedoCanvas: HTMLCanvasElement,
  heightCanvas: HTMLCanvasElement,
  roughCanvas: HTMLCanvasElement,
  normalStrength: number,
  repeatX: number,
  repeatY: number,
  maxAnisotropy: number
): PbrTextureSet {
  const map = new THREE.CanvasTexture(albedoCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatY);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = maxAnisotropy;

  const normalMap = heightCanvasToNormalTexture(
    heightCanvas,
    normalStrength,
    repeatX,
    repeatY,
    maxAnisotropy
  );

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(repeatX, repeatY);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.anisotropy = maxAnisotropy;

  return {
    map,
    normalMap,
    roughnessMap,
    dispose: () => {
      map.dispose();
      normalMap.dispose();
      roughnessMap.dispose();
    },
  };
}

export function createAsphaltPbr(maxAnisotropy: number): PbrTextureSet {
  const size = 768;
  const [albedo, actx] = createCanvas(size, size);
  const [height, hctx] = createCanvas(size, size);
  const [rough, rctx] = createCanvas(size, size);

  const aImg = actx.createImageData(size, size);
  const hImg = hctx.createImageData(size, size);
  const rImg = rctx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const ny = y / size;
    for (let x = 0; x < size; x++) {
      const nx = x / size;
      const coarse = tileableFbm(nx, ny, 8, 4, 17);
      const medium = tileableValueNoise(nx, ny, 48, 29);
      const grain = tileableValueNoise(nx, ny, 144, 43);
      const micro = hash2D(x, y, 101);
      const quartzChip = micro > 0.965 ? 24 : micro < 0.04 ? -12 : 0;

      // Dual tire wear tracks with subtle longitudinal oil polish
      const dTrack1 = Math.abs(nx - 0.24);
      const dTrack2 = Math.abs(nx - 0.76);
      const trackWear =
        Math.exp(-(dTrack1 * dTrack1) / 0.0042) + Math.exp(-(dTrack2 * dTrack2) / 0.0042);

      const base =
        21 +
        coarse * 17 +
        medium * 9 +
        grain * 13 +
        (micro - 0.5) * 16 +
        quartzChip -
        trackWear * 7.5;
      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.max(9, Math.min(255, Math.round(base)));
      aImg.data[idx + 1] = Math.max(11, Math.min(255, Math.round(base + 3)));
      aImg.data[idx + 2] = Math.max(15, Math.min(255, Math.round(base + 8)));
      aImg.data[idx + 3] = 255;

      const hv = Math.max(
        0,
        Math.min(255, Math.round(78 + coarse * 64 + medium * 34 + grain * 48 + micro * 38 + quartzChip * 1.4))
      );
      hImg.data[idx] = hv;
      hImg.data[idx + 1] = hv;
      hImg.data[idx + 2] = hv;
      hImg.data[idx + 3] = 255;

      // Worn tire tracks + tiny damp patches are smoother (lower roughness) for realistic specular road glint
      const dampPatch = coarse > 0.68 ? (coarse - 0.68) * 140 : 0;
      const rv = Math.max(
        92,
        Math.min(248, Math.round(230 - trackWear * 64 - dampPatch - grain * 18 + (micro - 0.5) * 18))
      );
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;
    }
  }

  actx.putImageData(aImg, 0, 0);
  hctx.putImageData(hImg, 0, 0);
  rctx.putImageData(rImg, 0, 0);

  // Repaired rectangular asphalt utility patches with tarred edges
  const rng = makeSeededRng(409);
  for (let p = 0; p < 3; p++) {
    const px = 80 + rng() * (size - 240);
    const py = 80 + rng() * (size - 240);
    const pw = 85 + rng() * 95;
    const ph = 110 + rng() * 140;
    actx.fillStyle = 'rgba(15, 20, 30, 0.38)';
    actx.fillRect(px, py, pw, ph);
    actx.strokeStyle = 'rgba(7, 10, 15, 0.78)';
    actx.lineWidth = 3.5;
    actx.strokeRect(px, py, pw, ph);

    hctx.strokeStyle = 'rgb(34, 34, 34)';
    hctx.lineWidth = 4;
    hctx.strokeRect(px, py, pw, ph);
    rctx.fillStyle = 'rgba(165, 165, 165, 0.42)';
    rctx.fillRect(px, py, pw, ph);
    rctx.strokeStyle = 'rgb(96, 96, 96)';
    rctx.lineWidth = 4.5;
    rctx.strokeRect(px, py, pw, ph);
  }

  // Branching tar-sealed asphalt cracks (recessed normal + glossy black tar)
  for (let c = 0; c < 10; c++) {
    let cx = rng() * size;
    let cy = rng() * size;
    actx.strokeStyle = 'rgba(6, 9, 14, 0.78)';
    actx.lineWidth = 2.4;
    hctx.strokeStyle = 'rgb(20, 20, 20)';
    hctx.lineWidth = 3.2;
    rctx.strokeStyle = 'rgb(98, 98, 98)';
    rctx.lineWidth = 3.8;

    actx.beginPath();
    hctx.beginPath();
    rctx.beginPath();
    actx.moveTo(cx, cy);
    hctx.moveTo(cx, cy);
    rctx.moveTo(cx, cy);
    for (let s = 0; s < 16; s++) {
      cx += (rng() - 0.5) * 44;
      cy += 16 + rng() * 28;
      actx.lineTo(cx, cy);
      hctx.lineTo(cx, cy);
      rctx.lineTo(cx, cy);
    }
    actx.stroke();
    hctx.stroke();
    rctx.stroke();
  }

  return finalizePbrSet(albedo, height, rough, 2.8, 22, 22, maxAnisotropy);
}

export function createGroundSurfacePbr(
  theme: MapThemeId,
  maxAnisotropy: number,
  repeatX = 34,
  repeatY = 34
): PbrTextureSet {
  const size = 768;
  const [albedo, actx] = createCanvas(size, size);
  const [height, hctx] = createCanvas(size, size);
  const [rough, rctx] = createCanvas(size, size);
  const rng = makeSeededRng(
    theme === 'budapest' ? 77 : theme === 'coast' ? 191 : theme === 'harbor' ? 313 : 521
  );

  if (theme === 'budapest') {
    // Detailed Budapest basalt & granite macskakő (cobblestone) with deep mortar, chipped bevels & moss hints
    actx.fillStyle = '#22201D';
    actx.fillRect(0, 0, size, size);
    hctx.fillStyle = 'rgb(16, 16, 16)';
    hctx.fillRect(0, 0, size, size);
    rctx.fillStyle = 'rgb(246, 246, 246)';
    rctx.fillRect(0, 0, size, size);

    const rows = 20;
    const cols = 14;
    const cellH = size / rows;
    const cellW = size / cols;

    for (let r = 0; r < rows; r++) {
      const offset = (r % 2) * (cellW * 0.5);
      for (let c = -1; c <= cols; c++) {
        const px = c * cellW + offset + 3;
        const py = r * cellH + 3;
        const pw = cellW - 6;
        const ph = cellH - 6;

        const base = 74 + Math.floor(rng() * 38);
        const warmShift = Math.floor((rng() - 0.35) * 18);
        const stoneGrad = actx.createLinearGradient(px, py, px + pw, py + ph);
        stoneGrad.addColorStop(0, `rgb(${base + 18 + warmShift}, ${base + 13}, ${base + 4})`);
        stoneGrad.addColorStop(0.55, `rgb(${base + warmShift}, ${base - 2}, ${base - 7})`);
        stoneGrad.addColorStop(1, `rgb(${base - 15 + warmShift}, ${base - 17}, ${base - 21})`);
        actx.fillStyle = stoneGrad;
        actx.beginPath();
        actx.roundRect(px, py, pw, ph, 7);
        actx.fill();

        // Crisp bevel highlight rim on upper-left edge + AO edge darkening
        actx.strokeStyle = 'rgba(255, 250, 238, 0.14)';
        actx.lineWidth = 1.4;
        actx.stroke();

        // Rich granite mineral grain & tiny chiseled pits
        for (let sp = 0; sp < 26; sp++) {
          const sx = px + 3 + rng() * (pw - 6);
          const sy = py + 3 + rng() * (ph - 6);
          actx.fillStyle = rng() > 0.48 ? 'rgba(255,250,240,0.16)' : 'rgba(14,12,10,0.22)';
          actx.fillRect(sx, sy, 2 + rng() * 1.5, 2);
        }

        // Occasional subtle green-gray lichen in mortar corners
        if (rng() > 0.84) {
          actx.fillStyle = 'rgba(63, 88, 54, 0.42)';
          actx.fillRect(px - 2, py - 2, 5, 5);
        }

        // Raised pillowed cobblestone heightfield with micro-dimples
        const hGrad = hctx.createRadialGradient(
          px + pw * 0.48,
          py + ph * 0.48,
          2,
          px + pw * 0.5,
          py + ph * 0.5,
          Math.max(pw, ph) * 0.64
        );
        const topH = 205 + Math.floor(rng() * 45);
        hGrad.addColorStop(0, `rgb(${topH}, ${topH}, ${topH})`);
        hGrad.addColorStop(0.72, `rgb(${topH - 42}, ${topH - 42}, ${topH - 42})`);
        hGrad.addColorStop(1, 'rgb(52, 52, 52)');
        hctx.fillStyle = hGrad;
        hctx.beginPath();
        hctx.roundRect(px, py, pw, ph, 7);
        hctx.fill();

        // Polished granite crown vs rough dusty mortar
        const rVal = 122 + Math.floor(rng() * 52);
        rctx.fillStyle = `rgb(${rVal}, ${rVal}, ${rVal})`;
        rctx.beginPath();
        rctx.roundRect(px + 2, py + 2, pw - 4, ph - 4, 6);
        rctx.fill();
      }
    }
  } else if (theme === 'coast') {
    // Honed sunlit travertine stone slabs with mineral strata veining, natural pores & chamfered seams
    actx.fillStyle = '#A68859';
    actx.fillRect(0, 0, size, size);
    hctx.fillStyle = 'rgb(32, 32, 32)';
    hctx.fillRect(0, 0, size, size);
    rctx.fillStyle = 'rgb(240, 240, 240)';
    rctx.fillRect(0, 0, size, size);

    const tile = size / 4;
    for (let ty = 0; ty < 4; ty++) {
      for (let tx = 0; tx < 4; tx++) {
        const px = tx * tile + 4;
        const py = ty * tile + 4;
        const pw = tile - 8;
        const ph = tile - 8;

        const rCol = 210 + Math.floor(rng() * 20);
        const gCol = 184 + Math.floor(rng() * 18);
        const bCol = 138 + Math.floor(rng() * 18);
        const grad = actx.createLinearGradient(px, py, px + pw, py + ph);
        grad.addColorStop(0, `rgb(${rCol + 8}, ${gCol + 6}, ${bCol + 5})`);
        grad.addColorStop(1, `rgb(${rCol - 10}, ${gCol - 10}, ${bCol - 8})`);
        actx.fillStyle = grad;
        actx.fillRect(px, py, pw, ph);

        // Travertine sedimentary veining
        for (let v = 0; v < 24; v++) {
          const vy = py + rng() * ph;
          actx.fillStyle = rng() > 0.5 ? 'rgba(255, 250, 232, 0.26)' : 'rgba(142, 108, 64, 0.2)';
          actx.fillRect(px, vy, pw, 1 + rng() * 3.5);
        }

        // Inner bevel border
        actx.strokeStyle = 'rgba(255, 252, 240, 0.25)';
        actx.lineWidth = 2;
        actx.strokeRect(px + 2, py + 2, pw - 4, ph - 4);

        const hv = 192 + Math.floor(rng() * 28);
        hctx.fillStyle = `rgb(${hv}, ${hv}, ${hv})`;
        hctx.fillRect(px + 2, py + 2, pw - 4, ph - 4);

        const rv = 154 + Math.floor(rng() * 40);
        rctx.fillStyle = `rgb(${rv}, ${rv}, ${rv})`;
        rctx.fillRect(px + 2, py + 2, pw - 4, ph - 4);
      }
    }

    for (let i = 0; i < 9500; i++) {
      const sx = rng() * size;
      const sy = rng() * size;
      actx.fillStyle = rng() > 0.5 ? 'rgba(255, 250, 235, 0.22)' : 'rgba(118, 86, 46, 0.2)';
      actx.fillRect(sx, sy, 2, 2);
      const hv = rng() > 0.5 ? 225 : 132;
      hctx.fillStyle = `rgba(${hv}, ${hv}, ${hv}, 0.28)`;
      hctx.fillRect(sx, sy, 2, 2);
    }
  } else if (theme === 'harbor') {
    // Heavy industrial concrete dock apron with formwork joints, steel tie-plates, cracks & oil puddles
    actx.fillStyle = '#28303D';
    actx.fillRect(0, 0, size, size);
    hctx.fillStyle = 'rgb(160, 160, 160)';
    hctx.fillRect(0, 0, size, size);
    rctx.fillStyle = 'rgb(218, 218, 218)';
    rctx.fillRect(0, 0, size, size);

    for (let i = 0; i < 12000; i++) {
      const sx = rng() * size;
      const sy = rng() * size;
      const s = 34 + Math.floor(rng() * 34);
      actx.fillStyle = `rgb(${s}, ${s + 6}, ${s + 14})`;
      actx.fillRect(sx, sy, 3, 2);
      const hv = 120 + Math.floor(rng() * 75);
      hctx.fillStyle = `rgb(${hv}, ${hv}, ${hv})`;
      hctx.fillRect(sx, sy, 2, 2);
    }

    const step = size / 4;
    actx.strokeStyle = 'rgba(8, 12, 22, 0.78)';
    actx.lineWidth = 5;
    hctx.strokeStyle = 'rgb(22, 22, 22)';
    hctx.lineWidth = 6;
    for (let i = 0; i <= size; i += step) {
      actx.beginPath();
      actx.moveTo(i, 0);
      actx.lineTo(i, size);
      actx.stroke();
      actx.beginPath();
      actx.moveTo(0, i);
      actx.lineTo(size, i);
      actx.stroke();

      hctx.beginPath();
      hctx.moveTo(i, 0);
      hctx.lineTo(i, size);
      hctx.stroke();
      hctx.beginPath();
      hctx.moveTo(0, i);
      hctx.lineTo(size, i);
      hctx.stroke();
    }

    // Rust stains & glossy oil puddles
    for (let p = 0; p < 8; p++) {
      const px = rng() * size;
      const py = rng() * size;
      const pr = 22 + rng() * 44;
      const isRust = p % 3 === 0;
      const grad = actx.createRadialGradient(px, py, 2, px, py, pr);
      grad.addColorStop(0, isRust ? 'rgba(124, 45, 18, 0.4)' : 'rgba(9, 14, 24, 0.58)');
      grad.addColorStop(1, 'rgba(12, 18, 28, 0)');
      actx.fillStyle = grad;
      actx.beginPath();
      actx.arc(px, py, pr, 0, Math.PI * 2);
      actx.fill();

      if (!isRust) {
        const rGrad = rctx.createRadialGradient(px, py, 2, px, py, pr);
        rGrad.addColorStop(0, 'rgba(48, 48, 48, 0.88)');
        rGrad.addColorStop(1, 'rgba(218, 218, 218, 0)');
        rctx.fillStyle = rGrad;
        rctx.beginPath();
        rctx.arc(px, py, pr, 0, Math.PI * 2);
        rctx.fill();
      }
    }
  } else {
    // Downtown architectural honed granite & slate pavers with chamfered micro-bevels
    actx.fillStyle = '#202939';
    actx.fillRect(0, 0, size, size);
    hctx.fillStyle = 'rgb(28, 28, 28)';
    hctx.fillRect(0, 0, size, size);
    rctx.fillStyle = 'rgb(232, 232, 232)';
    rctx.fillRect(0, 0, size, size);

    const step = size / 8;
    for (let ty = 0; ty < 8; ty++) {
      for (let tx = 0; tx < 8; tx++) {
        const px = tx * step + 3;
        const py = ty * step + 3;
        const pw = step - 6;
        const ph = step - 6;
        const checker = (tx + ty) % 2 === 0;
        const base = checker ? 62 + Math.floor(rng() * 12) : 50 + Math.floor(rng() * 11);
        const grad = actx.createLinearGradient(px, py, px + pw, py + ph);
        grad.addColorStop(0, `rgb(${base + 7}, ${base + 15}, ${base + 28})`);
        grad.addColorStop(1, `rgb(${base - 5}, ${base + 4}, ${base + 16})`);
        actx.fillStyle = grad;
        actx.fillRect(px, py, pw, ph);

        actx.strokeStyle = 'rgba(226, 232, 240, 0.14)';
        actx.lineWidth = 1.5;
        actx.strokeRect(px + 1, py + 1, pw - 2, ph - 2);

        for (let g = 0; g < 34; g++) {
          actx.fillStyle = rng() > 0.5 ? 'rgba(226, 232, 240, 0.11)' : 'rgba(10, 15, 28, 0.18)';
          actx.fillRect(px + rng() * pw, py + rng() * ph, 2, 2);
        }

        const hv = checker ? 212 : 186;
        hctx.fillStyle = `rgb(${hv}, ${hv}, ${hv})`;
        hctx.fillRect(px + 2, py + 2, pw - 4, ph - 4);

        const rv = checker ? 138 : 172;
        rctx.fillStyle = `rgb(${rv}, ${rv}, ${rv})`;
        rctx.fillRect(px + 2, py + 2, pw - 4, ph - 4);
      }
    }
  }

  return finalizePbrSet(albedo, height, rough, 3.2, repeatX, repeatY, maxAnisotropy);
}

export function createCurbStonePbr(maxAnisotropy: number, theme: MapThemeId = 'budapest'): PbrTextureSet {
  const w = 512;
  const h = 256;
  const [albedo, actx] = createCanvas(w, h);
  const [height, hctx] = createCanvas(w, h);
  const [rough, rctx] = createCanvas(w, h);
  const rng = makeSeededRng(theme === 'budapest' ? 307 : theme === 'coast' ? 401 : 503);

  const baseTone = theme === 'coast' ? [208, 194, 166] : theme === 'budapest' ? [154, 150, 142] : [142, 150, 162];

  // Recessed mortar background
  actx.fillStyle = `rgb(${Math.max(0, baseTone[0] - 85)}, ${Math.max(0, baseTone[1] - 85)}, ${Math.max(0, baseTone[2] - 82)})`;
  actx.fillRect(0, 0, w, h);
  hctx.fillStyle = 'rgb(20, 20, 20)';
  hctx.fillRect(0, 0, w, h);
  rctx.fillStyle = 'rgb(242, 242, 242)';
  rctx.fillRect(0, 0, w, h);

  // 4 carved granite kerb stone blocks per tile
  const blocks = 4;
  const bw = w / blocks;
  for (let i = 0; i < blocks; i++) {
    const px = i * bw + 4;
    const pw = bw - 8;
    const toneShift = Math.floor((rng() - 0.5) * 22);
    const r = Math.max(0, Math.min(255, baseTone[0] + toneShift));
    const g = Math.max(0, Math.min(255, baseTone[1] + toneShift));
    const b = Math.max(0, Math.min(255, baseTone[2] + toneShift));

    // Top worn bevel -> vertical face -> dark street-gutter weathering at base
    const grad = actx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, `rgb(${Math.min(255, r + 26)}, ${Math.min(255, g + 25)}, ${Math.min(255, b + 22)})`);
    grad.addColorStop(0.22, `rgb(${r + 8}, ${g + 8}, ${b + 7})`);
    grad.addColorStop(0.74, `rgb(${Math.max(0, r - 18)}, ${Math.max(0, g - 18)}, ${Math.max(0, b - 16)})`);
    grad.addColorStop(1, `rgb(${Math.max(0, r - 56)}, ${Math.max(0, g - 54)}, ${Math.max(0, b - 50)})`);
    actx.fillStyle = grad;
    actx.beginPath();
    actx.roundRect(px, 4, pw, h - 8, 5);
    actx.fill();

    // Granite crystal speckles & tire scuff streaks
    for (let s = 0; s < 160; s++) {
      const sx = px + 3 + rng() * (pw - 6);
      const sy = 6 + rng() * (h - 12);
      actx.fillStyle = rng() > 0.45 ? 'rgba(255, 252, 244, 0.16)' : 'rgba(18, 20, 24, 0.22)';
      actx.fillRect(sx, sy, 2 + rng() * 2, 2);
    }
    if (rng() > 0.55) {
      actx.fillStyle = 'rgba(15, 18, 22, 0.28)';
      actx.fillRect(px + rng() * (pw - 26), 28 + rng() * 90, 24, 7);
    }

    // Raised block height with chamfered bevel at top & sides
    const hGrad = hctx.createLinearGradient(0, 0, 0, h);
    hGrad.addColorStop(0, 'rgb(165, 165, 165)');
    hGrad.addColorStop(0.14, 'rgb(238, 238, 238)');
    hGrad.addColorStop(0.88, 'rgb(218, 218, 218)');
    hGrad.addColorStop(1, 'rgb(140, 140, 140)');
    hctx.fillStyle = hGrad;
    hctx.beginPath();
    hctx.roundRect(px + 2, 5, pw - 4, h - 10, 4);
    hctx.fill();

    // Slightly smoother worn top edge, rougher lower concrete
    const rGrad = rctx.createLinearGradient(0, 0, 0, h);
    rGrad.addColorStop(0, 'rgb(142, 142, 142)');
    rGrad.addColorStop(0.3, 'rgb(178, 178, 178)');
    rGrad.addColorStop(1, 'rgb(230, 230, 230)');
    rctx.fillStyle = rGrad;
    rctx.fillRect(px + 2, 5, pw - 4, h - 10);
  }

  return finalizePbrSet(albedo, height, rough, 3.0, 1, 1, maxAnisotropy);
}

export function createRampSurfacePbr(maxAnisotropy: number): PbrTextureSet {
  const size = 512;
  const [albedo, actx] = createCanvas(size, size);
  const [height, hctx] = createCanvas(size, size);
  const [rough, rctx] = createCanvas(size, size);
  const rng = makeSeededRng(733);

  actx.fillStyle = '#334155';
  actx.fillRect(0, 0, size, size);
  hctx.fillStyle = 'rgb(140, 140, 140)';
  hctx.fillRect(0, 0, size, size);
  rctx.fillStyle = 'rgb(190, 190, 190)';
  rctx.fillRect(0, 0, size, size);

  // Anti-slip steel diamond tread ribs
  for (let y = 0; y < size; y += 16) {
    actx.fillStyle = 'rgba(15, 23, 42, 0.32)';
    actx.fillRect(40, y, size - 80, 4);
    actx.fillStyle = 'rgba(226, 232, 240, 0.14)';
    actx.fillRect(40, y + 4, size - 80, 3);

    hctx.fillStyle = 'rgb(232, 232, 232)';
    hctx.fillRect(40, y + 3, size - 80, 4);
  }

  // Hazard yellow-black chevron stripes along both sides
  for (let y = -size; y < size * 2; y += 44) {
    actx.fillStyle = '#F59E0B';
    actx.fillRect(0, y, 36, 22);
    actx.fillRect(size - 36, y, 36, 22);
    actx.fillStyle = '#0F172A';
    actx.fillRect(0, y + 22, 36, 22);
    actx.fillRect(size - 36, y + 22, 36, 22);
  }

  // Center directional launch chevrons
  actx.strokeStyle = 'rgba(251, 191, 36, 0.65)';
  actx.lineWidth = 10;
  for (let y = 96; y < size; y += 128) {
    actx.beginPath();
    actx.moveTo(size * 0.32, y + 32);
    actx.lineTo(size * 0.5, y - 16);
    actx.lineTo(size * 0.68, y + 32);
    actx.stroke();
  }

  // Tire skid wear marks
  for (let i = 0; i < 650; i++) {
    const side = rng() > 0.5 ? size * 0.28 : size * 0.72;
    actx.fillStyle = 'rgba(8, 12, 20, 0.16)';
    actx.fillRect(side + (rng() - 0.5) * 34, rng() * size, 4, 18);
  }

  return finalizePbrSet(albedo, height, rough, 2.6, 1, 1, maxAnisotropy);
}

export function createWaterPbr(theme: MapThemeId, maxAnisotropy: number): PbrTextureSet {
  const size = 256;
  const [albedo, actx] = createCanvas(size, size);
  const [height, hctx] = createCanvas(size, size);
  const [rough, rctx] = createCanvas(size, size);

  const aImg = actx.createImageData(size, size);
  const hImg = hctx.createImageData(size, size);
  const rImg = rctx.createImageData(size, size);

  const baseCol =
    theme === 'coast'
      ? [11, 102, 140]
      : theme === 'budapest'
        ? [17, 62, 92]
        : [12, 38, 68];

  for (let y = 0; y < size; y++) {
    const ny = y / size;
    for (let x = 0; x < size; x++) {
      const nx = x / size;
      const w1 = tileableFbm(nx, ny, 6, 3, 91);
      const w2 = tileableFbm(nx + 0.37, ny + 0.19, 14, 2, 137);
      const ripple = w1 * 0.65 + w2 * 0.35;
      const caustic = Math.pow(Math.max(0, ripple - 0.48) * 2.0, 2.2);

      const idx = (y * size + x) * 4;
      aImg.data[idx] = Math.min(255, Math.round(baseCol[0] + caustic * 78));
      aImg.data[idx + 1] = Math.min(255, Math.round(baseCol[1] + caustic * 96));
      aImg.data[idx + 2] = Math.min(255, Math.round(baseCol[2] + caustic * 105));
      aImg.data[idx + 3] = 255;

      const hv = Math.max(0, Math.min(255, Math.round(ripple * 255)));
      hImg.data[idx] = hv;
      hImg.data[idx + 1] = hv;
      hImg.data[idx + 2] = hv;
      hImg.data[idx + 3] = 255;

      const rv = Math.max(18, Math.min(92, Math.round(32 + (1 - ripple) * 52)));
      rImg.data[idx] = rv;
      rImg.data[idx + 1] = rv;
      rImg.data[idx + 2] = rv;
      rImg.data[idx + 3] = 255;
    }
  }

  actx.putImageData(aImg, 0, 0);
  hctx.putImageData(hImg, 0, 0);
  rctx.putImageData(rImg, 0, 0);

  return finalizePbrSet(albedo, height, rough, 2.4, 16, 16, maxAnisotropy);
}

export function createStoneWallPbr(maxAnisotropy: number, baseHex = '#CBD5E1'): PbrTextureSet {
  const size = 512;
  const [albedo, actx] = createCanvas(size, size);
  const [height, hctx] = createCanvas(size, size);
  const [rough, rctx] = createCanvas(size, size);
  const rng = makeSeededRng(823);

  const c = new THREE.Color(baseHex);
  const br = Math.round(c.r * 255);
  const bg = Math.round(c.g * 255);
  const bb = Math.round(c.b * 255);

  actx.fillStyle = `rgb(${Math.max(0, br - 72)}, ${Math.max(0, bg - 72)}, ${Math.max(0, bb - 68)})`;
  actx.fillRect(0, 0, size, size);
  hctx.fillStyle = 'rgb(20, 20, 20)';
  hctx.fillRect(0, 0, size, size);
  rctx.fillStyle = 'rgb(242, 242, 242)';
  rctx.fillRect(0, 0, size, size);

  const rows = 10;
  const cols = 5;
  const bh = size / rows;
  const bw = size / cols;

  for (let r = 0; r < rows; r++) {
    const off = (r % 2) * (bw * 0.5);
    for (let col = -1; col <= cols; col++) {
      const px = col * bw + off + 3;
      const py = r * bh + 3;
      const pw = bw - 6;
      const ph = bh - 6;
      const delta = Math.floor((rng() - 0.5) * 32);
      const sr = Math.max(0, Math.min(255, br + delta));
      const sg = Math.max(0, Math.min(255, bg + delta));
      const sb = Math.max(0, Math.min(255, bb + delta - 4));

      const grad = actx.createLinearGradient(px, py, px, py + ph);
      grad.addColorStop(0, `rgb(${Math.min(255, sr + 14)}, ${Math.min(255, sg + 13)}, ${Math.min(255, sb + 10)})`);
      grad.addColorStop(1, `rgb(${Math.max(0, sr - 14)}, ${Math.max(0, sg - 14)}, ${Math.max(0, sb - 12)})`);
      actx.fillStyle = grad;
      actx.fillRect(px, py, pw, ph);

      for (let g = 0; g < 36; g++) {
        actx.fillStyle = rng() > 0.45 ? 'rgba(255,255,255,0.11)' : 'rgba(24,18,14,0.15)';
        actx.fillRect(px + rng() * pw, py + rng() * ph, 3 + rng() * 3, 2);
      }

      const hv = 190 + Math.floor(rng() * 44);
      hctx.fillStyle = `rgb(${hv}, ${hv}, ${hv})`;
      hctx.fillRect(px + 2, py + 2, pw - 4, ph - 4);

      const rv = 165 + Math.floor(rng() * 52);
      rctx.fillStyle = `rgb(${rv}, ${rv}, ${rv})`;
      rctx.fillRect(px + 2, py + 2, pw - 4, ph - 4);
    }
  }

  // Subtle vertical rain-grime weathering streaks
  for (let s = 0; s < 18; s++) {
    const sx = rng() * size;
    const len = 60 + rng() * 140;
    const g = actx.createLinearGradient(sx, 0, sx, len);
    g.addColorStop(0, 'rgba(20, 24, 28, 0.24)');
    g.addColorStop(1, 'rgba(20, 24, 28, 0)');
    actx.fillStyle = g;
    actx.fillRect(sx, 0, 5 + rng() * 10, len);
  }

  return finalizePbrSet(albedo, height, rough, 3.0, 4, 2, maxAnisotropy);
}

export function createBuildingFacadePbr(
  bodyColor: string,
  accentColor: string,
  maxAnisotropy: number,
  kind: BuildingKind = 'modern'
): PbrTextureSet {
  const size = 512;
  const [albedo, actx] = createCanvas(size, size);
  const [height, hctx] = createCanvas(size, size);
  const [rough, rctx] = createCanvas(size, size);
  const seed = bodyColor.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 19);
  const rng = makeSeededRng(seed);

  actx.fillStyle = bodyColor;
  actx.fillRect(0, 0, size, size);
  hctx.fillStyle = 'rgb(168, 168, 168)';
  hctx.fillRect(0, 0, size, size);
  rctx.fillStyle = kind === 'modern' ? 'rgb(140, 140, 140)' : 'rgb(212, 212, 212)';
  rctx.fillRect(0, 0, size, size);

  if (kind === 'historic' || kind === 'dome') {
    // Ashlar masonry stone blocks + plaster grain
    for (let i = 0; i < 3200; i++) {
      const sx = rng() * size;
      const sy = rng() * size;
      actx.fillStyle = rng() > 0.5 ? 'rgba(255, 250, 238, 0.08)' : 'rgba(28, 22, 16, 0.09)';
      actx.fillRect(sx, sy, 3, 2);
      const hv = 152 + Math.floor(rng() * 34);
      hctx.fillStyle = `rgba(${hv}, ${hv}, ${hv}, 0.35)`;
      hctx.fillRect(sx, sy, 3, 2);
    }

    // Horizontal ashlar courses & vertical block seams
    for (let y = 0; y < size; y += 16) {
      actx.fillStyle = 'rgba(25, 18, 12, 0.16)';
      actx.fillRect(0, y, size, 1.5);
      hctx.fillStyle = 'rgb(112, 112, 112)';
      hctx.fillRect(0, y, size, 2);
    }

    // Ornate carved stone string courses & cornice shadows per floor
    for (let y = 0; y < size; y += 64) {
      actx.fillStyle = 'rgba(255, 248, 232, 0.34)';
      actx.fillRect(0, y, size, 6);
      actx.fillStyle = 'rgba(24, 18, 14, 0.32)';
      actx.fillRect(0, y + 6, size, 4);

      hctx.fillStyle = 'rgb(245, 245, 245)';
      hctx.fillRect(0, y, size, 6);
      hctx.fillStyle = 'rgb(100, 100, 100)';
      hctx.fillRect(0, y + 6, size, 3);
    }

    const cols = 6;
    const rows = 8;
    const padX = 24;
    const colW = (size - padX * 2) / cols;

    // Subtle fluted pilasters between windows
    for (let c = 0; c <= cols; c++) {
      const px = padX + c * colW - 3;
      actx.fillStyle = 'rgba(255, 248, 236, 0.14)';
      actx.fillRect(px, 0, 6, size);
      hctx.fillStyle = 'rgb(206, 206, 206)';
      hctx.fillRect(px, 0, 6, size);
    }

    for (let r = 0; r < rows; r++) {
      const wy = 16 + r * 64;
      for (let c = 0; c < cols; c++) {
        const wx = padX + c * colW + 8;
        const ww = colW - 16;
        const wh = 38;

        // Carved stone arch surround + windowsill
        actx.fillStyle = 'rgba(255, 250, 240, 0.42)';
        actx.beginPath();
        actx.roundRect(wx - 4, wy - 4, ww + 8, wh + 8, [12, 12, 2, 2]);
        actx.fill();
        actx.fillStyle = 'rgba(255, 250, 240, 0.58)';
        actx.fillRect(wx - 6, wy + wh + 2, ww + 12, 4);

        hctx.fillStyle = 'rgb(232, 232, 232)';
        hctx.beginPath();
        hctx.roundRect(wx - 4, wy - 4, ww + 8, wh + 8, [12, 12, 2, 2]);
        hctx.fill();

        // Recessed glass pane with interior gradient & specular glint
        const litRoll = Math.sin(r * 13.7 + c * 9.3 + seed * 0.1);
        const wGrad = actx.createLinearGradient(wx, wy, wx, wy + wh);
        if (litRoll > 0.08) {
          wGrad.addColorStop(0, '#FDE68A');
          wGrad.addColorStop(0.55, '#F59E0B');
          wGrad.addColorStop(1, '#92400E');
        } else if (litRoll > -0.42) {
          wGrad.addColorStop(0, '#475569');
          wGrad.addColorStop(1, '#1E293B');
        } else {
          wGrad.addColorStop(0, '#1E293B');
          wGrad.addColorStop(1, '#0F172A');
        }
        actx.fillStyle = wGrad;
        actx.beginPath();
        actx.roundRect(wx, wy, ww, wh, [9, 9, 1, 1]);
        actx.fill();

        // Deep window recess in heightmap + glossy glass in roughness map
        hctx.fillStyle = 'rgb(34, 34, 34)';
        hctx.beginPath();
        hctx.roundRect(wx, wy, ww, wh, [9, 9, 1, 1]);
        hctx.fill();

        rctx.fillStyle = 'rgb(28, 28, 28)';
        rctx.beginPath();
        rctx.roundRect(wx, wy, ww, wh, [9, 9, 1, 1]);
        rctx.fill();

        // Wood/iron mullion crossbars (raised & matte)
        actx.fillStyle = 'rgba(30, 24, 20, 0.68)';
        actx.fillRect(wx + ww / 2 - 1.5, wy, 3, wh);
        actx.fillRect(wx, wy + wh * 0.44, ww, 2.5);
        hctx.fillStyle = 'rgb(148, 148, 148)';
        hctx.fillRect(wx + ww / 2 - 1.5, wy, 3, wh);
        hctx.fillRect(wx, wy + wh * 0.44, ww, 2.5);
      }
    }
  } else if (kind === 'hotel') {
    // Mediterranean textured stucco + glass balcony balustrades + louvers
    for (let i = 0; i < 3600; i++) {
      const sx = rng() * size;
      const sy = rng() * size;
      actx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.07)';
      actx.fillRect(sx, sy, 2, 2);
      const hv = 154 + Math.floor(rng() * 34);
      hctx.fillStyle = `rgba(${hv}, ${hv}, ${hv}, 0.4)`;
      hctx.fillRect(sx, sy, 2, 2);
    }

    const cols = 5;
    const rows = 8;
    const padX = 20;
    const colW = (size - padX * 2) / cols;

    for (let r = 0; r < rows; r++) {
      const wy = 14 + r * 64;

      // Balcony deck slab + cast shadow
      actx.fillStyle = 'rgba(255, 255, 255, 0.62)';
      actx.fillRect(6, wy + 40, size - 12, 9);
      actx.fillStyle = 'rgba(15, 23, 42, 0.25)';
      actx.fillRect(6, wy + 49, size - 12, 5);

      hctx.fillStyle = 'rgb(245, 245, 245)';
      hctx.fillRect(6, wy + 40, size - 12, 9);
      hctx.fillStyle = 'rgb(88, 88, 88)';
      hctx.fillRect(6, wy + 49, size - 12, 5);

      for (let c = 0; c < cols; c++) {
        const wx = padX + c * colW + 6;
        const ww = colW - 12;
        const lit = Math.sin(r * 7.3 + c * 5.1 + seed * 0.1) > 0;
        const g = actx.createLinearGradient(wx, wy + 4, wx, wy + 40);
        if (lit) {
          g.addColorStop(0, '#FEF9C3');
          g.addColorStop(1, '#F59E0B');
        } else {
          g.addColorStop(0, '#38BDF8');
          g.addColorStop(1, '#0369A1');
        }
        actx.fillStyle = g;
        actx.fillRect(wx, wy + 4, ww, 36);

        // Glass balcony railing tint
        actx.fillStyle = 'rgba(224, 242, 254, 0.35)';
        actx.fillRect(wx - 2, wy + 24, ww + 4, 16);
        actx.fillStyle = 'rgba(255, 255, 255, 0.65)';
        actx.fillRect(wx + ww * 0.5 - 1, wy + 4, 2, 36);

        hctx.fillStyle = 'rgb(52, 52, 52)';
        hctx.fillRect(wx, wy + 4, ww, 36);
        rctx.fillStyle = 'rgb(26, 26, 26)';
        rctx.fillRect(wx, wy + 4, ww, 36);
      }
    }
  } else if (kind === 'warehouse') {
    // Deep corrugated galvanized steel + riveted girders + lower rust weathering
    for (let x = 0; x < size; x += 12) {
      actx.fillStyle = 'rgba(0, 0, 0, 0.22)';
      actx.fillRect(x, 0, 4, size);
      actx.fillStyle = 'rgba(255, 255, 255, 0.1)';
      actx.fillRect(x + 5, 0, 3, size);

      hctx.fillStyle = 'rgb(88, 88, 88)';
      hctx.fillRect(x, 0, 5, size);
      hctx.fillStyle = 'rgb(225, 225, 225)';
      hctx.fillRect(x + 5, 0, 5, size);
    }

    // Subtle weathered rust streaks near seams
    for (let s = 0; s < 24; s++) {
      const rx = rng() * size;
      const ry = Math.floor(rng() * 4) * 128;
      const rLen = 28 + rng() * 68;
      const grad = actx.createLinearGradient(rx, ry, rx, ry + rLen);
      grad.addColorStop(0, 'rgba(146, 64, 14, 0.42)');
      grad.addColorStop(1, 'rgba(146, 64, 14, 0)');
      actx.fillStyle = grad;
      actx.fillRect(rx, ry, 4 + rng() * 8, rLen);
      rctx.fillStyle = 'rgba(245, 245, 245, 0.6)';
      rctx.fillRect(rx, ry, 4 + rng() * 8, rLen * 0.8);
    }

    // Riveted steel structural beams
    for (let y = 0; y < size; y += 128) {
      actx.fillStyle = 'rgba(15, 23, 42, 0.62)';
      actx.fillRect(0, y, size, 12);
      hctx.fillStyle = 'rgb(245, 245, 245)';
      hctx.fillRect(0, y, size, 12);
      rctx.fillStyle = 'rgb(110, 110, 110)';
      rctx.fillRect(0, y, size, 12);

      for (let rx = 12; rx < size; rx += 24) {
        actx.fillStyle = 'rgba(203, 213, 225, 0.5)';
        actx.fillRect(rx, y + 4, 3, 3);
      }
    }

    // Accent safety stripe
    actx.fillStyle = accentColor;
    actx.fillRect(0, 464, size, 18);

    // Clerestory wired industrial windows
    for (let r = 0; r < 4; r++) {
      const wy = 24 + r * 128;
      for (let c = 0; c < 6; c++) {
        const wx = 26 + c * 80;
        actx.fillStyle = (r + c) % 3 === 0 ? '#FDE68A' : '#1E293B';
        actx.fillRect(wx, wy, 56, 26);
        actx.strokeStyle = '#0F172A';
        actx.lineWidth = 3;
        actx.strokeRect(wx, wy, 56, 26);
        actx.fillStyle = 'rgba(15, 23, 42, 0.55)';
        actx.fillRect(wx + 27, wy, 2, 26);

        hctx.fillStyle = 'rgb(40, 40, 40)';
        hctx.fillRect(wx + 2, wy + 2, 52, 22);
        rctx.fillStyle = 'rgb(32, 32, 32)';
        rctx.fillRect(wx + 2, wy + 2, 52, 22);
      }
    }
  } else {
    // Modern architectural glass curtain-wall skyscraper with brushed aluminum mullions & blinds
    rctx.fillStyle = 'rgb(95, 95, 95)';
    rctx.fillRect(0, 0, size, size);

    // Floor spandrel bands
    for (let y = 0; y < size; y += 32) {
      actx.fillStyle = 'rgba(10, 15, 28, 0.52)';
      actx.fillRect(0, y, size, 8);
      hctx.fillStyle = 'rgb(225, 225, 225)';
      hctx.fillRect(0, y, size, 7);
      rctx.fillStyle = 'rgb(138, 138, 138)';
      rctx.fillRect(0, y, size, 7);
    }

    const cols = 8;
    const rows = 15;
    const padX = 12;
    const colW = (size - padX * 2) / cols;

    // Vertical aluminum mullions
    for (let c = 0; c <= cols; c++) {
      const mx = padX + c * colW - 2;
      actx.fillStyle = 'rgba(148, 163, 184, 0.35)';
      actx.fillRect(mx, 0, 4, size);
      hctx.fillStyle = 'rgb(236, 236, 236)';
      hctx.fillRect(mx, 0, 4, size);
      rctx.fillStyle = 'rgb(95, 95, 95)';
      rctx.fillRect(mx, 0, 4, size);
    }

    for (let r = 0; r < rows; r++) {
      const wy = 22 + r * 32;
      for (let c = 0; c < cols; c++) {
        const wx = padX + c * colW + 3;
        const ww = colW - 6;
        const wh = 20;
        const litRoll = Math.sin(r * 17.3 + c * 9.7 + seed * 0.13);

        const g = actx.createLinearGradient(wx, wy, wx, wy + wh);
        if (litRoll > 0.34) {
          const warm = litRoll > 0.78 ? accentColor : '#FDE68A';
          g.addColorStop(0, '#FFFBEB');
          g.addColorStop(0.35, warm);
          g.addColorStop(1, '#78350F');
        } else if (litRoll > -0.22) {
          g.addColorStop(0, '#475569');
          g.addColorStop(1, '#1E293B');
        } else {
          g.addColorStop(0, '#1E293B');
          g.addColorStop(1, '#090F1D');
        }
        actx.fillStyle = g;
        actx.fillRect(wx, wy, ww, wh);

        // Subtle office Venetian blinds on some panes
        if (litRoll > -0.1 && litRoll < 0.55) {
          actx.fillStyle = 'rgba(15, 23, 42, 0.28)';
          for (let by = wy + 2; by < wy + wh * 0.55; by += 4) {
            actx.fillRect(wx, by, ww, 1.5);
          }
        }

        hctx.fillStyle = 'rgb(62, 62, 62)';
        hctx.fillRect(wx, wy, ww, wh);
        // Mirror-gloss glass panels
        rctx.fillStyle = 'rgb(22, 22, 22)';
        rctx.fillRect(wx, wy, ww, wh);
      }
    }

    // Diagonal sky reflection sheen across curtain wall
    const grad = actx.createLinearGradient(0, 0, size, size);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.11)');
    grad.addColorStop(0.45, 'rgba(255, 255, 255, 0)');
    grad.addColorStop(1, 'rgba(56, 189, 248, 0.09)');
    actx.fillStyle = grad;
    actx.fillRect(0, 0, size, size);
  }

  return finalizePbrSet(albedo, height, rough, 2.4, 1, 1, maxAnisotropy);
}

export function createRoofPbr(
  variant: 'terracotta' | 'copper' | 'gravel',
  maxAnisotropy: number
): PbrTextureSet {
  const size = 256;
  const [albedo, actx] = createCanvas(size, size);
  const [height, hctx] = createCanvas(size, size);
  const [rough, rctx] = createCanvas(size, size);
  const rng = makeSeededRng(variant === 'terracotta' ? 611 : variant === 'copper' ? 719 : 811);

  if (variant === 'terracotta') {
    // Classic Hungarian clay roof shingles (cseréptető)
    actx.fillStyle = '#5C1F0E';
    actx.fillRect(0, 0, size, size);
    hctx.fillStyle = 'rgb(60, 60, 60)';
    hctx.fillRect(0, 0, size, size);
    rctx.fillStyle = 'rgb(215, 215, 215)';
    rctx.fillRect(0, 0, size, size);

    const rows = 12;
    const cols = 10;
    const rh = size / rows;
    const cw = size / cols;
    for (let r = 0; r < rows; r++) {
      const off = (r % 2) * (cw * 0.5);
      for (let c = -1; c <= cols; c++) {
        const x = c * cw + off;
        const y = r * rh;
        const tone = Math.floor((rng() - 0.5) * 28);
        const grad = actx.createLinearGradient(x, y, x, y + rh);
        grad.addColorStop(0, `rgb(${150 + tone}, ${62 + Math.floor(tone * 0.5)}, ${34 + Math.floor(tone * 0.3)})`);
        grad.addColorStop(1, `rgb(${102 + tone}, ${38 + Math.floor(tone * 0.4)}, ${20})`);
        actx.fillStyle = grad;
        actx.beginPath();
        actx.roundRect(x + 1, y + 1, cw - 2, rh - 1, [0, 0, 8, 8]);
        actx.fill();

        const hg = hctx.createLinearGradient(x, y, x, y + rh);
        hg.addColorStop(0, 'rgb(120, 120, 120)');
        hg.addColorStop(1, 'rgb(230, 230, 230)');
        hctx.fillStyle = hg;
        hctx.beginPath();
        hctx.roundRect(x + 1, y + 1, cw - 2, rh - 1, [0, 0, 8, 8]);
        hctx.fill();
      }
    }
    return finalizePbrSet(albedo, height, rough, 2.4, 3, 3, maxAnisotropy);
  }

  if (variant === 'copper') {
    // Oxidized verdigris standing-seam copper dome patina
    actx.fillStyle = '#189B8D';
    actx.fillRect(0, 0, size, size);
    hctx.fillStyle = 'rgb(150, 150, 150)';
    hctx.fillRect(0, 0, size, size);
    rctx.fillStyle = 'rgb(125, 125, 125)';
    rctx.fillRect(0, 0, size, size);

    for (let i = 0; i < 1400; i++) {
      const sx = rng() * size;
      const sy = rng() * size;
      actx.fillStyle = rng() > 0.5 ? 'rgba(94, 234, 212, 0.16)' : 'rgba(13, 92, 86, 0.2)';
      actx.fillRect(sx, sy, 3, 8);
      const rv = 95 + Math.floor(rng() * 90);
      rctx.fillStyle = `rgba(${rv}, ${rv}, ${rv}, 0.4)`;
      rctx.fillRect(sx, sy, 4, 8);
    }

    // Raised copper standing seams
    for (let x = 0; x < size; x += 16) {
      actx.fillStyle = 'rgba(15, 76, 72, 0.55)';
      actx.fillRect(x, 0, 3, size);
      hctx.fillStyle = 'rgb(245, 245, 245)';
      hctx.fillRect(x, 0, 3, size);
    }
    return finalizePbrSet(albedo, height, rough, 2.2, 4, 2, maxAnisotropy);
  }

  // Modern flat tar & gravel roof membrane
  actx.fillStyle = '#253042';
  actx.fillRect(0, 0, size, size);
  hctx.fillStyle = 'rgb(140, 140, 140)';
  hctx.fillRect(0, 0, size, size);
  rctx.fillStyle = 'rgb(225, 225, 225)';
  rctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 3000; i++) {
    const sx = rng() * size;
    const sy = rng() * size;
    const s = 30 + Math.floor(rng() * 34);
    actx.fillStyle = `rgb(${s}, ${s + 7}, ${s + 15})`;
    actx.fillRect(sx, sy, 2, 2);
    const hv = 100 + Math.floor(rng() * 120);
    hctx.fillStyle = `rgb(${hv}, ${hv}, ${hv})`;
    hctx.fillRect(sx, sy, 2, 2);
  }
  return finalizePbrSet(albedo, height, rough, 1.8, 3, 3, maxAnisotropy);
}

export function createContainerPbr(colorHex: string, maxAnisotropy: number): PbrTextureSet {
  const w = 512;
  const h = 256;
  const [albedo, actx] = createCanvas(w, h);
  const [height, hctx] = createCanvas(w, h);
  const [rough, rctx] = createCanvas(w, h);
  const rng = makeSeededRng(colorHex.charCodeAt(1) * 97 + colorHex.charCodeAt(3));

  actx.fillStyle = colorHex;
  actx.fillRect(0, 0, w, h);
  hctx.fillStyle = 'rgb(150, 150, 150)';
  hctx.fillRect(0, 0, w, h);
  rctx.fillStyle = 'rgb(134, 134, 134)';
  rctx.fillRect(0, 0, w, h);

  // Corrugated steel ribs (sharp bevels + normal relief)
  for (let x = 18; x < w - 18; x += 18) {
    actx.fillStyle = 'rgba(0, 0, 0, 0.28)';
    actx.fillRect(x, 18, 7, h - 36);
    actx.fillStyle = 'rgba(255, 255, 255, 0.18)';
    actx.fillRect(x + 7, 18, 5, h - 36);

    hctx.fillStyle = 'rgb(52, 52, 52)';
    hctx.fillRect(x, 18, 7, h - 36);
    hctx.fillStyle = 'rgb(240, 240, 240)';
    hctx.fillRect(x + 7, 18, 7, h - 36);
  }

  // Scuffs, metal scratches & vertical rust drips
  for (let i = 0; i < 95; i++) {
    const sx = 20 + rng() * (w - 40);
    const sy = 22 + rng() * (h - 44);
    const isRust = rng() > 0.45;
    actx.fillStyle = isRust ? 'rgba(124, 45, 18, 0.42)' : 'rgba(226, 232, 240, 0.28)';
    actx.fillRect(sx, sy, isRust ? 5 + rng() * 14 : 10 + rng() * 24, isRust ? 6 + rng() * 18 : 2.5);
    rctx.fillStyle = isRust ? 'rgb(238, 238, 238)' : 'rgb(74, 74, 74)';
    rctx.fillRect(sx, sy, 8 + rng() * 16, 4);
  }

  // Stenciled industrial cargo markings
  actx.fillStyle = 'rgba(248, 250, 252, 0.78)';
  actx.font = '700 22px monospace';
  actx.fillText('BP-40HC', 32, 52);
  actx.fillRect(32, 62, 92, 4);

  // Heavy structural steel frame + corner castings
  actx.strokeStyle = 'rgba(15, 23, 42, 0.72)';
  actx.lineWidth = 14;
  actx.strokeRect(0, 0, w, h);
  hctx.strokeStyle = 'rgb(248, 248, 248)';
  hctx.lineWidth = 14;
  hctx.strokeRect(0, 0, w, h);

  return finalizePbrSet(albedo, height, rough, 3.2, 1, 1, maxAnisotropy);
}

export function createBarkPbr(maxAnisotropy: number): PbrTextureSet {
  const size = 256;
  const [albedo, actx] = createCanvas(size, size);
  const [height, hctx] = createCanvas(size, size);
  const [rough, rctx] = createCanvas(size, size);
  const rng = makeSeededRng(909);

  actx.fillStyle = '#4A3428';
  actx.fillRect(0, 0, size, size);
  hctx.fillStyle = 'rgb(128, 128, 128)';
  hctx.fillRect(0, 0, size, size);
  rctx.fillStyle = 'rgb(236, 236, 236)';
  rctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 420; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const rw = 2 + rng() * 5;
    const rh = 24 + rng() * 64;
    const dark = rng() > 0.45;
    actx.fillStyle = dark ? 'rgba(32, 20, 14, 0.55)' : 'rgba(110, 82, 62, 0.35)';
    actx.fillRect(x, y, rw, rh);
    hctx.fillStyle = dark ? 'rgb(55, 55, 55)' : 'rgb(218, 218, 218)';
    hctx.fillRect(x, y, rw, rh);
  }

  return finalizePbrSet(albedo, height, rough, 2.6, 2, 3, maxAnisotropy);
}

export function createGunmetalPbr(maxAnisotropy: number): PbrTextureSet {
  const size = 256;
  const [albedo, actx] = createCanvas(size, size);
  const [height, hctx] = createCanvas(size, size);
  const [rough, rctx] = createCanvas(size, size);
  const rng = makeSeededRng(1337);

  actx.fillStyle = '#242B36';
  actx.fillRect(0, 0, size, size);
  hctx.fillStyle = 'rgb(140, 140, 140)';
  hctx.fillRect(0, 0, size, size);
  rctx.fillStyle = 'rgb(96, 96, 96)';
  rctx.fillRect(0, 0, size, size);

  // Horizontal brushed machined steel streaks
  for (let i = 0; i < 900; i++) {
    const y = rng() * size;
    const x = rng() * size;
    const len = 18 + rng() * 84;
    const light = rng() > 0.5;
    actx.fillStyle = light ? 'rgba(203, 213, 225, 0.08)' : 'rgba(9, 13, 22, 0.14)';
    actx.fillRect(x, y, len, 1.5);
    hctx.fillStyle = light ? 'rgb(176, 176, 176)' : 'rgb(108, 108, 108)';
    hctx.fillRect(x, y, len, 1.5);
    rctx.fillStyle = light ? 'rgb(72, 72, 72)' : 'rgb(122, 122, 122)';
    rctx.fillRect(x, y, len, 1.5);
  }

  return finalizePbrSet(albedo, height, rough, 1.4, 2, 2, maxAnisotropy);
}

export function createHelipadTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const rng = makeSeededRng(303);

  ctx.fillStyle = '#1E293B';
  ctx.fillRect(0, 0, 256, 256);

  // Concrete wear speckles
  for (let i = 0; i < 1800; i++) {
    const shade = 24 + Math.floor(rng() * 24);
    ctx.fillStyle = `rgb(${shade}, ${shade + 8}, ${shade + 18})`;
    ctx.fillRect(rng() * 256, rng() * 256, 2, 2);
  }

  // Outer dashed safety ring
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.35)';
  ctx.lineWidth = 4;
  ctx.setLineDash([14, 10]);
  ctx.beginPath();
  ctx.arc(128, 128, 112, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.strokeStyle = '#F59E0B';
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.arc(128, 128, 92, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(84, 68, 22, 120);
  ctx.fillRect(150, 68, 22, 120);
  ctx.fillRect(106, 117, 44, 22);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createNameplateCanvas(
  username: string,
  isMe: boolean,
  chatText?: string,
  hpRatio = 1
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 176;
  drawNameplateCanvas(canvas, username, isMe, chatText, hpRatio);
  return canvas;
}

export function drawNameplateCanvas(
  canvas: HTMLCanvasElement,
  username: string,
  isMe: boolean,
  chatText?: string,
  hpRatio = 1
) {
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  if (chatText) {
    const trimmed = chatText.length > 26 ? `${chatText.slice(0, 25)}…` : chatText;
    ctx.font = '600 24px "Plus Jakarta Sans", system-ui, sans-serif';
    const cw = Math.min(460, ctx.measureText(trimmed).width + 36);
    const cx = (512 - cw) / 2;
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.roundRect(cx, 10, cw, 46, 12);
    ctx.fill();
    ctx.fillStyle = '#0B1120';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(trimmed, 256, 33);
  }

  const label = isMe ? `${username} (Te)` : username;
  ctx.font = '700 28px "Plus Jakarta Sans", system-ui, sans-serif';
  const nw = Math.min(440, ctx.measureText(label).width + 40);
  const nx = (512 - nw) / 2;
  ctx.fillStyle = isMe ? 'rgba(11, 17, 32, 0.92)' : 'rgba(11, 17, 32, 0.82)';
  ctx.beginPath();
  ctx.roundRect(nx, 74, nw, 52, 12);
  ctx.fill();

  ctx.strokeStyle = isMe ? '#F59E0B' : 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = isMe ? '#FDE68A' : '#F8FAFC';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 256, 100);

  // Health bar under nameplate for other players (or when damaged)
  const clampedHp = Math.max(0, Math.min(1, hpRatio));
  if (!isMe || clampedHp < 0.999) {
    const barW = Math.min(200, Math.max(120, nw - 24));
    const barX = (512 - barW) / 2;
    const barY = 136;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.beginPath();
    ctx.roundRect(barX, barY, barW, 12, 6);
    ctx.fill();

    ctx.fillStyle = clampedHp > 0.55 ? '#10B981' : clampedHp > 0.25 ? '#F59E0B' : '#F43F5E';
    ctx.beginPath();
    ctx.roundRect(barX + 2, barY + 2, Math.max(0, (barW - 4) * clampedHp), 8, 4);
    ctx.fill();
  }
}

export function drawEnterCarPromptCanvas(
  canvas: HTMLCanvasElement,
  variant: 'key' | 'wheel' = 'key'
): void {
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = 'rgba(11, 17, 32, 0.94)';
  ctx.beginPath();
  ctx.roundRect(24, 24, 112, 112, 24);
  ctx.fill();

  ctx.strokeStyle = '#F59E0B';
  ctx.lineWidth = 7;
  ctx.stroke();

  if (variant === 'wheel') {
    const cx = 80;
    const cy = 80;
    ctx.strokeStyle = '#FDE68A';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';

    ctx.beginPath();
    ctx.arc(cx, cy, 32, 0, Math.PI * 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cx - 29, cy - 3);
    ctx.lineTo(cx + 29, cy - 3);
    ctx.moveTo(cx, cy + 4);
    ctx.lineTo(cx, cy + 31);
    ctx.stroke();

    ctx.fillStyle = '#F59E0B';
    ctx.beginPath();
    ctx.arc(cx, cy, 8, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = '#FDE68A';
    ctx.font = '800 66px "Outfit", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('F', 80, 82);
  }
}

export function createEnterCarPromptCanvas(variant: 'key' | 'wheel' = 'key'): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 160;
  drawEnterCarPromptCanvas(canvas, variant);
  return canvas;
}
