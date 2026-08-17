/* js/diagrams/base.js — Shared drawing utilities for all diagram types */
'use strict';

const DiagramBase = (() => {

  /* ── Shared constants ────────────────────────────────────── */
  const CANVAS_BG   = '#0e0e1c';
  const CONN_COLOR  = '#7a7acc';
  const CONN_HOVER  = '#aaaaff';
  const CONN_SEL    = '#4cc9f0';
  const SEL_COLOR   = '#4361ee';
  const SEL_GLOW    = 'rgba(67,97,238,0.35)';

  /* ── Text helpers ────────────────────────────────────────── */
  function textTrunc(ctx, text, maxW) {
    if (text == null) return '';
    const s = String(text);
    if (ctx.measureText(s).width <= maxW) return s;
    let t = s;
    while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
    return t + '…';
  }

  /* ── Rectangle helpers ───────────────────────────────────── */
  function roundRect(ctx, x, y, w, h, r = 4) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.arcTo(x + w, y,     x + w, y + r,     r);
    ctx.lineTo(x + w, y + h - r);
    ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(x + r, y + h);
    ctx.arcTo(x,     y + h, x,     y + h - r, r);
    ctx.lineTo(x,     y + r);
    ctx.arcTo(x,     y,     x + r, y,         r);
    ctx.closePath();
  }

  /* ── Selection glow ──────────────────────────────────────── */
  function drawSelectionGlow(ctx, x, y, w, h, r = 4) {
    ctx.save();
    ctx.shadowColor  = SEL_GLOW;
    ctx.shadowBlur   = 14;
    ctx.strokeStyle  = SEL_COLOR;
    ctx.lineWidth    = 2;
    roundRect(ctx, x - 2, y - 2, w + 4, h + 4, r + 2);
    ctx.stroke();
    ctx.restore();
  }

  /* ── Hover highlight ─────────────────────────────────────── */
  function drawHoverOutline(ctx, x, y, w, h, r = 4) {
    ctx.save();
    ctx.strokeStyle = 'rgba(200,200,255,0.3)';
    ctx.lineWidth   = 1.5;
    roundRect(ctx, x - 1, y - 1, w + 2, h + 2, r + 1);
    ctx.stroke();
    ctx.restore();
  }

  /* ── Connection-point dots (shown in connect mode) ────────── */
  function drawConnectDots(ctx, x, y, w, h) {
    const pts = [
      [x + w / 2, y],
      [x + w,     y + h / 2],
      [x + w / 2, y + h],
      [x,         y + h / 2],
    ];
    pts.forEach(([px, py]) => {
      ctx.beginPath();
      ctx.arc(px, py, 5, 0, Math.PI * 2);
      ctx.fillStyle   = SEL_COLOR;
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth   = 1.5;
      ctx.stroke();
    });
  }

  /* ── Border-intersection point ───────────────────────────── */
  // Returns the point where the line from (cx,cy) to (tx,ty)
  // crosses the axis-aligned rectangle centred at (cx,cy) with
  // half-dimensions (hw, hh).
  function borderPoint(cx, cy, hw, hh, tx, ty) {
    const dx = tx - cx, dy = ty - cy;
    if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) return { x: cx, y: cy };
    const scaleX = hw / Math.abs(dx || 1e-9);
    const scaleY = hh / Math.abs(dy || 1e-9);
    const scale  = Math.min(scaleX, scaleY);
    return { x: cx + dx * scale, y: cy + dy * scale };
  }

  /* Convenience: given an element (x,y,width,calculatedHeight)
     and a target world-point, return the border-intersection. */
  function elementBorderPoint(el, elH, tx, ty) {
    const cx = el.x + el.width / 2;
    const cy = el.y + elH / 2;
    return borderPoint(cx, cy, el.width / 2, elH / 2, tx, ty);
  }

  /* ── Arrow-head helpers ──────────────────────────────────── */
  // angle = direction the arrow POINTS (towards tip)
  function drawFilledArrow(ctx, x, y, angle, size = 11) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-size, -size * 0.4);
    ctx.lineTo(-size,  size * 0.4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawOpenArrow(ctx, x, y, angle, size = 11) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(-size, -size * 0.45);
    ctx.lineTo(0, 0);
    ctx.lineTo(-size,  size * 0.45);
    ctx.stroke();
    ctx.restore();
  }

  function drawHollowTriangle(ctx, x, y, angle, bgColor, size = 13) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-size, -size * 0.5);
    ctx.lineTo(-size,  size * 0.5);
    ctx.closePath();
    ctx.fillStyle   = bgColor;
    ctx.fill();
    ctx.strokeStyle = CONN_COLOR;
    ctx.lineWidth   = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  function drawDiamond(ctx, x, y, angle, filled, size = 10) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-size, -size * 0.5);
    ctx.lineTo(-size * 2, 0);
    ctx.lineTo(-size,  size * 0.5);
    ctx.closePath();
    if (filled) {
      ctx.fill();
    } else {
      ctx.fillStyle = CANVAS_BG;
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  /* ── Crow's-foot notation (ER diagrams) ───────────────────── */
  // bx,by = point on entity border; angle = direction FROM entity OUTWARD
  function drawCrowsFoot(ctx, bx, by, angle, cardinality, participation) {
    const SPREAD  = 9;
    const INNER   = 12;  // close mark position
    const OUTER   = 24;  // far mark position
    const ca = Math.cos(angle), sa = Math.sin(angle);
    const cp = Math.cos(angle + Math.PI / 2), sp = Math.sin(angle + Math.PI / 2);

    ctx.save();
    ctx.lineWidth   = 1.5;
    ctx.strokeStyle = CONN_COLOR;

    if (cardinality === 'many') {
      // Three lines fanning from inner point back to border
      const ix = bx + ca * INNER, iy = by + sa * INNER;
      // Center prong
      ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(ix, iy); ctx.stroke();
      // Upper prong
      ctx.beginPath();
      ctx.moveTo(bx + cp * SPREAD, by + sp * SPREAD);
      ctx.lineTo(ix, iy);
      ctx.stroke();
      // Lower prong
      ctx.beginPath();
      ctx.moveTo(bx - cp * SPREAD, by - sp * SPREAD);
      ctx.lineTo(ix, iy);
      ctx.stroke();
    } else {
      // "One" = single perpendicular bar at inner position
      const ix = bx + ca * INNER, iy = by + sa * INNER;
      ctx.beginPath();
      ctx.moveTo(ix + cp * SPREAD, iy + sp * SPREAD);
      ctx.lineTo(ix - cp * SPREAD, iy - sp * SPREAD);
      ctx.stroke();
    }

    // Outer mark
    if (participation === 'mandatory') {
      // Extra perpendicular bar
      const ox = bx + ca * OUTER, oy = by + sa * OUTER;
      ctx.beginPath();
      ctx.moveTo(ox + cp * SPREAD, oy + sp * SPREAD);
      ctx.lineTo(ox - cp * SPREAD, oy - sp * SPREAD);
      ctx.stroke();
    } else {
      // Circle (optional)
      const ox = bx + ca * OUTER, oy = by + sa * OUTER;
      ctx.beginPath();
      ctx.arc(ox, oy, 5, 0, Math.PI * 2);
      ctx.fillStyle = CANVAS_BG;
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
  }

  /* ── Connection-line line segment ────────────────────────── */
  function drawConnLine(ctx, x1, y1, x2, y2, dashed, color, width = 1.5) {
    ctx.save();
    ctx.strokeStyle = color || CONN_COLOR;
    ctx.lineWidth   = width;
    ctx.setLineDash(dashed ? [6, 4] : []);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();
  }

  /* ── Distance from point to segment ─────────────────────── */
  function ptSegDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) return Math.hypot(px - ax, py - ay);
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  }

  /* ── Label along a connection ────────────────────────────── */
  function drawConnLabel(ctx, label, x1, y1, x2, y2) {
    if (!label) return;
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
    const angle = Math.atan2(y2 - y1, x2 - x1);
    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(angle);
    ctx.font = '11px Segoe UI, sans-serif';
    const w = ctx.measureText(label).width + 8;
    ctx.fillStyle = 'rgba(14,14,28,0.85)';
    ctx.fillRect(-w / 2, -9, w, 14);
    ctx.fillStyle = '#c8c8e8';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 0, 1);
    ctx.restore();
  }

  return {
    CANVAS_BG, CONN_COLOR, CONN_HOVER, CONN_SEL, SEL_COLOR,
    textTrunc, roundRect,
    drawSelectionGlow, drawHoverOutline, drawConnectDots,
    borderPoint, elementBorderPoint,
    drawFilledArrow, drawOpenArrow, drawHollowTriangle, drawDiamond,
    drawCrowsFoot,
    drawConnLine, drawConnLabel,
    ptSegDist
  };
})();
