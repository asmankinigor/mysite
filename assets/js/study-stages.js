/* MathVizor Study — этапы S1–S6: область определения, значения,
   пересечения с осями, знакопостоянство, чётность/периодичность, разрывы. */
(function (NS) {
  "use strict";

  var C = NS.core;

  function newStage(id, title, method, input) {
    return {
      id: id, title: title, status: "success", method: method,
      input: input || {}, steps: [], output: {}, confidence: "numeric",
      warnings: [], error: null,
      startedAt: new Date().toISOString(), finishedAt: null, durationMs: 0
    };
  }

  function finish(rec) {
    rec.finishedAt = new Date().toISOString();
    rec.durationMs = Math.max(0, new Date(rec.finishedAt) - new Date(rec.startedAt));
    return rec;
  }

  function failStage(rec, code, message, pos) {
    rec.status = "failed";
    rec.error = { code: code, message: message, pos: pos === undefined ? null : pos };
    rec.confidence = "unknown";
    return rec;
  }

  function addStep(rec, what, why, formula, numbers, result) {
    rec.steps.push({
      what: what || "", why: why || "", formula: formula || "",
      numbers: numbers || "", result: result || ""
    });
  }

  function warn(rec, code, message) {
    rec.warnings.push({ code: code, message: message });
  }

  function intervalList(intervals) {
    return intervals.map(function (d) {
      return C.fmtInterval(d.from, d.to, d.openLeft, d.openRight);
    }).join(" ∪ ");
  }

  /* ---------- S1. Область определения ---------- */

  function stageS1(ctx) {
    var rec = newStage("S1", "Область определения", "constraint-propagation + numeric-verification", { expr: ctx.parsed.text, variable: ctx.variable });
    var domain = C.buildDomain(ctx.ast, ctx.fn, ctx.params, ctx.variable, ctx.window, ctx.params.gridSize);
    rec.output = domain;
    rec.warnings = rec.warnings.concat(domain.warnings || []);

    var constraints = domain.constraints || [];
    if (constraints.length) {
      constraints.forEach(function (c) {
        addStep(rec,
          "Ограничение: " + c.reason,
          "Функция определена не при всех значениях переменной; ограничение выведено из структуры выражения.",
          c.type === "nonzero" ? "g(x) ≠ 0" : (c.type === "positive" ? "g(x) > 0" : "g(x) ≥ 0"),
          "границы: " + (c.boundaries.length ? c.boundaries.slice(0, 8).map(function (b) { return C.fmt(b, 4); }).join(", ") + (c.boundaries.length > 8 ? " …" : "") : "не найдены"),
          "учтено при построении D(f)");
      });
    } else {
      addStep(rec,
        "Ограничений не обнаружено",
        "В выражении нет деления на функцию, корней, логарифмов и обратных тригонометрических функций.",
        "D(f) = ℝ",
        "выборочная проверка: f(x) конечна во всех проверенных точках",
        "D(f) = ℝ");
    }

    if (!domain.intervals.length) {
      failStage(rec, "S1_NO_DOMAIN", "Область определения пуста: функция не определена ни при одном значении переменной.");
      rec.confidence = "exact";
      addStep(rec,
        "Проверка области",
        "Все проверенные точки оказались вне области определения.",
        "D(f) = ∅",
        "конечных значений f(x) не найдено",
        "D(f) = ∅");
      return finish(rec);
    }

    addStep(rec,
      "Сборка области определения",
      "Из числовой оси удалены точки и промежутки, где выражение не определено.",
      "D(f) = " + domain.text,
      "границы уточнены бисекцией; проверено по внутренней точке каждого промежутка",
      domain.text);

    rec.confidence = constraints.length ? "numeric" : "exact";
    if (constraints.length && domain.scanRange) {
      addStep(rec,
        "Область проверки",
        "Границы искались численно на широком отрезке; за его пределами структура области предполагается такой же.",
        "[" + C.fmt(-domain.scanRange, 2) + "; " + C.fmt(domain.scanRange, 2) + "]",
        "точек-кандидатов: " + (domain.excludedPoints ? domain.excludedPoints.length : 0),
        "D(f) = " + domain.text);
    }
    return finish(rec);
  }

  /* ---------- S2. Множество значений ---------- */

  function stageS2(ctx) {
    var rec = newStage("S2", "Множество значений", "sampling + limits per domain component", { domain: ctx.domain.text });
    var domain = ctx.domain, fn = ctx.fn;
    var expanded = {
      xMin: ctx.window.xMin - 3 * (ctx.window.xMax - ctx.window.xMin),
      xMax: ctx.window.xMax + 3 * (ctx.window.xMax - ctx.window.xMin)
    };
    var parts = C.finiteDomainParts(domain, expanded);
    if (!parts.length) {
      failStage(rec, "S2_NO_SAMPLES", "Не удалось получить промежутки области определения для оценки множества значений.");
      return finish(rec);
    }

    var perPart = Math.max(120, Math.floor((ctx.params.gridSize || 2000) / Math.max(1, parts.length)));
    var total = 0, components = [], boundaryValues = [], unboundedBelow = false, unboundedAbove = false;

    parts.forEach(function (p) {
      var fromOpen = p.source.from === -Infinity ? true : !!p.source.openLeft;
      var toOpen = p.source.to === Infinity ? true : !!p.source.openRight;
      var lowInf = false, highInf = false, lowOpen = false, highOpen = false;
      var leftInfinite = false, rightInfinite = false;
      var boundaryValuesLocal = [];

      function applyLimit(lim, where, side) {
        if (!lim || lim.status === "undefined" || lim.status === "unstable" || lim.status === "oscillatory") return;
        if (lim.status === "infinite") {
          if (side === "left") leftInfinite = true;
          if (side === "right") rightInfinite = true;
          if (lim.sign < 0) { lowInf = true; lowOpen = true; }
          else { highInf = true; highOpen = true; }
          boundaryValuesLocal.push({ y: lim.value, open: true, where: where });
          return;
        }
        if (lim.status !== "finite") return;
        boundaryValuesLocal.push({ y: lim.value, open: true, where: where });
      }

      if (p.source.from === -Infinity) {
        applyLimit(C.limitInfinity(fn, -1), "x → −∞", "left");
      } else if (fromOpen) {
        applyLimit(C.limitSide(fn, p.source.from, 1), "x → " + C.fmt(p.source.from, 4) + "+", "left");
      }
      if (p.source.to === Infinity) {
        applyLimit(C.limitInfinity(fn, 1), "x → +∞", "right");
      } else if (toOpen) {
        applyLimit(C.limitSide(fn, p.source.to, -1), "x → " + C.fmt(p.source.to, 4) + "−", "right");
      }

      /* Если на конце промежутка полюс (предел бесконечен), выборка
         вплотную к нему даёт астрономические значения, которые не
         являются настоящим максимумом/минимумом. Берём только
         внутренность с отступом 2% ширины. */
      var width = p.to - p.from;
      var inset = 0.02 * width;
      var sampleFrom = (fromOpen && leftInfinite) ? p.from + inset : p.from;
      var sampleTo = (toOpen && rightInfinite) ? p.to - inset : p.to;

      var samples = [], i, x, y;
      for (i = 0; i <= perPart; i++) {
        x = sampleFrom + ((sampleTo - sampleFrom) * i) / perPart;
        y = fn(x);
        if (C.isFiniteNumber(y)) samples.push({ x: x, y: y });
      }
      if (!samples.length) return;
      total += samples.length;

      var minS = samples[0], maxS = samples[0];
      samples.forEach(function (s) {
        if (s.y < minS.y) minS = s;
        if (s.y > maxS.y) maxS = s;
      });

      boundaryValuesLocal.forEach(function (b) {
        boundaryValues.push(b);
        if (b.y < minS.y) { minS = { x: null, y: b.y }; lowOpen = true; }
        else if (b.y > maxS.y) { maxS = { x: null, y: b.y }; highOpen = true; }
      });

      if (lowInf) unboundedBelow = true;
      if (highInf) unboundedAbove = true;

      var spread = maxS.y - minS.y;
      var constant = spread <= 1e-10 * Math.max(1, Math.abs(maxS.y));
      if (constant && !lowInf && !highInf && !lowOpen && !highOpen) {
        minS = maxS = { x: minS.x, y: (minS.y + maxS.y) / 2 };
      }

      components.push({
        from: lowInf ? -Infinity : minS.y,
        to: highInf ? Infinity : maxS.y,
        openLeft: lowInf ? true : lowOpen,
        openRight: highInf ? true : highOpen,
        sampleCount: samples.length
      });
    });

    if (!components.length) {
      failStage(rec, "S2_NO_SAMPLES", "Не удалось вычислить значения функции в области определения.");
      return finish(rec);
    }

    components.sort(function (a, b) { return a.from - b.from; });
    var intervals = [];
    components.forEach(function (d) {
      var prev = intervals[intervals.length - 1];
      var eps = 1e-9 * Math.max(1, Math.abs(d.from));
      if (prev && (d.from < prev.to - eps || (Math.abs(d.from - prev.to) <= eps && !(prev.openRight && d.openLeft)))) {
        if (d.to > prev.to) { prev.to = d.to; prev.openRight = d.openRight; }
      } else {
        intervals.push({ from: d.from, to: d.to, openLeft: d.openLeft, openRight: d.openRight });
      }
    });

    var rangeText = intervals.map(function (d) {
      return C.fmtInterval(d.from, d.to, d.openLeft, d.openRight);
    }).join(" ∪ ");

    var constant = intervals.length === 1 && !intervals[0].openLeft && !intervals[0].openRight &&
      Math.abs(intervals[0].to - intervals[0].from) <= 1e-10 * Math.max(1, Math.abs(intervals[0].from));

    rec.output = {
      intervals: intervals,
      text: rangeText,
      confidence: constant ? "exact" : "numeric",
      method: constant ? "constant detection" : "dense sampling + one-sided limits",
      note: constant
        ? "Функция постоянна: множество значений состоит из одного числа."
        : "Оценка по плотной выборке и односторонним пределам; это не аналитическое доказательство.",
      sampleCount: total
    };
    rec.confidence = constant ? "exact" : "numeric";

    addStep(rec,
      "Сбор значений функции",
      "Множество значений — это все числа, которые принимает f(x) на своей области определения.",
      "E(f) = { f(x) : x ∈ D(f) }",
      "вычислено значений: " + total + "; компонент области определения: " + components.length,
      "E(f) ≈ " + rangeText);
    if (boundaryValues.length) {
      addStep(rec,
        "Учёт пределов на границах",
        "Значение может не достигаться, а быть только предельным; тогда граница множества открытая.",
        "lim f(x) на концах D(f)",
        boundaryValues.slice(0, 6).map(function (b) { return b.where + ": " + C.fmt(b.y, 4); }).join("; ") +
          (boundaryValues.length > 6 ? " …" : ""),
        "E(f) = " + rangeText);
    }
    if (unboundedBelow || unboundedAbove) {
      addStep(rec,
        "Неограниченность",
        "На одном из концов области функция уходит в бесконечность.",
        "lim f(x) = ±∞",
        (unboundedBelow ? "снизу: −∞; " : "") + (unboundedAbove ? "сверху: +∞" : ""),
        "E(f) = " + rangeText);
    }
    if (!constant) {
      warn(rec, "S2_NUMERIC_RANGE", "Множество значений оценено численно; погрешность порядка шага сетки.");
    }
    return finish(rec);
  }

  /* ---------- S3. Точки пересечения с осями ---------- */

  function stageS3(ctx) {
    var rec = newStage("S3", "Точки пересечения с осями", "bracketing + Brent/bisection + tangency search", { domain: ctx.domain.text });
    var domain = ctx.domain, fn = ctx.fn;
    var expanded = {
      xMin: ctx.window.xMin - 2 * (ctx.window.xMax - ctx.window.xMin),
      xMax: ctx.window.xMax + 2 * (ctx.window.xMax - ctx.window.xMin)
    };
    var parts = C.finiteDomainParts(domain, expanded);
    var roots = [], samples = 0;
    var perPart = Math.max(200, Math.floor((ctx.params.gridSize || 2000) / Math.max(1, parts.length)));

    var zeroScale = 1;
    parts.forEach(function (p) {
      for (var i = 0; i <= 60; i++) {
        var y = fn(p.from + ((p.to - p.from) * i) / 60);
        if (C.isFiniteNumber(y)) zeroScale = Math.max(zeroScale, Math.abs(y));
      }
    });

    parts.forEach(function (p) {
      var found = C.findRoots(fn, p.from, p.to, {
        samples: perPart,
        limit: 120,
        tangent: true,
        tangentTol: 1e-7 * zeroScale
      });
      found.forEach(function (r) {
        if (!C.domainContains(domain, r, 1e-7)) return;
        if (roots.some(function (q) { return Math.abs(q.x - r) < 1e-6 * Math.max(1, Math.abs(r)); })) return;
        roots.push({ x: r, y: 0, residual: Math.abs(fn(r)), method: "бисекция/уточнение минимума |f|" });
      });
      samples += perPart;
    });

    roots.sort(function (a, b) { return a.x - b.x; });
    var capped = false;
    if (roots.length > 60) { roots = roots.slice(0, 60); capped = true; }

    var yIntercept = null;
    if (C.domainContains(domain, 0, 1e-9)) {
      var y0 = fn(0);
      if (C.isFiniteNumber(y0)) yIntercept = { y: y0 };
    }

    var flatZero = false;
    if (roots.length === 0) {
      var maxAbs = 0;
      parts.forEach(function (p) {
        for (var i = 0; i <= 40; i++) {
          var v = fn(p.from + ((p.to - p.from) * i) / 40);
          if (C.isFiniteNumber(v)) maxAbs = Math.max(maxAbs, Math.abs(v));
        }
      });
      flatZero = maxAbs < 1e-12;
    }

    rec.output = {
      xIntercepts: roots,
      yIntercept: yIntercept,
      note: flatZero ? "Функция тождественно равна нулю на области определения: график совпадает с осью Ox." : "",
      capped: capped
    };
    rec.confidence = "numeric";

    addStep(rec,
      "Пересечение с осью Ox",
      "Точки оси абсцисс — это решения системы y = f(x), y = 0.",
      "{ y = f(x); y = 0 }  ⇔  f(x) = 0",
      "проверено " + samples + " точек; найдено корней: " + roots.length,
      roots.length
        ? roots.slice(0, 10).map(function (r) { return "x = " + C.fmt(r.x, 4); }).join(", ") + (roots.length > 10 ? " …" : "")
        : (flatZero ? "все точки оси Ox" : "корней нет"));
    addStep(rec,
      "Пересечение с осью Oy",
      "Точка оси ординат — это значение функции при x = 0, если 0 входит в область определения.",
      "{ y = f(x); x = 0 }  ⇔  y = f(0)",
      "0 ∈ D(f): " + (C.domainContains(domain, 0, 1e-9) ? "да" : "нет"),
      yIntercept ? "y = " + C.fmt(yIntercept.y, 4) : "точек пересечения с Oy нет");
    if (capped) warn(rec, "S3_MANY_ROOTS", "Корней больше 60; показаны первые 60 (например, у периодической функции).");
    if (roots.some(function (r) { return r.residual > 1e-6; })) {
      warn(rec, "S3_ROOT_RESIDUAL", "Для части корней невязка |f(x)| больше 1e−6; корень уточнён численно.");
    }
    return finish(rec);
  }

  /* ---------- S4. Интервалы знакопостоянства ---------- */

  function stageS4(ctx) {
    var rec = newStage("S4", "Интервалы знакопостоянства", "partition by roots and excluded points + probe points", { domain: ctx.domain.text });
    var domain = ctx.domain, fn = ctx.fn;
    var expanded = {
      xMin: ctx.window.xMin - 2 * (ctx.window.xMax - ctx.window.xMin),
      xMax: ctx.window.xMax + 2 * (ctx.window.xMax - ctx.window.xMin)
    };
    var parts = C.finiteDomainParts(domain, expanded);
    var roots = (ctx.intercepts.xIntercepts || []).map(function (r) { return r.x; });
    var excluded = domain.excludedPoints || [];
    var intervals = [];

    parts.forEach(function (p) {
      var cuts = [p.from, p.to];
      roots.concat(excluded).forEach(function (c) {
        if (c > p.from + 1e-9 && c < p.to - 1e-9) cuts.push(c);
      });
      cuts.sort(function (a, b) { return a - b; });
      for (var i = 0; i < cuts.length - 1; i++) {
        var a = cuts[i], b = cuts[i + 1];
        if (b - a < 1e-9) continue;
        var mid = (a + b) / 2, v = fn(mid);
        if (!C.isFiniteNumber(v) || Math.abs(v) < 1e-12) continue;
        var sign = v > 0 ? "+" : "−";
        var isExcludedBoundary = excluded.some(function (c) { return Math.abs(c - a) < 1e-7 || Math.abs(c - b) < 1e-7; });
        var prev = intervals[intervals.length - 1];
        if (prev && prev.sign === sign && Math.abs(prev.to - a) < 1e-9 && !isExcludedBoundary) {
          prev.to = b;
        } else {
          intervals.push({ from: a, to: b, sign: sign, probe: mid, probeValue: v });
        }
      }
    });

    var capped = false;
    if (intervals.length > 80) { intervals = intervals.slice(0, 80); capped = true; }
    rec.output = { signIntervals: intervals, capped: capped };
    rec.confidence = "numeric";

    addStep(rec,
      "Разбиение области определения",
      "Нули функции и точки разрыва делят область на промежутки, внутри которых знак не меняется.",
      "D(f) = объединение промежутков",
      "корней: " + roots.length + "; выколотых точек: " + excluded.length,
      "получено промежутков: " + intervals.length);
    if (intervals.length) {
      addStep(rec,
        "Определение знака",
        "На каждом промежутке взята внутренняя точка и вычислен знак f(x).",
        "f(x) > 0 или f(x) < 0",
        intervals.slice(0, 8).map(function (d) {
          return C.fmtInterval(d.from, d.to, true, true) + ": f(" + C.fmt(d.probe, 3) + ") = " + C.fmt(d.probeValue, 4) + " (" + d.sign + ")";
        }).join("; ") + (intervals.length > 8 ? " …" : ""),
        intervals.map(function (d) { return (d.sign === "+" ? "+" : "−") + C.fmtInterval(d.from, d.to, true, true); }).join(", "));
    }
    if (capped) warn(rec, "S4_MANY_INTERVALS", "Промежутков больше 80; показаны первые 80.");
    return finish(rec);
  }

  /* ---------- S5. Периодичность, чётность ---------- */

  function stageS5(ctx) {
    var rec = newStage("S5", "Периодичность, чётность и нечётность", "finite-sample symmetry + period candidates", { domain: ctx.domain.text });
    var domain = ctx.domain, fn = ctx.fn;
    var xs = [], i;
    var span = Math.max(4, Math.min(20, ctx.window.xMax - ctx.window.xMin));
    for (i = 0; i <= 120; i++) xs.push(-span + (2 * span * i) / 120);

    var symmetric = true, pairs = 0, evenDiff = 0, oddDiff = 0, scale = 1;
    xs.forEach(function (x) {
      if (!C.domainContains(domain, x, 1e-7)) return;
      var inMinus = C.domainContains(domain, -x, 1e-7);
      if (!inMinus) { symmetric = false; return; }
      var fx = fn(x), fmx = fn(-x);
      if (!C.isFiniteNumber(fx) || !C.isFiniteNumber(fmx)) return;
      pairs++;
      scale = Math.max(scale, Math.abs(fx), Math.abs(fmx));
      evenDiff = Math.max(evenDiff, Math.abs(fmx - fx));
      oddDiff = Math.max(oddDiff, Math.abs(fmx + fx));
    });

    var parity = "neither", parityReason;
    var tol = 1e-6 * scale;
    if (!symmetric || pairs < 5) {
      parityReason = "область определения не симметрична относительно нуля";
    } else if (evenDiff <= tol) {
      parity = "even";
      parityReason = "f(−x) = f(x) на проверенных точках";
    } else if (oddDiff <= tol) {
      parity = "odd";
      parityReason = "f(−x) = −f(x) на проверенных точках";
    } else {
      parityReason = "ни равенство f(−x) = f(x), ни f(−x) = −f(x) не выполняется";
    }

    var periodCandidates = [];
    var trig = C.collectCalls(ctx.ast, []).filter(function (n) {
      return ["sin", "cos", "tan", "cot"].indexOf(n.name) !== -1 && n.args.length === 1;
    });
    trig.forEach(function (call) {
      var arg = call.args[0];
      var a0 = argAt(arg, 0), a1 = argAt(arg, 1), am = argAt(arg, 0.5);
      if (![a0, a1, am].every(C.isFiniteNumber)) return;
      var k = Math.abs(a1 - a0);
      if (k < 1e-9) return;
      if (Math.abs(am - (a0 + a1) / 2) > 1e-6 * Math.max(1, Math.abs(k))) return;
      var base = call.name === "tan" || call.name === "cot" ? Math.PI : 2 * Math.PI;
      periodCandidates.push(base / k);
    });
    [2 * Math.PI, Math.PI, Math.PI / 2, 1, 2, 3, 4, 6, (2 * Math.PI) / 3, Math.PI / 3].forEach(function (t) {
      periodCandidates.push(t);
    });
    periodCandidates = periodCandidates
      .filter(function (t) { return C.isFiniteNumber(t) && t > 1e-6; })
      .sort(function (a, b) { return a - b; });
    var uniqueCandidates = [];
    periodCandidates.forEach(function (t) {
      if (!uniqueCandidates.some(function (q) { return Math.abs(q - t) < 1e-7; })) uniqueCandidates.push(t);
    });

    var constant = true, firstValue = null;
    xs.forEach(function (x) {
      if (!C.domainContains(domain, x, 1e-7)) return;
      var v = fn(x);
      if (!C.isFiniteNumber(v)) return;
      if (firstValue === null) firstValue = v;
      else if (Math.abs(v - firstValue) > 1e-8 * Math.max(1, Math.abs(firstValue))) constant = false;
    });

    var period = null, periodNote = "", isPeriodic = false;
    if (constant) {
      isPeriodic = true;
      periodNote = "Функция постоянна, поэтому периодична с любым положительным периодом.";
    } else {
      var testXs = [];
      for (i = 0; i <= 80; i++) testXs.push(-span + (2 * span * i) / 80);
      for (var ci = 0; ci < uniqueCandidates.length && !isPeriodic; ci++) {
        var T = uniqueCandidates[ci], ok = true, checked = 0, maxDev = 0;
        for (i = 0; i < testXs.length && ok; i++) {
          var x0 = testXs[i];
          if (!C.domainContains(domain, x0, 1e-7) || !C.domainContains(domain, x0 + T, 1e-7)) continue;
          var f0 = fn(x0), f1 = fn(x0 + T);
          if (!C.isFiniteNumber(f0) || !C.isFiniteNumber(f1)) continue;
          checked++;
          maxDev = Math.max(maxDev, Math.abs(f1 - f0));
          if (maxDev > 1e-6 * Math.max(1, Math.abs(f0))) ok = false;
        }
        if (ok && checked >= 20) {
          isPeriodic = true;
          period = T;
          periodNote = "наименьший подтверждённый период; проверено точек: " + checked;
        }
      }
      if (!isPeriodic) {
        periodNote = "среди проверенных кандидатов период не подтвердился (проверка на конечной выборке)";
        warn(rec, "S5_PERIOD_UNCONFIRMED", "Периодичность не подтверждена; это не доказывает её отсутствие.");
      }
    }

    rec.output = {
      periodicity: { isPeriodic: isPeriodic, period: period, note: periodNote, confidence: "numeric" },
      parity: parity,
      parityReason: parityReason,
      symmetry: symmetric,
      evenDiff: evenDiff,
      oddDiff: oddDiff,
      candidates: uniqueCandidates.slice(0, 12)
    };
    rec.confidence = "numeric";

    addStep(rec,
      "Проверка симметрии области",
      "Для чётности и нечётности область определения должна быть симметрична относительно нуля.",
      "x ∈ D(f) ⇔ −x ∈ D(f)",
      "проверено пар точек: " + pairs + "; симметрия: " + (symmetric ? "да" : "нет"),
      symmetric ? "область симметрична" : "область не симметрична");
    addStep(rec,
      "Чётность и нечётность",
      "Сравниваются значения f(−x) и f(x) в симметричных точках.",
      "f(−x) = f(x) — чётная; f(−x) = −f(x) — нечётная",
      "max |f(−x) − f(x)| = " + C.fmt(evenDiff, 6) + "; max |f(−x) + f(x)| = " + C.fmt(oddDiff, 6),
      parity === "even" ? "функция чётная" : (parity === "odd" ? "функция нечётная" : "функция ни чётная, ни нечётная: " + parityReason));
    addStep(rec,
      "Периодичность",
      "Проверяются кандидаты периодов, найденные по аргументам тригонометрических функций, и стандартные значения.",
      "f(x + T) = f(x)",
      "кандидаты: " + uniqueCandidates.slice(0, 8).map(function (t) { return C.fmt(t, 4); }).join(", ") + (uniqueCandidates.length > 8 ? " …" : ""),
      isPeriodic ? (period ? "период T = " + C.fmt(period, 6) : "период любой") : "функция не периодична или период не подтверждён");

    function argAt(node, x) {
      var values = {};
      values[ctx.variable] = x;
      var v = window.MathVizorMath.evalNode(node, values, ctx.params);
      return (typeof v === "number" && isFinite(v)) ? v : NaN;
    }

    return finish(rec);
  }

  /* ---------- S6. Точки разрыва ---------- */

  function stageS6(ctx) {
    var rec = newStage("S6", "Точки разрыва и их классификация", "one-sided numeric limits", { domain: ctx.domain.text });
    var domain = ctx.domain, fn = ctx.fn;
    var candidates = (domain.excludedPoints || []).filter(function (x) {
      return C.isFiniteNumber(x) && x >= ctx.window.xMin - 2 * (ctx.window.xMax - ctx.window.xMin) && x <= ctx.window.xMax + 2 * (ctx.window.xMax - ctx.window.xMin);
    });
    var list = [];
    candidates.forEach(function (x0) {
      var left = C.limitSide(fn, x0, -1);
      var right = C.limitSide(fn, x0, 1);
      if (left.status === "undefined" && right.status === "undefined") return;
      if (left.status === "undefined" || right.status === "undefined") return;
      var type = "unknown", note = "";
      if (left.status === "oscillatory" || right.status === "oscillatory") {
        type = "essential";
        note = "предел не существует: значения колеблются в окрестности точки";
      } else if (left.status === "infinite" || right.status === "infinite") {
        type = "pole";
        note = "хотя бы один односторонний предел бесконечен";
      } else if (left.status === "finite" && right.status === "finite") {
        var scale = Math.max(1, Math.abs(left.value), Math.abs(right.value));
        if (Math.abs(left.value - right.value) <= 1e-5 * scale) {
          type = "removable";
          note = "односторонние пределы конечны и совпадают";
        } else {
          type = "jump";
          note = "односторонние пределы конечны, но различны";
        }
      } else {
        type = "unknown";
        note = "пределы не удалось установить устойчиво";
      }
      list.push({
        x: x0, type: type, note: note,
        leftLimit: left.status === "finite" || left.status === "infinite" ? left.value : null,
        rightLimit: right.status === "finite" || right.status === "infinite" ? right.value : null,
        leftStatus: left.status, rightStatus: right.status
      });
    });

    rec.output = { discontinuities: list };
    rec.confidence = "numeric";

    addStep(rec,
      "Кандидаты на разрыв",
      "Разрыв возможен там, где функция не определена, но определена вблизи точки.",
      "x₀ ∉ D(f), но окрестность пересекается с D(f)",
      "кандидатов: " + candidates.length,
      "проверено точек: " + list.length);
    if (!list.length) {
      addStep(rec,
        "Разрывов не найдено",
        "В проверенных точках функция либо определена, либо односторонние пределы не дают разрыва.",
        "—",
        "—",
        "точек разрыва нет");
    } else {
      list.slice(0, 8).forEach(function (d) {
        addStep(rec,
          "Точка x = " + C.fmt(d.x, 4),
          d.note,
          "lim f(x) слева / справа",
          "слева: " + describeLimit(d.leftStatus, d.leftLimit) + "; справа: " + describeLimit(d.rightStatus, d.rightLimit),
          typeName(d.type) + " (" + d.type + ")");
      });
    }
    if (list.some(function (d) { return d.type === "unknown"; })) {
      warn(rec, "S6_LIMIT_UNSTABLE", "Для части точек предел не удалось установить устойчиво.");
    }
    return finish(rec);

    function describeLimit(status, value) {
      if (status === "infinite") return value > 0 ? "+∞" : "−∞";
      if (status === "finite") return C.fmt(value, 6);
      if (status === "oscillatory") return "не существует (колебания)";
      if (status === "undefined") return "не определён";
      return "неустойчив";
    }
    function typeName(type) {
      return {
        removable: "устранимый разрыв",
        jump: "разрыв I рода (скачок)",
        pole: "разрыв II рода (полюс)",
        essential: "существенный (колебательный) разрыв",
        unknown: "тип не установлен"
      }[type] || type;
    }
  }

  NS.stages1 = {
    newStage: newStage,
    finish: finish,
    failStage: failStage,
    addStep: addStep,
    warn: warn,
    intervalList: intervalList,
    stageS1: stageS1,
    stageS2: stageS2,
    stageS3: stageS3,
    stageS4: stageS4,
    stageS5: stageS5,
    stageS6: stageS6
  };
})(window.MathVizorStudy = window.MathVizorStudy || {});
