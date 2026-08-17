/* js/diagrams/sequence-diagram.js — Sequence diagram rendering */
'use strict';

const SeqDiagram = (() => {
  const B = DiagramBase;

  /* ── Layout constants ────────────────────────────────────── */
  const BOX_W     = 130;
  const BOX_H     = 40;
  const BOX_Y     = 40;       // fixed Y for all participant boxes
  const MSG_TOP   = BOX_Y + BOX_H + 20;   // y of first message
  const MSG_GAP   = 50;       // vertical spacing between messages
  const LINE_EXT  = 30;       // how far the lifeline extends below last message
  const ACTOR_R   = 10;       // head radius for actor stick figure
  const SELF_W    = 50;       // horizontal extent of self-message loop
  const FONT_B    = 'bold 12px Segoe UI, sans-serif';
  const FONT      = '11px Segoe UI, sans-serif';
  const FONT_MSG  = '11px Segoe UI, sans-serif';

  /* ── Height calculation ──────────────────────────────────── */
  // All lifelines in a diagram share the same height, determined by the
  // highest message order across ALL connections (not just this lifeline's).
  function getHeight(el, allConnections) {
    if (!allConnections || allConnections.length === 0) return BOX_H + 160;
    let maxOrder = 0;
    allConnections.forEach(c => {
      const d = c.data ? JSON.parse(c.data) : {};
      const order = d.order || 1;
      if (order > maxOrder) maxOrder = order;
    });
    if (maxOrder === 0) return BOX_H + 160;
    return BOX_H + (maxOrder * MSG_GAP) + LINE_EXT + 20;
  }

  /* ── Message Y position ──────────────────────────────────── */
  function msgY(order) {
    return MSG_TOP + (order - 1) * MSG_GAP;
  }

  /* ── Default element factory ─────────────────────────────── */
  function defaultElement() {
    return {
      type: 'lifeline',
      name: 'Participant',
      width: BOX_W,
      data: { isActor: false }
    };
  }

  /* ── Render a single lifeline element ────────────────────── */
  function renderElement(ctx, el, selected, hovered, connectMode, allConnections) {
    const d       = el.data ? JSON.parse(el.data) : {};
    const isActor = d.isActor || false;
    const h       = getHeight(el, allConnections);
    const { x, width: w } = el;
    const cx      = x + w / 2;
    // Always render participant box at fixed BOX_Y
    const boxY    = BOX_Y;

    // ── Participant box
    ctx.fillStyle = '#3a1f5c';
    B.roundRect(ctx, x, boxY, w, BOX_H, 4);
    ctx.fill();
    ctx.fillStyle = '#6230a0';
    ctx.fillRect(x, boxY, w, 3);

    ctx.font = FONT_B;
    ctx.fillStyle = '#e8d8ff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(B.textTrunc(ctx, el.name, w - 10), cx, boxY + BOX_H / 2);

    // Border
    const borderColor = selected ? '#4361ee' : (hovered ? '#7744bb' : '#5a3080');
    ctx.strokeStyle = borderColor;
    ctx.lineWidth   = selected ? 2 : 1;
    B.roundRect(ctx, x, boxY, w, BOX_H, 4);
    ctx.stroke();

    // ── Dashed lifeline
    const lineStartY = boxY + BOX_H;
    const lineEndY   = boxY + h;
    ctx.save();
    ctx.strokeStyle = '#4a3a6a';
    ctx.lineWidth   = 1.5;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(cx, lineStartY);
    ctx.lineTo(cx, lineEndY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    if (selected)   B.drawSelectionGlow(ctx, x, boxY, w, BOX_H, 4);
    if (hovered)    B.drawHoverOutline(ctx, x, boxY, w, BOX_H, 4);
    if (connectMode && hovered) B.drawConnectDots(ctx, x, boxY, w, BOX_H);
  }

  /* ── Render a message connection ─────────────────────────── */
  function renderConnection(ctx, conn, src, tgt, allConnections, selected) {
    const d     = conn.data ? JSON.parse(conn.data) : {};
    const order = d.order || 1;
    const label = conn.label || d.label || '';
    const type  = conn.type;

    const srcCX = src.x + src.width / 2;
    const tgtCX = tgt.x + tgt.width / 2;
    const y     = msgY(order);

    const color = selected ? B.CONN_SEL : B.CONN_COLOR;
    const isSelf = conn.source_id === conn.target_id;

    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle   = color;
    ctx.lineWidth   = selected ? 2 : 1.5;
    ctx.setLineDash(type === 'message_return' ? [6, 4] : []);

    if (isSelf) {
      // Self-call: small box to the right
      const sx = srcCX, sy = y;
      const ex = srcCX + SELF_W, returnY = y + MSG_GAP * 0.6;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(ex, sy);
      ctx.lineTo(ex, returnY);
      ctx.lineTo(sx, returnY);
      ctx.stroke();
      B.drawFilledArrow(ctx, sx, returnY, Math.PI, 8);
      if (label) {
        ctx.setLineDash([]);
        ctx.font = FONT_MSG;
        ctx.fillStyle = '#c8c8e8';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText(label, sx + SELF_W + 5, sy - 2);
      }
    } else {
      ctx.beginPath();
      ctx.moveTo(srcCX, y);
      ctx.lineTo(tgtCX, y);
      ctx.stroke();

      const angle = tgtCX > srcCX ? 0 : Math.PI;
      if (type === 'message_sync') {
        B.drawFilledArrow(ctx, tgtCX, y, angle);
      } else {
        B.drawOpenArrow(ctx, tgtCX, y, angle);
      }

      if (label) {
        ctx.setLineDash([]);
        ctx.font = FONT_MSG;
        ctx.fillStyle = '#c8c8e8';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(label, (srcCX + tgtCX) / 2, y - 3);
      }
    }

    // Sequence number
    ctx.setLineDash([]);
    ctx.font = '10px Segoe UI, sans-serif';
    ctx.fillStyle = '#555577';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const numX = Math.min(srcCX, tgtCX) - 16;
    ctx.fillText(String(order), numX, y);

    ctx.restore();
  }

  /* ── Hit-test ────────────────────────────────────────────── */
  function hitTest(el, wx, wy, allConnections) {
    const h  = getHeight(el, allConnections);
    const cx = el.x + el.width / 2;
    // Box area
    if (wx >= el.x && wx <= el.x + el.width && wy >= BOX_Y && wy <= BOX_Y + BOX_H) return true;
    // Lifeline (within 8px of centre line)
    if (Math.abs(wx - cx) < 8 && wy >= BOX_Y + BOX_H && wy <= BOX_Y + h) return true;
    return false;
  }

  function hitTestConn(conn, src, tgt, wx, wy) {
    const d     = conn.data ? JSON.parse(conn.data) : {};
    const order = d.order || 1;
    const y     = msgY(order);
    const srcCX = src.x + src.width / 2;
    const tgtCX = tgt.x + tgt.width / 2;
    if (Math.abs(wy - y) > 8) return false;
    const minX  = Math.min(srcCX, tgtCX) - 8;
    const maxX  = Math.max(srcCX, tgtCX) + 8;
    return wx >= minX && wx <= maxX;
  }

  /* ── Connection types ────────────────────────────────────── */
  const MESSAGE_TYPES = [
    { value: 'message_sync',   label: 'Synchronous call',  hint: '──────►' },
    { value: 'message_async',  label: 'Asynchronous call', hint: '──────>' },
    { value: 'message_return', label: 'Return',            hint: '- - - ->' },
  ];

  return { getHeight, msgY, defaultElement, renderElement, renderConnection, hitTest, hitTestConn, MESSAGE_TYPES, BOX_Y, BOX_H };
})();
