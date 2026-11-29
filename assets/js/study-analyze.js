/* MathVizor Study — этапы S7–S11: монотонность, экстремумы, выпуклость,
   перегибы, асимптоты, данные графика, max/min на отрезке. */
(function (NS) {
  "use strict";

  var C = NS.core;
  var S = NS.stages1;

  function finiteParts(ctx) {
    var expanded = {
      xMin: ctx.window.xMin - 2 * (ctx.window.xMax - ctx.window.xMin),
      xMax: ctx.window.xMax + 2 * (ctx.window.xMax - ctx.window.xMin)
    };
    return C.finiteDomainParts(ctx.domain, expanded);
  }

  function derivativeAt(ctx, x) {
    var v = ctx.d1fn(x);
    if (C.isFiniteNumber(v)) return v;
    var h = 1e-5 * Math.max(1, Math.abs(x));
    var a = ctx.fn(x + h), b = ctx.fn(x - h);
    if (!C.isFiniteNumber(a) || !C.isFiniteNumber(b)) return NaN;
    return (a - b) / (2 * h);
  }

  function secondAt(ctx, x) {
    var v = ctx.d2fn(x);
    if (C.isFiniteNumber(v)) return v;
    return C.secondDifference(ctx.fn, x);
  }

  /* Знак на промежутке: берём точку с наибольшим |значением| среди проб,
     включая точки у самых концов. Это устойчивее средней точки, когда
     функция почти постоянна на большей части длинного промежутка. */
  function probeSign(fnAt, a, b, threshold) {
    var fractions = [1e-4, 0.001, 0.01, 0.05, 0.15, 0.3, 0.5, 0.7, 0.85, 0.95, 0.99, 0.999, 1 - 1e-4];
    var best = 0, bestAbs = -1;
    for (var i = 0; i < fractions.length; i++) {
      var x = a + (b - a) * fractions[i];
      var v = fnAt(x);
      if (!C.isFiniteNumber(v)) continue;
      if (Math.abs(v) > bestAbs) { bestAbs = Math.abs(v); best = v; }
    }
    if (bestAbs < 0) return null;
    if (best > threshold) return 1;
    if (best < -threshold) return -1;
    return 0;
  }

  /* ---------- S7. Монотонность и экстремумы ---------- */

  function stageS7(ctx) {
    var rec = S.newStage("S7", "Интервалы монотонности и экстремумы", "symbolic/numeric derivative + sign analysis", {
      derivative: ctx.d1Text, domain: ctx.domain.text
    });
    var domain = ctx.domain, parts = finiteParts(ctx);
    var perPart = Math.max(180, Math.floor((ctx.params.gridSize || 2000) / Math.max(1, parts.length)));
    var critical = [];
    var scale = 0;

    parts.forEach(function (p) {
      var step = (p.to - p.from) / Math.max(20, perPart);
      for (var i = 0; i <= 20; i++) {
        var v = derivativeAt(ctx, p.from + step * i);
        if (C.isFiniteNumber(v)) scale = Math.max(scale, Math.abs(v));
      }
    });
    var threshold = Math.max(1e-12, 1e-9 * scale);
    var signTol = ctx.d1mode === "symbolic" ? 0 : Math.max(1e-9, 1e-7 * scale);

    parts.forEach(function (p) {
      C.findRoots(ctx.d1fn, p.from, p.to, {
        samples: perPart,
        limit: 80,
        tangent: true,
        tangentTol: Math.max(1e-12, 1e-7 * scale)
      }).forEach(function (r) {
        if (!C.domainContains(domain, r, 1e-6)) return;
        if (critical.some(function (q) { return Math.abs(q - r) < 1e-6 * Math.max(1, Math.abs(r)); })) return;
        critical.push(r);
      });
    });

    var extrema = [], flatTangents = [];
    critical.sort(function (a, b) { return a - b; });
    critical.forEach(function (r) {
      var h = 1e-5 * Math.max(1, Math.abs(r));
      var left = derivativeAt(ctx, r - h);
      var right = derivativeAt(ctx, r + h);
      if (!C.isFiniteNumber(left) || !C.isFiniteNumber(right)) return;
      var sl = C.signOf(left, signTol), sr = C.signOf(right, signTol);
      var y = ctx.fn(r);
      if (!C.isFiniteNumber(y)) return;
      if (sl > 0 && sr < 0) extrema.push({ x: r, y: y, type: "max" });
      else if (sl < 0 && sr > 0) extrema.push({ x: r, y: y, type: "min" });
      else flatTangents.push({ x: r, y: y, type: "none" });
    });

    if (extrema.length > 60) extrema = extrema.slice(0, 60);

    var cuts = critical.concat(domain.excludedPoints || []);
    var mono = [];
    parts.forEach(function (p) {
      var inner = cuts.filter(function (c) { return c > p.from + 1e-9 && c < p.to - 1e-9; });
      inner.push(p.from, p.to);
      inner.sort(function (a, b) { return a - b; });
      for (var i = 0; i < inner.length - 1; i++) {
        var a = inner[i], b = inner[i + 1];
        if (b - a < 1e-8) continue;
        var sign = probeSign(function (x) { return derivativeAt(ctx, x); }, a, b, signTol);
        if (sign === null) continue;
        var direction = sign > 0 ? "increasing" : (sign < 0 ? "decreasing" : "constant");
        var prev = mono[mono.length - 1];
        var touchesExcluded = (domain.excludedPoints || []).some(function (c) {
          return Math.abs(c - a) < 1e-7 * Math.max(1, Math.abs(a));
        });
        if (prev && !touchesExcluded && prev.direction === direction && Math.abs(prev.to - a) < 1e-8) prev.to = b;
        else mono.push({ from: a, to: b, direction: direction });
      }
    });
    if (mono.length > 80) mono = mono.slice(0, 80);

    rec.output = {
      monotonicity: mono,
      extrema: extrema,
      horizontalTangents: flatTangents,
      criticalPoints: critical,
      derivative: ctx.d1Text,
      derivativeMode: ctx.d1mode
    };
    rec.confidence = ctx.d1mode === "symbolic" ? "exact" : "numeric";

    S.addStep(rec,
      "Производная",
      "Знак первой производной показывает, возрастает функция или убывает.",
      "f′(x) = " + ctx.d1Text,
      ctx.d1mode === "symbolic" ? "производная найдена символьно и проверена численно" : "использована численная производная",
      "f′(x) = " + ctx.d1Text);
    S.addStep(rec,
      "Критические точки",
      "Это точки, где f′(x) = 0 или производная не существует, но функция определена.",
      "f′(x) = 0",
      critical.length ? critical.slice(0, 10).map(function (x) { return "x = " + C.fmt(x, 5); }).join(", ") + (critical.length > 10 ? " …" : "") : "корней производной нет",
      "найдено критических точек: " + critical.length);

    if (extrema.length) {
      S.addStep(rec,
        "Классификация экстремумов",
        "Смена знака производной с + на − даёт максимум, с − на + даёт минимум.",
        "f′: + → − (max); − → + (min)",
        extrema.slice(0, 8).map(function (e) {
          return C.fmtPoint(e.x, e.y) + " — " + (e.type === "max" ? "максимум" : "минимум");
        }).join("; ") + (extrema.length > 8 ? " …" : ""),
        "экстремумов: " + extrema.length);
    } else {
      S.addStep(rec,
        "Экстремумы",
        "Ни в одной критической точке знак производной не меняется нужным образом.",
        "f′ не меняет знак",
        "критических точек: " + critical.length,
        "экстремумов нет");
    }
    if (mono.length) {
      S.addStep(rec,
        "Интервалы монотонности",
        "На промежутках между критическими точками знак производной постоянен.",
        "f′(x) > 0 — возрастает; f′(x) < 0 — убывает",
        mono.slice(0, 8).map(function (m) {
          return C.fmtInterval(m.from, m.to, true, true) + " — " + (m.direction === "increasing" ? "возрастает" : (m.direction === "decreasing" ? "убывает" : "постоянна"));
        }).join("; ") + (mono.length > 8 ? " …" : ""),
        "промежутков: " + mono.length);
    }
    return S.finish(rec);
  }

  /* ---------- S8. Выпуклость и точки перегиба ---------- */

  function stageS8(ctx) {
    var rec = S.newStage("S8", "Интервалы выпуклости и точки перегиба", "second derivative + sign change", {
      secondDerivative: ctx.d2Text
    });
    var domain = ctx.domain, parts = finiteParts(ctx);
    var perPart = Math.max(160, Math.floor((ctx.params.gridSize || 2000) / Math.max(1, parts.length)));
    var roots = [];
    var scale = 0;
    parts.forEach(function (p) {
      var step = (p.to - p.from) / Math.max(20, perPart);
      for (var k = 0; k <= 20; k++) {
        var sv = secondAt(ctx, p.from + step * k);
        if (C.isFiniteNumber(sv)) scale = Math.max(scale, Math.abs(sv));
      }
    });
    var threshold = Math.max(1e-12, 1e-9 * scale);
    var signTol = ctx.d2mode === "symbolic" ? 0 : Math.max(1e-9, 1e-7 * scale);

    parts.forEach(function (p) {
      C.findRoots(ctx.d2fn, p.from, p.to, {
        samples: perPart, limit: 60, tangent: true,
        tangentTol: Math.max(1e-12, 1e-7 * scale)
      }).forEach(function (r) {
        if (!C.domainContains(domain, r, 1e-6)) return;
        if (roots.some(function (q) { return Math.abs(q - r) < 1e-6 * Math.max(1, Math.abs(r)); })) return;
        roots.push(r);
      });
    });

    var inflections = [];
    roots.forEach(function (r) {
      var h = 1e-4 * Math.max(1, Math.abs(r));
      var l = secondAt(ctx, r - h), rr = secondAt(ctx, r + h);
      if (!C.isFiniteNumber(l) || !C.isFiniteNumber(rr)) return;
      var sl = C.signOf(l, signTol), sr = C.signOf(rr, signTol);
      if (sl !== 0 && sr !== 0 && sl !== sr) {
        var y = ctx.fn(r);
        if (C.isFiniteNumber(y)) inflections.push({ x: r, y: y });
      }
    });
    if (inflections.length > 60) inflections = inflections.slice(0, 60);

    var cuts = roots.concat(domain.excludedPoints || []);
    var convex = [];
    parts.forEach(function (p) {
      var inner = cuts.filter(function (c) { return c > p.from + 1e-9 && c < p.to - 1e-9; });
      inner.push(p.from, p.to);
      inner.sort(function (a, b) { return a - b; });
      for (var i = 0; i < inner.length - 1; i++) {
        var a = inner[i], b = inner[i + 1];
        if (b - a < 1e-8) continue;
        var sign = probeSign(function (x) { return secondAt(ctx, x); }, a, b, signTol);
        if (sign === null) continue;
        var direction = sign > 0 ? "down" : (sign < 0 ? "up" : "flat");
        var prev = convex[convex.length - 1];
        var touchesExcluded = (domain.excludedPoints || []).some(function (c) {
          return Math.abs(c - a) < 1e-7 * Math.max(1, Math.abs(a));
        });
        if (prev && !touchesExcluded && prev.direction === direction && Math.abs(prev.to - a) < 1e-8) prev.to = b;
        else convex.push({ from: a, to: b, direction: direction });
      }
    });

    var allFlat = convex.length > 0 && convex.every(function (d) { return d.direction === "flat"; });
    if (allFlat) {
      var positive = 0, negative = 0;
      parts.forEach(function (p) {
        for (var i = 1; i < 12; i++) {
          var x = p.from + ((p.to - p.from) * i) / 12;
          var sd = C.secondDifference(ctx.fn, x);
          if (!C.isFiniteNumber(sd) || Math.abs(sd) < 1e-8) continue;
          if (sd > 0) positive++; else negative++;
        }
      });
      if (positive > negative) {
        convex = [{ from: parts[0].from, to: parts[parts.length - 1].to, direction: "down" }];
      } else if (negative > positive) {
        convex = [{ from: parts[0].from, to: parts[parts.length - 1].to, direction: "up" }];
      }
    }

    if (convex.length > 80) convex = convex.slice(0, 80);
    rec.output = {
      convexity: convex,
      inflections: inflections,
      secondDerivative: ctx.d2Text,
      derivativeMode: ctx.d2mode
    };
    rec.confidence = ctx.d2mode === "symbolic" ? "exact" : "numeric";

    S.addStep(rec,
      "Вторая производная",
      "Знак второй производной отвечает за направление выпуклости.",
      "f″(x) = " + ctx.d2Text,
      "f″ > 0 — выпуклость вниз; f″ < 0 — выпуклость вверх",
      "f″(x) = " + ctx.d2Text);
    if (convex.length) {
      S.addStep(rec,
        "Интервалы выпуклости",
        "На каждом промежутке знак второй производной постоянен.",
        "f″(x) > 0 — вниз; f″(x) < 0 — вверх",
        convex.slice(0, 8).map(function (d) {
          return C.fmtInterval(d.from, d.to, true, true) + " — " + (d.direction === "down" ? "выпуклая вниз" : (d.direction === "up" ? "выпуклая вверх" : "прямая"));
        }).join("; ") + (convex.length > 8 ? " …" : ""),
        "промежутков: " + convex.length);
    }
    S.addStep(rec,
      "Точки перегиба",
      "Перегиб — там, где вторая производная меняет знак.",
      "f″(x) = 0 и смена знака f″",
      inflections.length ? inflections.slice(0, 8).map(function (p) { return C.fmtPoint(p.x, p.y); }).join(", ") + (inflections.length > 8 ? " …" : "") : "смены знака f″ не найдено",
      inflections.length ? "точек перегиба: " + inflections.length : "точек перегиба нет");
    return S.finish(rec);
  }

  /* ---------- S9. Асимптоты ---------- */

  function stageS9(ctx) {
    var rec = S.newStage("S9", "Асимптоты графика", "one-sided limits + limits at infinity", {});
    var domain = ctx.domain, fn = ctx.fn;
    var asymptotes = [];

    var verticalCandidates = (domain.excludedPoints || []).concat(
      domain.intervals.reduce(function (list, d) {
        if (d.from !== -Infinity) list.push(d.from);
        if (d.to !== Infinity) list.push(d.to);
        return list;
      }, [])
    );
    var seen = [];
    verticalCandidates.forEach(function (x0) {
      if (!C.isFiniteNumber(x0)) return;
      if (seen.some(function (q) { return Math.abs(q - x0) < 1e-6 * Math.max(1, Math.abs(x0)); })) return;
      var left = C.limitSide(fn, x0, -1);
      var right = C.limitSide(fn, x0, 1);
      if (left.status === "infinite" || right.status === "infinite") {
        seen.push(x0);
        asymptotes.push({
          type: "vertical", equation: "x = " + C.fmt(x0, 5), at: x0,
          confidence: "numeric",
          note: "слева: " + describe(left) + "; справа: " + describe(right)
        });
      }
    });

    var rightInf = C.limitInfinity(fn, 1);
    var leftInf = C.limitInfinity(fn, -1);
    var horizontal = [];
    if (rightInf.status === "finite") {
      horizontal.push({ type: "horizontal", equation: "y = " + C.fmt(rightInf.value, 5), value: rightInf.value, direction: "+∞", confidence: "numeric" });
    }
    if (leftInf.status === "finite" && (!rightInf.status || Math.abs(leftInf.value - (rightInf.value || 0)) > 1e-6)) {
      horizontal.push({ type: "horizontal", equation: "y = " + C.fmt(leftInf.value, 5), value: leftInf.value, direction: "−∞", confidence: "numeric" });
    }
    horizontal.forEach(function (h) {
      if (!asymptotes.some(function (a) { return a.type === "horizontal" && Math.abs(a.value - h.value) < 1e-6; })) {
        asymptotes.push(h);
      }
    });

    if (!horizontal.length) {
      [1, -1].forEach(function (dir) {
        var g = function (x) { return fn(x) / x; };
        var kLim = C.limitInfinity(g, dir);
        if (kLim.status !== "finite" || Math.abs(kLim.value) < 1e-6) return;
        var k = kLim.value;
        var hFn = function (x) { return fn(x) - k * x; };
        var bLim = C.limitInfinity(hFn, dir);
        if (bLim.status !== "finite") return;
        /* Если график совпадает с прямой на луче (как y = |x| с y = x при
           x > 0), по школьному определению это не асимптота. */
        var coincident = [10, 100, 1000, 1e4, 1e5].every(function (m) {
          var x = dir * m, y = fn(x);
          if (!C.isFiniteNumber(y)) return true;
          return Math.abs(y - (k * x + bLim.value)) <= 1e-9 * Math.max(1, Math.abs(y));
        });
        if (coincident) return;
        var equation = "y = " + (Math.abs(k - 1) < 1e-6 ? "" : C.fmt(k, 5) + "·") + "x" +
          (Math.abs(bLim.value) < 1e-9 ? "" : (bLim.value > 0 ? " + " : " − ") + C.fmt(Math.abs(bLim.value), 5));
        if (!asymptotes.some(function (a) { return a.type === "oblique" && a.equation === equation; })) {
          asymptotes.push({
            type: "oblique", equation: equation, k: k, b: bLim.value,
            direction: dir > 0 ? "+∞" : "−∞", confidence: "numeric"
          });
        }
      });
    }

    rec.output = {
      asymptotes: asymptotes,
      limits: {
        plusInfinity: rightInf, minusInfinity: leftInf
      }
    };
    rec.confidence = "numeric";

    S.addStep(rec,
      "Вертикальные асимптоты",
      "Ищутся точки, где односторонний предел равен бесконечности.",
      "lim f(x) = ±∞ при x → x₀",
      asymptotes.filter(function (a) { return a.type === "vertical"; }).length
        ? asymptotes.filter(function (a) { return a.type === "vertical"; }).slice(0, 8).map(function (a) { return a.equation; }).join(", ")
        : "точек с бесконечным односторонним пределом нет",
      asymptotes.filter(function (a) { return a.type === "vertical"; }).length ? "вертикальные асимптоты найдены" : "вертикальных асимптот нет");
    S.addStep(rec,
      "Горизонтальные асимптоты",
      "Предел функции на бесконечности даёт горизонтальную прямую.",
      "lim f(x) = b при x → ±∞",
      "x → +∞: " + describe(rightInf) + "; x → −∞: " + describe(leftInf),
      horizontal.length ? horizontal.map(function (a) { return a.equation; }).join(", ") : "горизонтальных асимптот нет");
    if (!horizontal.length) {
      S.addStep(rec,
        "Наклонные асимптоты",
        "Если f(x)/x стремится к конечному k, а f(x) − kx — к b, то прямая y = kx + b является асимптотой.",
        "k = lim f(x)/x; b = lim (f(x) − kx)",
        asymptotes.filter(function (a) { return a.type === "oblique"; }).length
          ? asymptotes.filter(function (a) { return a.type === "oblique"; }).map(function (a) { return a.equation; }).join(", ")
          : "конечных k и b не найдено",
        asymptotes.filter(function (a) { return a.type === "oblique"; }).length ? "наклонные асимптоты найдены" : "наклонных асимптот нет");
    }
    return S.finish(rec);

    function describe(lim) {
      if (!lim) return "не определено";
      if (lim.status === "infinite") return lim.value > 0 ? "+∞" : "−∞";
      if (lim.status === "finite") return C.fmt(lim.value, 5);
      if (lim.status === "oscillatory") return "не существует (колебания)";
      return "неустойчиво";
    }
  }

  /* ---------- S10. Данные графика ---------- */

  function stageS10(ctx) {
    var rec = S.newStage("S10", "Построение графика", "adaptive sampling from analysed data", {});
    var domain = ctx.domain, fn = ctx.fn;
    var span = ctx.window.xMax - ctx.window.xMin;
    var margin = span * 0.06;
    var lo = ctx.window.xMin - margin, hi = ctx.window.xMax + margin;
    var parts = C.finiteDomainParts(domain, { xMin: lo, xMax: hi });
    var perPart = Math.max(160, Math.floor((ctx.params.gridSize || 2000) / Math.max(1, parts.length)));

    var series = [], rawY = [], clippedCount = 0;
    parts.forEach(function (p) {
      var pts = [], prevY = null;
      for (var i = 0; i <= perPart; i++) {
        var x = p.from + ((p.to - p.from) * i) / perPart;
        var y = fn(x);
        if (!C.isFiniteNumber(y)) { pts.push({ x: x, y: null }); prevY = null; continue; }
        rawY.push(y);
        if (prevY !== null && Math.abs(y - prevY) > 1e6) { pts.push({ x: x, y: null }); }
        pts.push({ x: x, y: y });
        prevY = y;
      }
      series.push({ from: p.from, to: p.to, points: pts });
    });

    var yMin = ctx.window.yMin, yMax = ctx.window.yMax;
    if (!C.isFiniteNumber(yMin) || !C.isFiniteNumber(yMax) || yMax <= yMin) {
      rawY.sort(function (a, b) { return a - b; });
      if (rawY.length) {
        var p1 = rawY[Math.floor(rawY.length * 0.01)];
        var p99 = rawY[Math.floor(rawY.length * 0.99)];
        var pad = Math.max(1e-6, (p99 - p1) * 0.12);
        yMin = p1 - pad;
        yMax = p99 + pad;
        if (Math.abs(yMax - yMin) < 1e-9) { yMin -= 1; yMax += 1; }
      } else {
        yMin = -10; yMax = 10;
      }
    }

    series.forEach(function (s) {
      s.points.forEach(function (pt) {
        if (pt.y !== null && (pt.y < yMin || pt.y > yMax)) clippedCount++;
      });
    });

    var markers = [];
    (ctx.intercepts.xIntercepts || []).slice(0, 30).forEach(function (r) {
      markers.push({ x: r.x, y: 0, kind: "root", label: "нуль" });
    });
    if (ctx.intercepts.yIntercept) {
      markers.push({ x: 0, y: ctx.intercepts.yIntercept.y, kind: "yintercept", label: "Oy" });
    }
    (ctx.extrema || []).slice(0, 30).forEach(function (e) {
      markers.push({ x: e.x, y: e.y, kind: e.type, label: e.type === "max" ? "max" : "min" });
    });
    (ctx.inflections || []).slice(0, 30).forEach(function (p) {
      markers.push({ x: p.x, y: p.y, kind: "inflection", label: "перегиб" });
    });

    var asymptoteLines = (ctx.asymptotes || []).map(function (a) {
      if (a.type === "vertical") return { type: "vertical", x: a.at };
      if (a.type === "horizontal") return { type: "horizontal", y: a.value };
      return { type: "oblique", k: a.k, b: a.b };
    });

    rec.output = {
      plot: {
        series: series,
        asymptoteLines: asymptoteLines,
        markers: markers,
        bounds: { xMin: lo, xMax: hi, yMin: yMin, yMax: yMax },
        clippedCount: clippedCount
      }
    };
    rec.confidence = "numeric";

    S.addStep(rec,
      "Данные для построения",
      "График строится по вычисленным точкам, а не по заранее известному шаблону.",
      "y = f(x), x ∈ D(f)",
      "серий: " + series.length + "; точек: " + series.reduce(function (n, s) { return n + s.points.length; }, 0),
      "диапазон y: [" + C.fmt(yMin, 4) + "; " + C.fmt(yMax, 4) + "]");
    S.addStep(rec,
      "Нанесение элементов",
      "На график наносятся нули, точки пересечения с Oy, экстремумы, перегибы и асимптоты.",
      "—",
      "маркеров: " + markers.length + "; линий асимптот: " + asymptoteLines.length,
      "график готов");
    if (clippedCount > 0) {
      S.warn(rec, "S10_CLIPPED", "Часть значений выходит за пределы окна графика; они обрезаны.");
    }
    return S.finish(rec);
  }

  /* ---------- S11. Max/min на отрезке ---------- */

  function stageS11(ctx) {
    var rec = S.newStage("S11", "Наибольшее и наименьшее значение на отрезке", "critical points + endpoints", {
      segment: ctx.params.segment
    });
    if (!ctx.params.segment) {
      rec.status = "skipped";
      rec.confidence = "unknown";
      rec.output = { reason: "отрезок [a, b] не задан" };
      S.addStep(rec,
        "Этап не выполняется",
        "Пользователь не задал отрезок, поэтому искать наибольшее и наименьшее значение на отрезке не нужно.",
        "—",
        "a и b не заданы",
        "этап пропущен");
      return S.finish(rec);
    }
    var a = ctx.params.segment.a, b = ctx.params.segment.b;
    if (!(C.isFiniteNumber(a) && C.isFiniteNumber(b) && a < b)) {
      S.failStage(rec, "S11_BAD_SEGMENT", "Отрезок задан некорректно: нужно a < b.");
      return S.finish(rec);
    }
    var candidates = [{ x: a, y: ctx.fn(a), kind: "endpoint" }, { x: b, y: ctx.fn(b), kind: "endpoint" }];
    (ctx.extrema || []).forEach(function (e) {
      if (e.x > a && e.x < b) candidates.push({ x: e.x, y: e.y, kind: "critical" });
    });
    var valid = candidates.filter(function (p) { return C.isFiniteNumber(p.y); });
    if (!valid.length) {
      S.failStage(rec, "S11_NO_VALUES", "Не удалось вычислить значения функции на отрезке.");
      return S.finish(rec);
    }
    var max = valid[0], min = valid[0];
    valid.forEach(function (p) {
      if (p.y > max.y) max = p;
      if (p.y < min.y) min = p;
    });
    rec.output = { segmentExtrema: { max: max, min: min, candidates: valid } };
    rec.confidence = "numeric";
    S.addStep(rec,
      "Критические точки на (a, b)",
      "По правилу сначала находятся критические точки внутри отрезка.",
      "f′(x) = 0, x ∈ (a, b)",
      valid.filter(function (p) { return p.kind === "critical"; }).map(function (p) { return C.fmtPoint(p.x, p.y); }).join(", ") || "критических точек внутри нет",
      "кандидатов изнутри: " + valid.filter(function (p) { return p.kind === "critical"; }).length);
    S.addStep(rec,
      "Значения на концах",
      "Затем вычисляются значения в точках x = a и x = b.",
      "f(a), f(b)",
      "f(" + C.fmt(a, 5) + ") = " + C.fmt(ctx.fn(a), 5) + "; f(" + C.fmt(b, 5) + ") = " + C.fmt(ctx.fn(b), 5),
      "концы учтены");
    S.addStep(rec,
      "Выбор наибольшего и наименьшего",
      "Среди всех кандидатов выбираются наибольшее и наименьшее значения.",
      "max{ f(xᵢ) }, min{ f(xᵢ) }",
      valid.map(function (p) { return C.fmtPoint(p.x, p.y); }).join(", "),
      "max = " + C.fmtPoint(max.x, max.y) + "; min = " + C.fmtPoint(min.x, min.y));
    return S.finish(rec);
  }

  NS.stages2 = {
    derivativeAt: derivativeAt,
    secondAt: secondAt,
    stageS7: stageS7,
    stageS8: stageS8,
    stageS9: stageS9,
    stageS10: stageS10,
    stageS11: stageS11
  };
})(window.MathVizorStudy = window.MathVizorStudy || {});
