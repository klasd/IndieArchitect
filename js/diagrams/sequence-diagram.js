/* js/diagrams/sequence-diagram.js — Sequence diagram rendering */
'use strict';

const SeqDiagram = (() => {
  const B = DiagramBase;

  /* ── Layout constants ────────────────────────────────────── */
  const BOX_W   = 130;
  const BOX_H   = 40;    // height of participant rectangle
  const BOX_Y   = 40;    // fixed Y for all participant tops

  // Actor stick-figure dimensions (drawn from BOX_Y downward)
  const A_R    = 12;   // head radius
  const A_BODY = 22;   // body line length
  const A_ARMY = 10;   // arm y-offset from body start
  const A_ARMW = 16;   // arm half-width
  const A_LEGH = 15;   // leg vertical drop
  const A_LEGW = 13;   // leg horizontal spread
  // Total figure height: head(24) + body(22) + legs(15) + name(16) = 77
  const ACTOR_H = A_R * 2 + A_BODY + A_LEGH + 19;  // ≈ 78

  // MSG_TOP must clear both box participants (BOX_Y + BOX_H = 80) and
  // actor participants (BOX_Y + ACTOR_H ≈ 118).  Use the taller one + gap.
  const MSG_TOP  = BOX_Y + ACTOR_H + 12;  // ≈ 130
  const MSG_GAP  = 50;
  const LINE_EXT = 30;
  const SELF_W   = 50;

  const FONT_B   = 'bold 12px Segoe UI, sans-serif';
  const FONT_MSG = '11px Segoe UI, sans-serif';

  /* ── Height calculation ──────────────────────────────────── */
  // All lifelines share the same height (tallest message order in the diagram).
  function getHeight(el, allConnections) {
    if (!allConnections || allConnections.length === 0) return ACTOR_H + 160;
    let maxOrder = 0;
    allConnections.forEach(c => {
      const d = c.data ? JSON.parse(c.data) : {};
      const order = d.order || 1;
      if (order > maxOrder) maxOrder = order;
    });
    if (maxOrder === 0) return ACTOR_H + 160;
    return ACTOR_H + (maxOrder * MSG_GAP) + LINE_EXT + 20;
  }

  /* ── Message Y position ──────────────────────────────────── */
  function msgY(order) {
    return MSG_TOP + (order - 1) * MSG_GAP;
  }

  /* ── Default element factory ─────────────────────────────── */
  function defaultElement() {
    return {
      type:  'lifeline',
      name:  'Participant',
      width: BOX_W,
      data:  { isActor: false }
    };
  }

  /* ── Render a single lifeline element ────────────────────── */
  function renderElement(ctx, el, selected, hovered, connectMode, allConnections) {
    const d       = el.data ? JSON.parse(el.data) : {};
    const isActor = !!d.isActor;
    const h       = getHeight(el, allConnections);
    const { x, width: w } = el;
    const cx      = x + w / 2;
    const figH    = isActor ? ACTOR_H : BOX_H;

    if (isActor) {
      _renderActor(ctx, el, cx, w, selected, hovered);
    } else {
      _renderBox(ctx, el, cx, w, selected, hovered);
    }

    // ── Dashed lifeline (starts below figure)
    const lineStartY = BOX_Y + figH;
    const lineEndY   = BOX_Y + h;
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

    if (connectMode && hovered) B.drawConnectDots(ctx, x, BOX_Y, w, figH);
  }

  /* ── Participant rectangle ───────────────────────────────── */
  function _renderBox(ctx, el, cx, w, selected, hovered) {
    const y = BOX_Y;
    ctx.fillStyle = '#3a1f5c';
    B.roundRect(ctx, el.x, y, w, BOX_H, 4);
    ctx.fill();
    // accent bar
    ctx.fillStyle = '#6230a0';
    ctx.fillRect(el.x, y, w, 3);
    // name
    ctx.font = FONT_B;
    ctx.fillStyle = '#e8d8ff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(B.textTrunc(ctx, el.name, w - 10), cx, y + BOX_H / 2);
    // border
    const bc = selected ? '#4361ee' : (hovered ? '#7744bb' : '#5a3080');
    ctx.strokeStyle = bc;
    ctx.lineWidth   = selected ? 2 : 1;
    B.roundRect(ctx, el.x, y, w, BOX_H, 4);
    ctx.stroke();
    if (selected) B.drawSelectionGlow(ctx, el.x, y, w, BOX_H, 4);
    if (hovered)  B.drawHoverOutline(ctx, el.x, y, w, BOX_H, 4);
  }

  /* ── Actor stick figure ──────────────────────────────────── */
  function _renderActor(ctx, el, cx, w, selected, hovered) {
    const topY    = BOX_Y;
    const headCY  = topY + A_R;
    const bodyTop = topY + A_R * 2;
    const bodyBot = bodyTop + A_BODY;
    const feetY   = bodyBot + A_LEGH;
    const nameY   = feetY + 4;

    const lineColor = selected ? '#4361ee' : (hovered ? '#c090ff' : '#9060d0');

    ctx.save();
    ctx.strokeStyle = lineColor;
    ctx.lineWidth   = selected ? 2.2 : 1.8;
    ctx.lineCap     = 'round';

    // Head (filled circle)
    ctx.beginPath();
    ctx.arc(cx, headCY, A_R, 0, Math.PI * 2);
    ctx.fillStyle = '#3a1f5c';
    ctx.fill();
    ctx.stroke();

    // Body
    ctx.beginPath();
    ctx.moveTo(cx, bodyTop);
    ctx.lineTo(cx, bodyBot);
    ctx.stroke();

    // Arms
    ctx.beginPath();
    ctx.moveTo(cx - A_ARMW, bodyTop + A_ARMY);
    ctx.lineTo(cx + A_ARMW, bodyTop + A_ARMY);
    ctx.stroke();

    // Left leg
    ctx.beginPath();
    ctx.moveTo(cx, bodyBot);
    ctx.lineTo(cx - A_LEGW, feetY);
    ctx.stroke();

    // Right leg
    ctx.beginPath();
    ctx.moveTo(cx, bodyBot);
    ctx.lineTo(cx + A_LEGW, feetY);
    ctx.stroke();

    // Name below figure
    ctx.font = FONT_B;
    ctx.fillStyle = '#e8d8ff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(B.textTrunc(ctx, el.name, w - 4), cx, nameY);

    ctx.restore();

    // Selection / hover overlays centred on the figure
    const gx = cx - A_ARMW - 4, gw = (A_ARMW + 4) * 2;
    if (selected) B.drawSelectionGlow(ctx, gx, topY - 3, gw, ACTOR_H, 3);
    if (hovered)  B.drawHoverOutline(ctx, gx, topY - 3, gw, ACTOR_H, 3);
  }

  /* ── Render a message connection ─────────────────────────── */
  function renderConnection(ctx, conn, src, tgt, allConnections, selected) {
    const d     = conn.data ? JSON.parse(conn.data) : {};
    const order = d.order || 1;
    const label = conn.label || d.label || '';
    const type  = conn.type;

    const srcCX  = src.x + src.width / 2;
    const tgtCX  = tgt.x + tgt.width / 2;
    const y      = msgY(order);
    const color  = selected ? B.CONN_SEL : B.CONN_COLOR;
    const isSelf = conn.source_id === conn.target_id;

    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle   = color;
    ctx.lineWidth   = selected ? 2 : 1.5;
    ctx.setLineDash(type === 'message_return' ? [6, 4] : []);

    if (isSelf) {
      const ex = srcCX + SELF_W, returnY = y + MSG_GAP * 0.6;
      ctx.beginPath();
      ctx.moveTo(srcCX, y);
      ctx.lineTo(ex, y);
      ctx.lineTo(ex, returnY);
      ctx.lineTo(srcCX, returnY);
      ctx.stroke();
      B.drawFilledArrow(ctx, srcCX, returnY, Math.PI, 8);
      if (label) {
        ctx.setLineDash([]);
        ctx.font = FONT_MSG;
        ctx.fillStyle = '#c8c8e8';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText(label, srcCX + SELF_W + 5, y - 2);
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
    ctx.fillText(String(order), Math.min(srcCX, tgtCX) - 16, y);

    ctx.restore();
  }

  /* ── Hit-test ────────────────────────────────────────────── */
  function hitTest(el, wx, wy, allConnections) {
    const d       = el.data ? JSON.parse(el.data) : {};
    const isActor = !!d.isActor;
    const figH    = isActor ? ACTOR_H : BOX_H;
    const h       = getHeight(el, allConnections);
    const cx      = el.x + el.width / 2;
    // Figure / box area
    if (wx >= el.x && wx <= el.x + el.width && wy >= BOX_Y && wy <= BOX_Y + figH) return true;
    // Lifeline centre ±8 px
    if (Math.abs(wx - cx) < 8 && wy > BOX_Y + figH && wy <= BOX_Y + h) return true;
    return false;
  }

  function hitTestConn(conn, src, tgt, wx, wy) {
    const d     = conn.data ? JSON.parse(conn.data) : {};
    const order = d.order || 1;
    const y     = msgY(order);
    const srcCX = src.x + src.width / 2;
    const tgtCX = tgt.x + tgt.width / 2;
    if (Math.abs(wy - y) > 8) return false;
    return wx >= Math.min(srcCX, tgtCX) - 8 && wx <= Math.max(srcCX, tgtCX) + 8;
  }

  /* ── Connection types ────────────────────────────────────── */
  const MESSAGE_TYPES = [
    { value: 'message_sync',   label: 'Synchronous call',  hint: '──────►' },
    { value: 'message_async',  label: 'Asynchronous call', hint: '──────>' },
    { value: 'message_return', label: 'Return',            hint: '- - - ->' },
  ];

  return {
    getHeight, msgY, defaultElement,
    renderElement, renderConnection,
    hitTest, hitTestConn,
    MESSAGE_TYPES,
    BOX_Y, BOX_H, ACTOR_H
  };
})();
