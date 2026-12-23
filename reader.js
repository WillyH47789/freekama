/* Lecture d'écran de l'HDV : repère la fenêtre, découpe les lignes, lit nom et prix moyen.
   Même code dans le navigateur (FKReader) et dans Node (tests). Ne touche pas au jeu : il ne reçoit qu'une image. */
(function (root) {
  "use strict";
  const REF_PINK = 684;                 // largeur du bandeau rose de l'HDV à 1080p
  const gray = (d, i) => d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;

  /* bandeaux roses (titres des fenêtres du jeu) */
  function pinkRuns(img) {
    const { data, width: W, height: H } = img, minRun = Math.max(120, W * 0.06);
    const rows = new Uint16Array(H);
    for (let y = 0; y < H; y++) {
      let c = 0;
      for (let x = 0, i = y * W * 4; x < W; x++, i += 4) {
        const r = data[i], g = data[i + 1], b = data[i + 2];
        if (r > 150 && r - g > 60 && r - b > 25 && b > g) c++;
      }
      rows[y] = c;
    }
    const bands = []; let s = -1, hole = 0;
    for (let y = 0; y <= H; y++) {
      const on = y < H && rows[y] >= minRun;
      if (on) { if (s < 0) s = y; hole = 0; }
      else if (s >= 0 && (++hole > 3 || y === H)) { bands.push([s, y - hole]); s = -1; hole = 0; }
    }
    const out = [];
    for (const [y0, y1] of bands) {
      if (y1 - y0 < 20) continue;
      let best = null;
      for (const y of [Math.round(y0 + (y1 - y0) * 0.35), Math.round(y0 + (y1 - y0) * 0.5), Math.round(y0 + (y1 - y0) * 0.65)]) {
        let rs = -1, last = -1;
        const runs = [];
        for (let x = 0; x < W; x++) {
          const i = (y * W + x) * 4, r = data[i], g = data[i + 1], b = data[i + 2];
          if (r > 150 && r - g > 60 && r - b > 25 && b > g) { if (rs < 0) rs = x; else if (x - last > 14) { runs.push([rs, last]); rs = x; } last = x; }
        }
        if (rs >= 0) runs.push([rs, last]);
        for (const [a, b] of runs) if (b - a >= minRun) { (best = best || []).push({ x0: a, x1: b, y0, y1 }); }
        if (best) break;
      }
      if (best) out.push(...best);
    }
    return out;
  }

  /* cartes grises de la liste, sous le titre de l'HDV */
  function findCards(img, hdv) {
    const { data, width: W, height: H } = img;
    const s = (hdv.x1 - hdv.x0) / REF_PINK, cx = (hdv.x0 + hdv.x1) / 2;
    const xa = Math.max(0, Math.round(cx - 80 * s)), xb = Math.min(W - 1, Math.round(cx + 330 * s));
    const ya = Math.min(H - 1, Math.round(hdv.y1 + 100 * s)), yb = Math.min(H - 1, Math.round(hdv.y1 + 735 * s));
    const card = (i) => {
      const r = data[i], g = data[i + 1], b = data[i + 2], m = Math.max(r, g, b), n = Math.min(r, g, b);
      return m - n <= 8 && Math.abs((r + g + b) / 3 - 104) <= 9;
    };
    const frac = [];
    for (let y = ya; y <= yb; y++) {
      let c = 0;
      for (let x = xa; x <= xb; x++) if (card((y * W + x) * 4)) c++;
      frac.push(c / (xb - xa + 1));
    }
    const spans = []; let st = -1, hole = 0;
    for (let k = 0; k <= frac.length; k++) {
      const on = k < frac.length && frac[k] >= 0.45;
      if (on) { if (st < 0) st = k; hole = 0; }
      else if (st >= 0 && (++hole > 3 || k === frac.length)) { spans.push([st + ya, k - hole + ya]); st = -1; hole = 0; }
    }
    const cards = [];
    for (const [y0, y1] of spans) {
      const h = y1 - y0 + 1;
      if (h < 40 * s || h > 100 * s) continue;
      const y = y0 + Math.max(3, Math.round(4 * s));
      let best = [0, 0], rs = -1;
      for (let x = Math.max(0, Math.round(cx - 260 * s)); x <= Math.min(W - 1, Math.round(cx + 460 * s)) + 1; x++) {
        const on = x <= Math.round(cx + 460 * s) && card((y * W + x) * 4);
        if (on && rs < 0) rs = x;
        if (!on && rs >= 0) { if (x - rs > best[1] - best[0]) best = [rs, x - 1]; rs = -1; }
      }
      if (best[1] - best[0] < 300 * s) continue;
      cards.push({ x0: best[0], x1: best[1], y0, y1, h });
    }
    if (!cards.length) return { cards: [], s };
    const med = cards.map(c => c.h).sort((a, b) => a - b)[cards.length >> 1];
    for (const c of cards) c.partial = c.h < med * 0.93 || c.y0 <= ya + 1 || c.y1 >= yb - 1;
    return { cards, s };
  }

  /* recadre, agrandit, passe en niveaux de gris inversés (texte noir sur blanc) */
  function crop(img, x0, y0, x1, y1, f, lo = 120, hi = 215) {
    const { data, width: W } = img;
    x0 = Math.max(0, Math.round(x0)); y0 = Math.max(0, Math.round(y0)); x1 = Math.round(x1); y1 = Math.round(y1);
    const w = x1 - x0, h = y1 - y0, ow = Math.round(w * f), oh = Math.round(h * f);
    const out = new Uint8ClampedArray(ow * oh * 4);
    for (let y = 0; y < oh; y++) {
      const sy = Math.min(h - 1, Math.max(0, (y + 0.5) / f - 0.5)), y0i = Math.floor(sy), y1i = Math.min(h - 1, y0i + 1), fy = sy - y0i;
      for (let x = 0; x < ow; x++) {
        const sx = Math.min(w - 1, Math.max(0, (x + 0.5) / f - 0.5)), x0i = Math.floor(sx), x1i = Math.min(w - 1, x0i + 1), fx = sx - x0i;
        const g = (xx, yy) => gray(data, ((y0 + yy) * W + x0 + xx) * 4);
        const v = (g(x0i, y0i) * (1 - fx) + g(x1i, y0i) * fx) * (1 - fy) + (g(x0i, y1i) * (1 - fx) + g(x1i, y1i) * fx) * fy;
        const t = Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
        const o = (y * ow + x) * 4, p = 255 - Math.round(t * 255);
        out[o] = out[o + 1] = out[o + 2] = p; out[o + 3] = 255;
      }
    }
    return { data: out, width: ow, height: oh };
  }

  /* rogne le blanc autour du texte et laisse une marge (le moteur lit mieux ainsi) ; null si rien d'écrit */
  function trim(img, margin) {
    const { data, width: w, height: h } = img;
    let x0 = w, x1 = -1, y0 = h, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[(y * w + x) * 4] < 140) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0 || x1 - x0 < 3) return null;
    const ow = x1 - x0 + 1 + margin * 2, oh = y1 - y0 + 1 + margin * 2, out = new Uint8ClampedArray(ow * oh * 4).fill(255);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = (y * w + x) * 4, o = ((y - y0 + margin) * ow + (x - x0 + margin)) * 4;
      out[o] = data[i]; out[o + 1] = data[i + 1]; out[o + 2] = data[i + 2];
    }
    return { data: out, width: ow, height: oh };
  }

  /* noms : comparaison sans accents ni casse */
  const norm = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/œ/gi, "oe").replace(/[’`´]/g, "'").toLowerCase().replace(/[^a-z0-9' /]+/g, " ").replace(/\s+/g, " ").trim();
  function lev(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i]; let min = i;
      for (let j = 1; j <= b.length; j++) { const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); cur.push(v); if (v < min) min = v; }
      if (min > max) return max + 1;
      prev = cur;
    }
    return prev[b.length];
  }
  function makeMatcher(list /* [{id,name,level}] */) {
    const exact = new Map(), keys = [];
    for (const it of list) { const k = norm(it.name); (exact.get(k) || exact.set(k, []).get(k)).push(it); }
    for (const k of exact.keys()) keys.push(k);
    return function match(lines, level) {
      const n = lines.length; let best = null;
      for (let k = n; k >= 1; k--) {
        const q = norm(lines.slice(0, k).join(" ")); if (!q) continue;
        const hit = exact.get(q);
        if (hit) { const it = hit.find(h => h.level === level) || hit[0]; return { item: it, dist: 0, lines: k }; }
        const max = q.length >= 10 ? 2 : q.length >= 5 ? 1 : 0;
        if (!max) continue;
        for (const key of keys) {
          const d = lev(q, key, max);
          if (d <= max && (!best || d < best.dist)) best = { key, dist: d, lines: k };
        }
      }
      if (!best) return null;
      const hit = exact.get(best.key);
      return { item: hit.find(h => h.level === level) || hit[0], dist: best.dist, lines: best.lines };
    };
  }

  /* lecture complète : ocr = { text(img) -> string, digits(img) -> string } */
  async function readHdv(img, ocr, match) {
    const runs = pinkRuns(img);
    let found = null;
    for (const r of runs) { const f = findCards(img, r); if (f.cards.length && (!found || f.cards.length > found.cards.length)) found = { ...f, hdv: r }; }
    if (!found) return { ok: false, reason: runs.length ? "liste introuvable" : "hdv introuvable", rows: [] };
    const rows = [];
    for (const c of found.cards) {
      if (c.partial) continue;
      const cw = c.x1 - c.x0, pad = 3 * found.s;
      const nameImg = crop(img, c.x0 + cw * 0.105, c.y0 + pad, c.x0 + cw * 0.55, c.y1 - pad, 2.5);
      const lvlImg = crop(img, c.x0 + cw * 0.55, c.y0 + pad, c.x0 + cw * 0.665, c.y1 - pad, 3);
      const priceImg = crop(img, c.x0 + cw * 0.69, c.y0 + pad, c.x0 + cw * 0.948, c.y1 - pad, 3);
      /* le prix est lu deux fois (échelle et contraste différents) : il n'est retenu que si les deux lectures sont identiques */
      const priceImg2 = crop(img, c.x0 + cw * 0.69, c.y0 + pad, c.x0 + cw * 0.948, c.y1 - pad, 4, 95, 235);
      const lvlT = trim(lvlImg, 14), priceT = trim(priceImg, 14), priceT2 = trim(priceImg2, 14);
      const [nameTxt, lvlTxt, priceTxt, priceTxt2] = await Promise.all([ocr.text(nameImg), lvlT ? ocr.digits(lvlT) : "", priceT ? ocr.digits(priceT) : "", priceT2 ? ocr.digits(priceT2) : ""]);
      const lines = nameTxt.split("\n").map(s => s.trim()).filter(Boolean);
      const level = parseInt(lvlTxt.replace(/\D/g, ""), 10) || null;
      const d1 = priceTxt.replace(/\D/g, ""), d2 = priceTxt2.replace(/\D/g, "");
      const uncertain = d1 !== d2, price = !uncertain && d1 ? parseInt(d1, 10) : null;
      const alt = uncertain ? [d1, d2].filter(Boolean).map(Number) : [];
      const m = lines.length ? match(lines, level) : null;
      rows.push({ lines, level, price, uncertain, alt, raw: priceTxt.trim(), id: m ? m.item.id : null, name: m ? m.item.name : null, dist: m ? m.dist : null });
    }
    return { ok: true, rows, cards: found.cards.length };
  }

  const api = { pinkRuns, findCards, crop, trim, makeMatcher, readHdv, norm };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.FKReader = api;
})(typeof self !== "undefined" ? self : this);
