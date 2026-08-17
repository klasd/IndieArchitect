/* js/diagrams/er-diagram.js — Entity-Relationship diagram (crow's foot notation) */
'use strict';

const ERDiagram = (() => {
  const B = DiagramBase;

  /* ── Layout constants ────────────────────────────────────── */
  const HDR_H  = 30;
  const ROW_H  = 20;
  const MIN_R  = 1;
  const PAD_V  = 4;
  const DEF_W  = 170;
  const FONT_B = 'bold 12px Segoe UI, sans-serif';
  const FONT   = '11px Consolas, monospace';
  const FONT_S = '10px Segoe UI, sans-serif';

  /* ── Height calculation ──────────────────────────────────── */
  function getHeight(el) {
    const d    = el.data ? JSON.parse(el.data) : {};
    const cols = d.columns || [];
    return HDR_H + (Math.max(MIN_R, cols.length) * ROW_H) + PAD_V * 2;
  }

  /* ── Default element factory ─────────────────────────────── */
  function defaultElement(type) {
    return {
      type,
      name: type === 'weak_entity' ? 'WeakEntity' : 'Entity',
      width: DEF_W,
      data: {
        columns: [
          { name: 'id',   type: 'INTEGER', isPK: true,  isFK: false, isNullable: false },
          { name: 'name', type: 'VARCHAR', isPK: false, isFK: false, isNullable: false },
        ]
      }
    };
  }

  /* ── Render a single element ─────────────────────────────── */
  function renderElement(ctx, el, selected, hovered, connectMode) {
    const d    = el.data ? JSON.parse(el.data) : {};
    const cols = d.columns || [];
    const weak = el.type === 'weak_entity';
    const h    = getHeight(el);
    const { x, y, width: w } = el;

    // Header
    ctx.fillStyle = '#1a4535';
    B.roundRect(ctx, x, y, w, HDR_H, 4);
    ctx.fill();
    ctx.fillStyle = '#267a56';
    ctx.fillRect(x, y, w, 3);

    ctx.font = FONT_B;
    ctx.fillStyle = '#d0f0e0';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(B.textTrunc(ctx, el.name, w - 12), x + w / 2, y + HDR_H / 2);

    // Body
    const bodyY = y + HDR_H;
    const bodyH = h - HDR_H;
    ctx.fillStyle = '#0d1f18';
    ctx.fillRect(x, bodyY, w, bodyH);

    ctx.beginPath();
    ctx.moveTo(x, bodyY);
    ctx.lineTo(x + w, bodyY);
    ctx.strokeStyle = '#267a56';
    ctx.lineWidth = 0.5;
    ctx.stroke();

    // Columns
    ctx.font = FONT;
    cols.forEach((col, i) => {
      const rowY = bodyY + PAD_V + i * ROW_H;
      const midY = rowY + ROW_H / 2;

      // PK highlight
      if (col.isPK) {
        ctx.fillStyle = 'rgba(251,191,36,0.08)';
        ctx.fillRect(x, rowY, w, ROW_H);
      }

      // Tag
      let tag = '';
      if (col.isPK) { tag = 'PK'; ctx.fillStyle = '#fbbf24'; }
      else if (col.isFK) { tag = 'FK'; ctx.fillStyle = '#60a5fa'; }
      else { ctx.fillStyle = '#777'; }

      if (tag) {
        ctx.font = FONT_S;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(tag, x + 5, midY);
      }

      ctx.font = FONT;
      const colText = col.isPK ? `⚿ ${col.name}` : `  ${col.name}`;
      ctx.fillStyle = col.isPK ? '#ffe082' : (col.isFK ? '#93c5fd' : '#9dcfb0');
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(B.textTrunc(ctx, colText, w * 0.58), x + 24, midY);

      // Type
      ctx.font = FONT_S;
      ctx.fillStyle = '#5a8a6a';
      ctx.textAlign = 'right';
      ctx.fillText(B.textTrunc(ctx, col.type, w * 0.35), x + w - 5, midY);
    });

    // Border (double if weak entity)
    const borderColor = selected ? '#4361ee' : (hovered ? '#3a9a62' : '#267a56');
    ctx.strokeStyle = borderColor;
    ctx.lineWidth   = selected ? 2 : 1;
    B.roundRect(ctx, x, y, w, h, 4);
    ctx.stroke();

    if (weak) {
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = selected ? 2 : 1;
      B.roundRect(ctx, x + 4, y + 4, w - 8, h - 8, 2);
      ctx.stroke();
    }

    if (selected)   B.drawSelectionGlow(ctx, x, y, w, h, 4);
    if (hovered)    B.drawHoverOutline(ctx, x, y, w, h, 4);
    if (connectMode && hovered) B.drawConnectDots(ctx, x, y, w, h);
  }

  /* ── Render a connection ─────────────────────────────────── */
  function renderConnection(ctx, conn, src, tgt, _allElements, selected) {
    const d       = conn.data ? JSON.parse(conn.data) : {};
    const srcEnd  = d.sourceEnd || { cardinality: 'one',  participation: 'mandatory' };
    const tgtEnd  = d.targetEnd || { cardinality: 'many', participation: 'optional'  };

    const srcH = getHeight(src), tgtH = getHeight(tgt);
    const srcCX = src.x + src.width / 2, srcCY = src.y + srcH / 2;
    const tgtCX = tgt.x + tgt.width / 2, tgtCY = tgt.y + tgtH / 2;

    const sp = B.elementBorderPoint(src, srcH, tgtCX, tgtCY);
    const tp = B.elementBorderPoint(tgt, tgtH, srcCX, srcCY);

    const color = selected ? B.CONN_SEL : B.CONN_COLOR;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth   = selected ? 2 : 1.5;
    ctx.setLineDash([]);

    // Main line
    const TRIM_S = 28, TRIM_T = 28;
    const dx = tp.x - sp.x, dy = tp.y - sp.y;
    const len = Math.hypot(dx, dy);
    if (len < 2) { ctx.restore(); return; }
    const ux = dx / len, uy = dy / len;

    ctx.beginPath();
    ctx.moveTo(sp.x + ux * TRIM_S, sp.y + uy * TRIM_S);
    ctx.lineTo(tp.x - ux * TRIM_T, tp.y - uy * TRIM_T);
    ctx.stroke();

    // Crow's foot symbols at each end
    // Source end: direction from source border going TOWARDS target
    const srcAngle = Math.atan2(tgtCY - srcCY, tgtCX - srcCX);
    B.drawCrowsFoot(ctx, sp.x, sp.y, srcAngle, srcEnd.cardinality, srcEnd.participation);

    // Target end: direction from target border going TOWARDS source
    const tgtAngle = Math.atan2(srcCY - tgtCY, srcCX - tgtCX);
    B.drawCrowsFoot(ctx, tp.x, tp.y, tgtAngle, tgtEnd.cardinality, tgtEnd.participation);

    ctx.restore();
    if (conn.label) B.drawConnLabel(ctx, conn.label, sp.x, sp.y, tp.x, tp.y);
  }

  /* ── Hit-test ────────────────────────────────────────────── */
  function hitTest(el, wx, wy) {
    const h = getHeight(el);
    return wx >= el.x && wx <= el.x + el.width && wy >= el.y && wy <= el.y + h;
  }

  function hitTestConn(conn, src, tgt, wx, wy) {
    const srcH = getHeight(src), tgtH = getHeight(tgt);
    const sp = B.elementBorderPoint(src, srcH, tgt.x + tgt.width/2, tgt.y + tgtH/2);
    const tp = B.elementBorderPoint(tgt, tgtH, src.x + src.width/2, src.y + srcH/2);
    return B.ptSegDist(wx, wy, sp.x, sp.y, tp.x, tp.y) < 8;
  }

  /* ── Cardinality options ─────────────────────────────────── */
  const CARD_OPTIONS = [
    { cardinality: 'one',  participation: 'mandatory', label: 'One (mandatory) —  ||' },
    { cardinality: 'one',  participation: 'optional',  label: 'One (optional)  —  |○' },
    { cardinality: 'many', participation: 'mandatory', label: 'Many (mandatory) — ≺|' },
    { cardinality: 'many', participation: 'optional',  label: 'Many (optional)  — ≺○' },
  ];

  return { getHeight, defaultElement, renderElement, renderConnection, hitTest, hitTestConn, CARD_OPTIONS };
})();
