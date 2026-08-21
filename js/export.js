/* js/export.js — PNG and SVG export */
'use strict';

const Exporter = (() => {

  /* ── PNG export ─────────────────────────────────────────── */
  function exportPNG(canvasEl, diagramName) {
    const url = canvasEl.toDataURL('image/png');
    const a   = document.createElement('a');
    a.href     = url;
    a.download = `${_safe(diagramName)}.png`;
    a.click();
  }

  /* ── SVG export ─────────────────────────────────────────── */
  // Builds an SVG string from the current diagram state.
  function exportSVG(diagram, elements, connections, diagramName) {
    if (!diagram) return;

    // Compute bounding box of all elements
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const PAD = 40;

    elements.forEach(el => {
      const h = _getH(el, diagram.type, connections);
      minX = Math.min(minX, el.x);
      minY = Math.min(minY, el.y);
      maxX = Math.max(maxX, el.x + el.width);
      maxY = Math.max(maxY, el.y + h);
    });

    if (elements.length === 0) { minX = 0; minY = 0; maxX = 400; maxY = 300; }

    const vx = minX - PAD, vy = minY - PAD;
    const vw = maxX - minX + PAD * 2;
    const vh = maxY - minY + PAD * 2;

    let svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx} ${vy} ${vw} ${vh}" width="${vw}" height="${vh}">
  <style>
    text { font-family: 'Segoe UI', sans-serif; }
    .mono { font-family: Consolas, monospace; }
  </style>
  <rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="#0e0e1c"/>
`;

    // Connections first
    connections.forEach(cn => {
      const src = elements.find(e => e.id === cn.source_id);
      const tgt = elements.find(e => e.id === cn.target_id);
      if (src && tgt) svg += _svgConn(cn, src, tgt, diagram.type, connections);
    });

    // Elements on top
    elements.forEach(el => {
      svg += _svgEl(el, diagram.type, connections);
    });

    svg += '\n</svg>';

    const blob = new Blob([svg], { type: 'image/svg+xml' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = url;
    a.download = `${_safe(diagramName)}.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* ── SVG element builders ───────────────────────────────── */
  function _svgEl(el, diagType, allConns) {
    switch (diagType) {
      case 'class':    return _svgClass(el);
      case 'er':       return _svgEntity(el);
      case 'sequence': return _svgLifeline(el, allConns);
    }
    return '';
  }

  function _svgClass(el) {
    const d     = el.data ? JSON.parse(el.data) : {};
    const attrs = d.attributes || [];
    const meths = d.methods    || [];
    const stStr = d.stereotype || (el.type === 'interface' ? 'interface' : '');
    const isAbs = d.isAbstract || el.type === 'abstract';
    const HDR   = stStr ? 46 : 36;
    const ROW   = 18;
    const PAD   = 5;
    const W     = el.width;
    const attrH = (Math.max(1, attrs.length) * ROW) + PAD * 2;
    const methH = (Math.max(1, meths.length) * ROW) + PAD * 2;
    const H     = HDR + attrH + methH;
    const x = el.x, y = el.y;
    let s = '';

    // Header
    s += `<rect x="${x}" y="${y}" width="${W}" height="${HDR}" rx="4" fill="#1d3a60"/>`;
    s += `<rect x="${x}" y="${y}" width="${W}" height="3" fill="#2a5d99"/>`;
    if (stStr) s += `<text x="${x+W/2}" y="${y+14}" text-anchor="middle" fill="#7ab8e8" font-size="10">«${_esc(stStr)}»</text>`;
    const nameY = stStr ? y + HDR - 13 : y + HDR / 2;
    const nameStyle = isAbs ? 'font-style:italic;font-weight:bold' : 'font-weight:bold';
    s += `<text x="${x+W/2}" y="${nameY}" text-anchor="middle" dominant-baseline="middle" fill="#e8f0ff" font-size="12" style="${nameStyle}">${_esc(el.name)}</text>`;

    // Attrs
    const attrY = y + HDR;
    s += `<rect x="${x}" y="${attrY}" width="${W}" height="${attrH}" fill="#111e30"/>`;
    s += `<line x1="${x}" y1="${attrY}" x2="${x+W}" y2="${attrY}" stroke="#2d4d72" stroke-width="0.5"/>`;
    const VIS = { '+': '+', '-': '−', '#': '#', '~': '~' };
    attrs.forEach((a, i) => {
      const vis = VIS[a.visibility] || '+';
      s += `<text x="${x+6}" y="${attrY + PAD + i*ROW + ROW/2}" dominant-baseline="middle" fill="#b8cce4" font-size="11" class="mono">${_esc(`${vis} ${a.name}: ${a.type}`)}</text>`;
    });

    // Methods
    const methY = attrY + attrH;
    s += `<rect x="${x}" y="${methY}" width="${W}" height="${methH}" fill="#0d1825"/>`;
    s += `<line x1="${x}" y1="${methY}" x2="${x+W}" y2="${methY}" stroke="#2d4d72" stroke-width="0.5"/>`;
    meths.forEach((m, i) => {
      const vis  = VIS[m.visibility] || '+';
      const text = `${vis} ${m.name}(${m.params||''}): ${m.returnType||'void'}`;
      s += `<text x="${x+6}" y="${methY + PAD + i*ROW + ROW/2}" dominant-baseline="middle" fill="#a0c4e0" font-size="11" class="mono">${_esc(text)}</text>`;
    });

    // Border
    s += `<rect x="${x}" y="${y}" width="${W}" height="${H}" rx="4" fill="none" stroke="#2d4d72" stroke-width="1"/>`;
    return s;
  }

  function _svgEntity(el) {
    const d    = el.data ? JSON.parse(el.data) : {};
    const cols = d.columns || [];
    const HDR  = 30, ROW = 20, PAD = 4;
    const W    = el.width;
    const H    = HDR + (Math.max(1, cols.length) * ROW) + PAD * 2;
    const x = el.x, y = el.y;
    let s = '';

    s += `<rect x="${x}" y="${y}" width="${W}" height="${HDR}" rx="4" fill="#1a4535"/>`;
    s += `<rect x="${x}" y="${y}" width="${W}" height="3" fill="#267a56"/>`;
    s += `<text x="${x+W/2}" y="${y+HDR/2}" text-anchor="middle" dominant-baseline="middle" fill="#d0f0e0" font-size="12" font-weight="bold">${_esc(el.name)}</text>`;

    const bodyY = y + HDR;
    const bodyH = H - HDR;
    s += `<rect x="${x}" y="${bodyY}" width="${W}" height="${bodyH}" fill="#0d1f18"/>`;
    s += `<line x1="${x}" y1="${bodyY}" x2="${x+W}" y2="${bodyY}" stroke="#267a56" stroke-width="0.5"/>`;

    cols.forEach((col, i) => {
      const rowY = bodyY + PAD + i * ROW;
      const midY = rowY + ROW / 2;
      const prefix = col.isPK ? '⚿ ' : '  ';
      const nameColor = col.isPK ? '#ffe082' : (col.isFK ? '#93c5fd' : '#9dcfb0');
      s += `<text x="${x+24}" y="${midY}" dominant-baseline="middle" fill="${nameColor}" font-size="11" class="mono">${_esc(prefix + col.name)}</text>`;
      s += `<text x="${x+W-5}" y="${midY}" text-anchor="end" dominant-baseline="middle" fill="#5a8a6a" font-size="10">${_esc(col.type)}</text>`;
    });

    s += `<rect x="${x}" y="${y}" width="${W}" height="${H}" rx="4" fill="none" stroke="#267a56" stroke-width="1"/>`;
    if (el.type === 'weak_entity') {
      s += `<rect x="${x+4}" y="${y+4}" width="${W-8}" height="${H-8}" rx="2" fill="none" stroke="#267a56" stroke-width="1"/>`;
    }
    return s;
  }

  function _svgLifeline(el, allConns) {
    const cx      = el.x + el.width / 2;
    const BOX_Y   = SeqDiagram.BOX_Y;
    const BOX_H   = SeqDiagram.BOX_H;
    const ACTOR_H = SeqDiagram.ACTOR_H;
    const h       = SeqDiagram.getHeight(el, allConns);
    const W       = el.width;
    const d       = el.data ? JSON.parse(el.data) : {};
    const isActor = !!d.isActor;
    let s = '';

    if (isActor) {
      // Stick figure — same proportions as canvas renderer
      const R = 12, BODY = 22, ARMY = 10, ARMW = 16, LEGH = 15, LEGW = 13;
      const headCY  = BOX_Y + R;
      const bodyTop = BOX_Y + R * 2;
      const bodyBot = bodyTop + BODY;
      const feetY   = bodyBot + LEGH;
      const stroke  = '#9060d0';
      s += `<circle cx="${cx}" cy="${headCY}" r="${R}" fill="#3a1f5c" stroke="${stroke}" stroke-width="1.8"/>`;
      s += `<line x1="${cx}" y1="${bodyTop}" x2="${cx}" y2="${bodyBot}" stroke="${stroke}" stroke-width="1.8" stroke-linecap="round"/>`;
      s += `<line x1="${cx-ARMW}" y1="${bodyTop+ARMY}" x2="${cx+ARMW}" y2="${bodyTop+ARMY}" stroke="${stroke}" stroke-width="1.8" stroke-linecap="round"/>`;
      s += `<line x1="${cx}" y1="${bodyBot}" x2="${cx-LEGW}" y2="${feetY}" stroke="${stroke}" stroke-width="1.8" stroke-linecap="round"/>`;
      s += `<line x1="${cx}" y1="${bodyBot}" x2="${cx+LEGW}" y2="${feetY}" stroke="${stroke}" stroke-width="1.8" stroke-linecap="round"/>`;
      s += `<text x="${cx}" y="${feetY+4}" text-anchor="middle" dominant-baseline="hanging" fill="#e8d8ff" font-size="12" font-weight="bold">${_esc(el.name)}</text>`;
      s += `<line x1="${cx}" y1="${BOX_Y+ACTOR_H}" x2="${cx}" y2="${BOX_Y+h}" stroke="#4a3a6a" stroke-width="1.5" stroke-dasharray="5,5"/>`;
    } else {
      s += `<rect x="${el.x}" y="${BOX_Y}" width="${W}" height="${BOX_H}" rx="4" fill="#3a1f5c"/>`;
      s += `<rect x="${el.x}" y="${BOX_Y}" width="${W}" height="3" fill="#6230a0"/>`;
      s += `<text x="${cx}" y="${BOX_Y+BOX_H/2}" text-anchor="middle" dominant-baseline="middle" fill="#e8d8ff" font-size="12" font-weight="bold">${_esc(el.name)}</text>`;
      s += `<rect x="${el.x}" y="${BOX_Y}" width="${W}" height="${BOX_H}" rx="4" fill="none" stroke="#5a3080" stroke-width="1"/>`;
      s += `<line x1="${cx}" y1="${BOX_Y+BOX_H}" x2="${cx}" y2="${BOX_Y+h}" stroke="#4a3a6a" stroke-width="1.5" stroke-dasharray="5,5"/>`;
    }
    return s;
  }

  /* ── SVG connection builders ────────────────────────────── */
  function _svgConn(cn, src, tgt, diagType, allConns) {
    switch (diagType) {
      case 'class':    return _svgClassConn(cn, src, tgt);
      case 'er':       return _svgERConn(cn, src, tgt);
      case 'sequence': return _svgSeqConn(cn, src, tgt);
    }
    return '';
  }

  function _svgClassConn(cn, src, tgt) {
    const srcH = ClassDiagram.getHeight(src);
    const tgtH = ClassDiagram.getHeight(tgt);
    const sp = DiagramBase.elementBorderPoint(src, srcH, tgt.x + tgt.width/2, tgt.y + tgtH/2);
    const tp = DiagramBase.elementBorderPoint(tgt, tgtH, src.x + src.width/2, src.y + srcH/2);
    const dashed = cn.type === 'dependency' || cn.type === 'realization';
    return `<line x1="${sp.x}" y1="${sp.y}" x2="${tp.x}" y2="${tp.y}" stroke="#7a7acc" stroke-width="1.5" ${dashed ? 'stroke-dasharray="6,4"' : ''}/>`;
  }

  function _svgERConn(cn, src, tgt) {
    const srcH = ERDiagram.getHeight(src);
    const tgtH = ERDiagram.getHeight(tgt);
    const sp = DiagramBase.elementBorderPoint(src, srcH, tgt.x + tgt.width/2, tgt.y + tgtH/2);
    const tp = DiagramBase.elementBorderPoint(tgt, tgtH, src.x + src.width/2, src.y + srcH/2);
    return `<line x1="${sp.x}" y1="${sp.y}" x2="${tp.x}" y2="${tp.y}" stroke="#7a7acc" stroke-width="1.5"/>`;
  }

  function _svgSeqConn(cn, src, tgt) {
    const d     = cn.data ? JSON.parse(cn.data) : {};
    const order = d.order || 1;
    const y     = SeqDiagram.msgY(order);
    const srcCX = src.x + src.width / 2;
    const tgtCX = tgt.x + tgt.width / 2;
    const dashed = cn.type === 'message_return';
    const label = cn.label || '';
    let s = `<line x1="${srcCX}" y1="${y}" x2="${tgtCX}" y2="${y}" stroke="#7a7acc" stroke-width="1.5" ${dashed ? 'stroke-dasharray="6,4"' : ''}/>`;
    if (label) s += `<text x="${(srcCX+tgtCX)/2}" y="${y-5}" text-anchor="middle" fill="#c8c8e8" font-size="11">${_esc(label)}</text>`;
    return s;
  }

  /* ── Helpers ────────────────────────────────────────────── */
  function _getH(el, diagType, conns) {
    switch (diagType) {
      case 'class':    return ClassDiagram.getHeight(el);
      case 'er':       return ERDiagram.getHeight(el);
      case 'sequence': return SeqDiagram.getHeight(el, conns);
    }
    return el.height;
  }

  function _esc(s) {
    return String(s)
      .replace(/&/g,'&amp;').replace(/</g,'&lt;')
      .replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  function _safe(name) {
    return (name || 'diagram').replace(/[^a-zA-Z0-9_\-]/g, '_');
  }

  return { exportPNG, exportSVG };
})();
