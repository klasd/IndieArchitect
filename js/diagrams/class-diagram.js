/* js/diagrams/class-diagram.js — Class diagram rendering */
'use strict';

const ClassDiagram = (() => {
  const B = DiagramBase;

  /* ── Layout constants ────────────────────────────────────── */
  const HDR_H   = 36;   // name section height (no stereotype)
  const STR_H   = 46;   // name section height (with stereotype)
  const ROW_H   = 18;   // height per attribute / method row
  const MIN_SEC = 1;    // minimum rows shown per section (attrs / methods)
  const PAD_V   = 5;    // top-padding inside sections
  const DEF_W   = 180;
  const FONT    = '12px Segoe UI, sans-serif';
  const FONT_B  = 'bold 12px Segoe UI, sans-serif';
  const FONT_I  = 'italic bold 12px Segoe UI, sans-serif';

  const VIS = { public: '+', private: '−', protected: '#', package: '~', '+': '+', '-': '−', '#': '#', '~': '~' };

  /* ── Height calculation ──────────────────────────────────── */
  function getHeight(el) {
    const d    = el.data ? JSON.parse(el.data) : {};
    const stOk = d.stereotype || el.type === 'interface';
    const hdr  = stOk ? STR_H : HDR_H;
    const attrs = d.attributes || [];
    const meths = d.methods    || [];
    const attrH = (Math.max(MIN_SEC, attrs.length) * ROW_H) + PAD_V * 2;
    const methH = (Math.max(MIN_SEC, meths.length) * ROW_H) + PAD_V * 2;
    return hdr + attrH + methH;
  }

  /* ── Default element factory ─────────────────────────────── */
  function defaultElement(type) {
    const isIface = type === 'interface';
    return {
      type,
      name: isIface ? 'NewInterface' : 'NewClass',
      width: DEF_W,
      data: {
        stereotype:  isIface ? 'interface' : (type === 'abstract' ? 'abstract' : ''),
        isAbstract:  type === 'abstract',
        attributes:  [{ visibility: '+', name: 'attribute', type: 'String' }],
        methods:     [{ visibility: '+', name: 'method',    params: '', returnType: 'void' }]
      }
    };
  }

  /* ── Render a single element ─────────────────────────────── */
  function renderElement(ctx, el, selected, hovered, connectMode) {
    const d     = el.data ? JSON.parse(el.data) : {};
    const attrs = d.attributes || [];
    const meths = d.methods    || [];
    const isIface    = el.type === 'interface' || d.stereotype === 'interface';
    const isAbstract = el.type === 'abstract'  || d.isAbstract;
    const stStr      = d.stereotype || (isIface ? 'interface' : '');

    const h     = getHeight(el);
    const { x, y, width: w } = el;
    const stOk  = !!stStr;
    const hdrH  = stOk ? STR_H : HDR_H;

    const attrCount = Math.max(MIN_SEC, attrs.length);
    const methCount = Math.max(MIN_SEC, meths.length);
    const attrSecH  = attrCount * ROW_H + PAD_V * 2;

    // ── Header background
    ctx.fillStyle = '#1d3a60';
    B.roundRect(ctx, x, y, w, hdrH, 4);
    ctx.fill();

    // Header accent bar (top)
    ctx.fillStyle = '#2a5d99';
    ctx.fillRect(x, y, w, 3);

    // Stereotype label
    if (stStr) {
      ctx.font = '10px Segoe UI, sans-serif';
      ctx.fillStyle = '#7ab8e8';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(`«${stStr}»`, x + w / 2, y + 6);
    }

    // Class name
    ctx.font = isAbstract ? FONT_I : FONT_B;
    ctx.fillStyle = '#e8f0ff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const nameY = stOk ? y + hdrH - 13 : y + hdrH / 2;
    ctx.fillText(B.textTrunc(ctx, el.name, w - 10), x + w / 2, nameY);

    // ── Attributes section
    const attrY = y + hdrH;
    ctx.fillStyle = '#111e30';
    ctx.fillRect(x, attrY, w, attrSecH);
    ctx.strokeStyle = '#2d4d72';
    ctx.lineWidth = 0.5;
    ctx.beginPath(); ctx.moveTo(x, attrY); ctx.lineTo(x + w, attrY); ctx.stroke();

    ctx.font = '11px Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    attrs.forEach((a, i) => {
      const vis  = VIS[a.visibility] || '+';
      const text = `${vis} ${a.name}: ${a.type}`;
      ctx.fillStyle = '#b8cce4';
      ctx.fillText(B.textTrunc(ctx, text, w - 12), x + 6, attrY + PAD_V + i * ROW_H + ROW_H / 2);
    });

    // ── Methods section
    const methY = attrY + attrSecH;
    ctx.fillStyle = '#0d1825';
    ctx.fillRect(x, methY, w, methCount * ROW_H + PAD_V * 2);
    ctx.strokeStyle = '#2d4d72';
    ctx.beginPath(); ctx.moveTo(x, methY); ctx.lineTo(x + w, methY); ctx.stroke();

    ctx.font = '11px Consolas, monospace';
    meths.forEach((m, i) => {
      const vis  = VIS[m.visibility] || '+';
      const text = `${vis} ${m.name}(${m.params || ''}): ${m.returnType || 'void'}`;
      ctx.fillStyle = '#a0c4e0';
      ctx.fillText(B.textTrunc(ctx, text, w - 12), x + 6, methY + PAD_V + i * ROW_H + ROW_H / 2);
    });

    // ── Border
    ctx.strokeStyle = selected ? '#4361ee' : (hovered ? '#5577bb' : '#2d4d72');
    ctx.lineWidth   = selected ? 2 : 1;
    B.roundRect(ctx, x, y, w, h, 4);
    ctx.stroke();

    if (selected)   B.drawSelectionGlow(ctx, x, y, w, h, 4);
    if (hovered)    B.drawHoverOutline(ctx, x, y, w, h, 4);
    if (connectMode && hovered) B.drawConnectDots(ctx, x, y, w, h);
  }

  /* ── Render a connection ─────────────────────────────────── */
  function renderConnection(ctx, conn, src, tgt, allElements, selected) {
    const srcH = getHeight(src);
    const tgtH = getHeight(tgt);
    const srcCX = src.x + src.width / 2, srcCY = src.y + srcH / 2;
    const tgtCX = tgt.x + tgt.width / 2, tgtCY = tgt.y + tgtH / 2;

    const sp = B.elementBorderPoint(src, srcH, tgtCX, tgtCY);
    const tp = B.elementBorderPoint(tgt, tgtH, srcCX, srcCY);

    const color  = selected ? B.CONN_SEL : B.CONN_COLOR;
    const angle  = Math.atan2(tp.y - sp.y, tp.x - sp.x);
    const revAng = angle + Math.PI;

    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle   = color;
    ctx.lineWidth   = selected ? 2 : 1.5;

    const dashed = conn.type === 'dependency' || conn.type === 'realization';
    ctx.setLineDash(dashed ? [6, 4] : []);

    // Line (shorten near endpoints to leave room for decorations)
    const TRIM = decorationSize(conn.type);
    const dx = tp.x - sp.x, dy = tp.y - sp.y;
    const len = Math.hypot(dx, dy);
    if (len < 2) { ctx.restore(); return; }
    const ux = dx / len, uy = dy / len;

    const lx1 = sp.x + ux * TRIM.src;
    const ly1 = sp.y + uy * TRIM.src;
    const lx2 = tp.x - ux * TRIM.tgt;
    const ly2 = tp.y - uy * TRIM.tgt;

    ctx.beginPath();
    ctx.moveTo(lx1, ly1);
    ctx.lineTo(lx2, ly2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Source decoration
    switch (conn.type) {
      case 'composition': B.drawDiamond(ctx, sp.x, sp.y, revAng, true);  break;
      case 'aggregation': B.drawDiamond(ctx, sp.x, sp.y, revAng, false); break;
    }

    // Target decoration
    switch (conn.type) {
      case 'association':  B.drawFilledArrow(ctx,   tp.x, tp.y, angle); break;
      case 'dependency':   B.drawOpenArrow(ctx,     tp.x, tp.y, angle); break;
      case 'inheritance':  B.drawHollowTriangle(ctx, tp.x, tp.y, angle, DiagramBase.CANVAS_BG); break;
      case 'realization':  B.drawHollowTriangle(ctx, tp.x, tp.y, angle, DiagramBase.CANVAS_BG); break;
      case 'composition':  B.drawFilledArrow(ctx,   tp.x, tp.y, angle); break;
      case 'aggregation':  B.drawFilledArrow(ctx,   tp.x, tp.y, angle); break;
    }

    ctx.restore();
    B.drawConnLabel(ctx, conn.label, sp.x, sp.y, tp.x, tp.y);
  }

  function decorationSize(type) {
    switch (type) {
      case 'composition': return { src: 22, tgt: 11 };
      case 'aggregation': return { src: 22, tgt: 11 };
      case 'inheritance': return { src: 0,  tgt: 13 };
      case 'realization': return { src: 0,  tgt: 13 };
      default:            return { src: 0,  tgt: 11 };
    }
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

  /* ── Connection types ────────────────────────────────────── */
  const CONNECTION_TYPES = [
    { value: 'association',  label: 'Association',  hint: '──────►'   },
    { value: 'dependency',   label: 'Dependency',   hint: '- - - -►'  },
    { value: 'inheritance',  label: 'Inheritance',  hint: '──────▷'   },
    { value: 'realization',  label: 'Realization',  hint: '- - - -▷'  },
    { value: 'composition',  label: 'Composition',  hint: '◆──────►'  },
    { value: 'aggregation',  label: 'Aggregation',  hint: '◇──────►'  },
  ];

  return { getHeight, defaultElement, renderElement, renderConnection, hitTest, hitTestConn, CONNECTION_TYPES };
})();
