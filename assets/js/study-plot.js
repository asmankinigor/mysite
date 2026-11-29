/* MathVizor Study — интерактивный график: сетка, оси, серии, асимптоты,
   маркеры, подсказки, перемещение и масштабирование. */
(function (NS) {
  "use strict";

  var C = NS.core;
  var W = 760, H = 460, L = 56, R = 20, T = 20, B = 46;
  var IW = W - L - R, IH = H - T - B;

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  function niceStep(span, target) {
    var raw = span / Math.max(1, target);
    var mag = Math.pow(10, Math.floor(Math.log10(raw)));
    var norm = raw / mag;
    var step = norm <= 1 ? 1 : (norm <= 2 ? 2 : (norm <= 5 ? 5 : 10));
    return step * mag;
  }

  function decimalsFor(step) {
    if (step >= 1) return 0;
    return Math.min(6, Math.max(0, Math.ceil(-Math.log10(step)) + 1));
  }

  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function makeMapper(b) {
    var sx = IW / (b.xMax - b.xMin);
    var sy = IH / (b.yMax - b.yMin);
    return {
      x: function (x) { return L + (x - b.xMin) * sx; },
      y: function (y) { return T + (b.yMax - y) * sy; },
      sx: sx, sy: sy
    };
  }

  function gridAndAxes(b, m) {
    var out = [];
    var stepX = niceStep(b.xMax - b.xMin, 8);
    var stepY = niceStep(b.yMax - b.yMin, 6);
    var dx = decimalsFor(stepX), dy = decimalsFor(stepY);
    var x0 = Math.ceil(b.xMin / stepX) * stepX;
    var y0 = Math.ceil(b.yMin / stepY) * stepY;
    var x, y, px, py;

    for (x = x0; x <= b.xMax + stepX * 1e-6; x += stepX) {
      px = m.x(x);
      out.push('<line x1="' + px.toFixed(1) + '" y1="' + T + '" x2="' + px.toFixed(1) + '" y2="' + (T + IH) + '" stroke="#eef2f7" stroke-width="1"/>');
    }
    for (y = y0; y <= b.yMax + stepY * 1e-6; y += stepY) {
      py = m.y(y);
      out.push('<line x1="' + L + '" y1="' + py.toFixed(1) + '" x2="' + (L + IW) + '" y2="' + py.toFixed(1) + '" stroke="#eef2f7" stroke-width="1"/>');
    }

    var yZero = b.yMin <= 0 && b.yMax >= 0 ? m.y(0) : T + IH;
    var xZero = b.xMin <= 0 && b.xMax >= 0 ? m.x(0) : L;

    out.push('<line x1="' + L + '" y1="' + yZero.toFixed(1) + '" x2="' + (L + IW + 10) + '" y2="' + yZero.toFixed(1) + '" stroke="#334155" stroke-width="1.4"/>');
    out.push('<line x1="' + xZero.toFixed(1) + '" y1="' + (T + IH) + '" x2="' + xZero.toFixed(1) + '" y2="' + (T - 10) + '" stroke="#334155" stroke-width="1.4"/>');
    out.push('<path d="M' + (L + IW + 10) + ' ' + yZero.toFixed(1) + ' l-8 -4 v8 z" fill="#334155"/>');
    out.push('<path d="M' + xZero.toFixed(1) + ' ' + (T - 10) + ' l-4 8 h8 z" fill="#334155"/>');
    out.push('<text x="' + (L + IW + 2) + '" y="' + (yZero - 8).toFixed(1) + '" font-size="13" fill="#334155">x</text>');
    out.push('<text x="' + (xZero + 8).toFixed(1) + '" y="' + (T + 2) + '" font-size="13" fill="#334155">y</text>');

    for (x = x0; x <= b.xMax + stepX * 1e-6; x += stepX) {
      if (Math.abs(x) < stepX * 1e-6) continue;
      px = m.x(x);
      out.push('<line x1="' + px.toFixed(1) + '" y1="' + (yZero - 3).toFixed(1) + '" x2="' + px.toFixed(1) + '" y2="' + (yZero + 3).toFixed(1) + '" stroke="#334155"/>');
      out.push('<text x="' + px.toFixed(1) + '" y="' + (Math.min(yZero + 16, T + IH + 14)).toFixed(1) + '" font-size="11" text-anchor="middle" fill="#475569">' + C.fmt(x, dx) + '</text>');
    }
    for (y = y0; y <= b.yMax + stepY * 1e-6; y += stepY) {
      if (Math.abs(y) < stepY * 1e-6) continue;
      py = m.y(y);
      out.push('<line x1="' + (xZero - 3).toFixed(1) + '" y1="' + py.toFixed(1) + '" x2="' + (xZero + 3).toFixed(1) + '" y2="' + py.toFixed(1) + '" stroke="#334155"/>');
      out.push('<text x="' + (xZero - 7).toFixed(1) + '" y="' + (py + 4).toFixed(1) + '" font-size="11" text-anchor="end" fill="#475569">' + C.fmt(y, dy) + '</text>');
    }
    if (b.xMin <= 0 && b.xMax >= 0 && b.yMin <= 0 && b.yMax >= 0) {
      out.push('<text x="' + (m.x(0) - 7).toFixed(1) + '" y="' + (m.y(0) + 15).toFixed(1) + '" font-size="12" text-anchor="end" fill="#334155">O</text>');
    }
    return out.join("");
  }

  function seriesPath(series, b, m) {
    var out = [], yPad = (b.yMax - b.yMin) * 3;
    series.forEach(function (s) {
      var d = "", pen = false;
      s.points.forEach(function (pt) {
        if (pt.y === null || !isFinite(pt.y)) { pen = false; return; }
        var yy = clamp(pt.y, b.yMin - yPad, b.yMax + yPad);
        var px = m.x(pt.x), py = m.y(yy);
        d += (pen ? "L" : "M") + px.toFixed(2) + " " + py.toFixed(2) + " ";
        pen = true;
      });
      if (d) out.push('<path d="' + d + '" fill="none" stroke="#2563eb" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>');
    });
    return out.join("");
  }

  function asymptotesMarkup(plot, b, m) {
    var out = [];
    (plot.asymptoteLines || []).forEach(function (a) {
      if (a.type === "vertical") {
        var px = m.x(a.x);
        out.push('<line x1="' + px.toFixed(1) + '" y1="' + T + '" x2="' + px.toFixed(1) + '" y2="' + (T + IH) + '" stroke="#b45309" stroke-width="1.4" stroke-dasharray="7 5"/>');
        out.push('<text x="' + (px + 5).toFixed(1) + '" y="' + (T + 14) + '" font-size="11" fill="#b45309">x = ' + C.fmt(a.x, 3) + '</text>');
      } else if (a.type === "horizontal") {
        var py = m.y(a.y);
        if (py < T - 20 || py > T + IH + 20) return;
        out.push('<line x1="' + L + '" y1="' + py.toFixed(1) + '" x2="' + (L + IW) + '" y2="' + py.toFixed(1) + '" stroke="#b45309" stroke-width="1.4" stroke-dasharray="7 5"/>');
        out.push('<text x="' + (L + 5) + '" y="' + (py - 5).toFixed(1) + '" font-size="11" fill="#b45309">y = ' + C.fmt(a.y, 3) + '</text>');
      } else if (a.type === "oblique") {
        var y1 = a.k * b.xMin + a.b, y2 = a.k * b.xMax + a.b;
        out.push('<line x1="' + m.x(b.xMin).toFixed(1) + '" y1="' + m.y(clamp(y1, b.yMin - 1e6, b.yMax + 1e6)).toFixed(1) + '" x2="' + m.x(b.xMax).toFixed(1) + '" y2="' + m.y(clamp(y2, b.yMin - 1e6, b.yMax + 1e6)).toFixed(1) + '" stroke="#b45309" stroke-width="1.4" stroke-dasharray="7 5"/>');
      }
    });
    return out.join("");
  }

  function markersMarkup(plot, b, m) {
    var out = [];
    var colors = { root: "#2563eb", yintercept: "#b45309", max: "#dc2626", min: "#059669", inflection: "#7c3aed" };
    (plot.markers || []).slice(0, 120).forEach(function (mk) {
      if (!C.isFiniteNumber(mk.x) || !C.isFiniteNumber(mk.y)) return;
      if (mk.y < b.yMin || mk.y > b.yMax) return;
      var px = m.x(mk.x), py = m.y(mk.y), color = colors[mk.kind] || "#2563eb";
      var r = mk.kind === "root" || mk.kind === "yintercept" ? 4 : 5;
      out.push('<circle cx="' + px.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="' + r + '" fill="#fff" stroke="' + color + '" stroke-width="2"><title>' +
        esc(mk.label || mk.kind) + ': ' + C.fmtPoint(mk.x, mk.y) + '</title></circle>');
      if (mk.kind === "max" || mk.kind === "min") {
        out.push('<text x="' + (px + 7).toFixed(1) + '" y="' + (py - 7).toFixed(1) + '" font-size="11" fill="' + color + '">' + esc(mk.label) + '</text>');
      }
    });
    return out.join("");
  }

  function sceneMarkup(plot, b, id) {
    var m = makeMapper(b);
    return gridAndAxes(b, m) + asymptotesMarkup(plot, b, m) +
      '<g clip-path="url(#study-clip-' + id + ')">' +
      seriesPath(plot.series, b, m) + markersMarkup(plot, b, m) +
      '</g>';
  }

  function mount(host, plot, options) {
    options = options || {};
    var id = "p" + Math.random().toString(36).slice(2, 9);
    var bounds = {
      xMin: plot.bounds.xMin, xMax: plot.bounds.xMax,
      yMin: plot.bounds.yMin, yMax: plot.bounds.yMax
    };
    host.innerHTML =
      '<svg class="study-plot" viewBox="0 0 ' + W + ' ' + H + '" role="img" tabindex="0" ' +
      'aria-label="График функции ' + esc(options.label || "") + '. Перемещение — перетаскиванием, масштаб — колесом мыши.">' +
      '<defs><clipPath id="study-clip-' + id + '"><rect x="' + L + '" y="' + T + '" width="' + IW + '" height="' + IH + '"/></clipPath></defs>' +
      '<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="#fff"/>' +
      '<g class="study-scene"></g>' +
      '<g class="study-tip" visibility="hidden" pointer-events="none">' +
      '<rect x="0" y="0" width="150" height="38" rx="6" fill="#0f172a" opacity="0.92"/>' +
      '<text x="9" y="16" font-size="11" fill="#e2e8f0"></text>' +
      '<text x="9" y="31" font-size="11" fill="#e2e8f0"></text>' +
      '</g>' +
      '</svg>' +
      '<p class="plot-scale">Окно: x ∈ [' + C.fmt(bounds.xMin, 2) + '; ' + C.fmt(bounds.xMax, 2) + '], y ∈ [' +
      C.fmt(bounds.yMin, 2) + '; ' + C.fmt(bounds.yMax, 2) + ']. Колесо — масштаб, перетаскивание — сдвиг.</p>';

    var svg = host.querySelector("svg");
    var scene = svg.querySelector(".study-scene");
    var tip = svg.querySelector(".study-tip");
    var tipRect = tip.querySelector("rect");
    var tipTexts = tip.querySelectorAll("text");
    var scaleEl = host.querySelector(".plot-scale");

    function draw() {
      scene.innerHTML = sceneMarkup(plot, bounds, id);
      scaleEl.textContent = "Окно: x ∈ [" + C.fmt(bounds.xMin, 2) + "; " + C.fmt(bounds.xMax, 2) + "], y ∈ [" +
        C.fmt(bounds.yMin, 2) + "; " + C.fmt(bounds.yMax, 2) + "]. Колесо — масштаб, перетаскивание — сдвиг.";
    }
    draw();

    function localPoint(ev) {
      var rect = svg.getBoundingClientRect();
      return {
        px: ((ev.clientX - rect.left) / rect.width) * W,
        py: ((ev.clientY - rect.top) / rect.height) * H
      };
    }

    function nearest(lp) {
      var m = makeMapper(bounds), best = null, bestD = 18;
      (plot.series || []).forEach(function (s) {
        s.points.forEach(function (pt) {
          if (pt.y === null || !isFinite(pt.y)) return;
          if (pt.x < bounds.xMin || pt.x > bounds.xMax) return;
          if (pt.y < bounds.yMin || pt.y > bounds.yMax) return;
          var px = m.x(pt.x), py = m.y(pt.y);
          var d = Math.hypot(px - lp.px, py - lp.py);
          if (d < bestD) { bestD = d; best = { x: pt.x, y: pt.y, label: "f(x)" }; }
        });
      });
      (plot.markers || []).forEach(function (mk) {
        if (!C.isFiniteNumber(mk.x) || !C.isFiniteNumber(mk.y)) return;
        if (mk.x < bounds.xMin || mk.x > bounds.xMax || mk.y < bounds.yMin || mk.y > bounds.yMax) return;
        var px = m.x(mk.x), py = m.y(mk.y);
        var d = Math.hypot(px - lp.px, py - lp.py);
        if (d < bestD) { bestD = d; best = { x: mk.x, y: mk.y, label: mk.label || mk.kind }; }
      });
      return best;
    }

    function showTip(point, lp) {
      tipTexts[0].textContent = "x = " + C.fmt(point.x, 5);
      tipTexts[1].textContent = "y = " + C.fmt(point.y, 5) + " · " + point.label;
      var tw = Math.max(tipTexts[0].getComputedTextLength ? 0 : 0, 140);
      var tx = clamp(lp.px + 12, 4, W - 170);
      var ty = clamp(lp.py - 46, 4, H - 46);
      tip.setAttribute("transform", "translate(" + tx + "," + ty + ")");
      tipRect.setAttribute("width", tw);
      tip.setAttribute("visibility", "visible");
    }

    var drag = null;
    svg.addEventListener("pointerdown", function (ev) {
      if (ev.button !== 0) return;
      drag = { clientX: ev.clientX, clientY: ev.clientY, bounds: Object.assign({}, bounds) };
      svg.classList.add("is-dragging");
      try { svg.setPointerCapture(ev.pointerId); } catch (e) { /* noop */ }
      tip.setAttribute("visibility", "hidden");
      ev.preventDefault();
    });
    svg.addEventListener("pointermove", function (ev) {
      var lp = localPoint(ev);
      if (drag) {
        var rect = svg.getBoundingClientRect();
        var dx = ((ev.clientX - drag.clientX) / rect.width) * (drag.bounds.xMax - drag.bounds.xMin);
        var dy = ((ev.clientY - drag.clientY) / rect.height) * (drag.bounds.yMax - drag.bounds.yMin);
        bounds.xMin = drag.bounds.xMin - dx; bounds.xMax = drag.bounds.xMax - dx;
        bounds.yMin = drag.bounds.yMin + dy; bounds.yMax = drag.bounds.yMax + dy;
        draw();
        return;
      }
      var point = nearest(lp);
      if (point) showTip(point, lp);
      else tip.setAttribute("visibility", "hidden");
    });
    function endDrag() {
      drag = null;
      svg.classList.remove("is-dragging");
    }
    svg.addEventListener("pointerup", endDrag);
    svg.addEventListener("pointercancel", endDrag);
    svg.addEventListener("pointerleave", function () { tip.setAttribute("visibility", "hidden"); });

    svg.addEventListener("wheel", function (ev) {
      ev.preventDefault();
      var lp = localPoint(ev);
      var factor = ev.deltaY > 0 ? 1.18 : 1 / 1.18;
      var spanX = bounds.xMax - bounds.xMin, spanY = bounds.yMax - bounds.yMin;
      var nSpanX = clamp(spanX * factor, 1e-5, 1e7);
      var nSpanY = clamp(spanY * factor, 1e-5, 1e7);
      var rx = (lp.px - L) / IW, ry = (H - B - lp.py) / IH;
      rx = clamp(rx, 0, 1); ry = clamp(ry, 0, 1);
      var dataX = bounds.xMin + rx * spanX;
      var dataY = bounds.yMin + ry * spanY;
      bounds.xMin = dataX - rx * nSpanX;
      bounds.xMax = bounds.xMin + nSpanX;
      bounds.yMin = dataY - ry * nSpanY;
      bounds.yMax = bounds.yMin + nSpanY;
      draw();
    }, { passive: false });

    svg.addEventListener("keydown", function (ev) {
      var spanX = bounds.xMax - bounds.xMin, spanY = bounds.yMax - bounds.yMin;
      var moved = false;
      if (ev.key === "ArrowLeft") { bounds.xMin -= spanX * 0.08; bounds.xMax -= spanX * 0.08; moved = true; }
      if (ev.key === "ArrowRight") { bounds.xMin += spanX * 0.08; bounds.xMax += spanX * 0.08; moved = true; }
      if (ev.key === "ArrowUp") { bounds.yMin += spanY * 0.08; bounds.yMax += spanY * 0.08; moved = true; }
      if (ev.key === "ArrowDown") { bounds.yMin -= spanY * 0.08; bounds.yMax -= spanY * 0.08; moved = true; }
      if (ev.key === "+" || ev.key === "=") { zoom(1 / 1.2); moved = true; }
      if (ev.key === "-" || ev.key === "_") { zoom(1.2); moved = true; }
      if (moved) { ev.preventDefault(); draw(); }
      function zoom(factor) {
        var cx = (bounds.xMin + bounds.xMax) / 2, cy = (bounds.yMin + bounds.yMax) / 2;
        var sx = (bounds.xMax - bounds.xMin) * factor / 2, sy = (bounds.yMax - bounds.yMin) * factor / 2;
        bounds.xMin = cx - sx; bounds.xMax = cx + sx;
        bounds.yMin = cy - sy; bounds.yMax = cy + sy;
      }
    });

    return { draw: draw, bounds: bounds };
  }

  NS.plot = { mount: mount };
})(window.MathVizorStudy = window.MathVizorStudy || {});
