/* MathVizor Study — сборка Trace и запуск этапов S0–S11. */
(function (NS) {
  "use strict";

  var C = NS.core;
  var S = NS.stages1;
  var A = NS.stages2;

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  function toNumber(value, fallback) {
    if (value === undefined || value === null || value === "") return fallback;
    var v = Number(String(value).replace(",", "."));
    return isFinite(v) ? v : fallback;
  }

  function uid() {
    return "tr-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
  }

  function parseParameterText(text, names) {
    var values = {}, notes = [];
    names.forEach(function (name) { values[name] = 1; });
    if (!text) return { values: values, notes: notes };
    String(text).split(/[;,\n]/).forEach(function (part) {
      var m = part.match(/^\s*([a-z][a-z0-9]*)\s*=\s*(.+?)\s*$/i);
      if (!m) {
        if (part.trim()) notes.push("не удалось разобрать параметр «" + part.trim() + "»");
        return;
      }
      var name = m[1].toLowerCase();
      var raw = m[2].replace(",", ".");
      var parsed = C.parseInput(raw, "__none__");
      var value = NaN;
      if (parsed.ok) {
        value = window.MathVizorMath.evalNode(parsed.ast, {}, {});
      }
      if (!isFinite(value)) {
        notes.push("значение параметра " + name + " не распознано; принято 1");
        value = 1;
      }
      values[name] = value;
    });
    return { values: values, notes: notes };
  }

  function normalizeParams(input) {
    input = input || {};
    var warnings = [];
    var expr = String(input.expr !== undefined ? input.expr : (input.formula || "")).trim();
    var variable = String(input.variable || "x").trim() || "x";
    if (!/^[a-z]$/i.test(variable)) {
      warnings.push({ code: "S0_BAD_VARIABLE", message: "Имя переменной должно быть одной буквой; используется x." });
      variable = "x";
    }
    variable = variable.toLowerCase();

    var xMin = toNumber(input.xMin, -10);
    var xMax = toNumber(input.xMax, 10);
    if (!(xMin < xMax)) {
      warnings.push({ code: "S0_BAD_WINDOW", message: "Левая граница окна должна быть меньше правой; принято [−10; 10]." });
      xMin = -10; xMax = 10;
    }
    if (xMax - xMin > 1e6) {
      warnings.push({ code: "S0_WINDOW_TOO_WIDE", message: "Размах окна больше 10⁶; окно сужено." });
      xMax = xMin + 1e6;
    }
    var yMin = input.yMin === undefined || input.yMin === null || input.yMin === "" ? null : toNumber(input.yMin, null);
    var yMax = input.yMax === undefined || input.yMax === null || input.yMax === "" ? null : toNumber(input.yMax, null);
    if ((yMin === null) !== (yMax === null)) {
      warnings.push({ code: "S0_PARTIAL_Y_WINDOW", message: "Задана только одна граница по y; диапазон y вычислен автоматически." });
      yMin = null; yMax = null;
    }
    if (yMin !== null && yMax !== null && !(yMin < yMax)) {
      warnings.push({ code: "S0_BAD_Y_WINDOW", message: "Нижняя граница по y должна быть меньше верхней; диапазон y вычислен автоматически." });
      yMin = null; yMax = null;
    }

    var segment = null;
    var hasA = input.a !== undefined && input.a !== null && input.a !== "";
    var hasB = input.b !== undefined && input.b !== null && input.b !== "";
    if (hasA || hasB) {
      if (hasA && hasB) {
        var a = toNumber(input.a, NaN), b = toNumber(input.b, NaN);
        if (isFinite(a) && isFinite(b) && a < b) segment = { a: a, b: b };
        else warnings.push({ code: "S0_BAD_SEGMENT", message: "Отрезок задан некорректно: нужно a < b. Этап S11 пропущен." });
      } else {
        warnings.push({ code: "S0_PARTIAL_SEGMENT", message: "Задана только одна граница отрезка; S11 пропущен." });
      }
    }

    var tolerance = clamp(toNumber(input.tolerance, 1e-8), 1e-12, 1e-3);
    var gridSize = Math.round(clamp(toNumber(input.gridSize, 2000), 200, 20000));
    var language = input.language === "en" ? "en" : "ru";

    return {
      expr: expr, variable: variable,
      plotWindow: { xMin: xMin, xMax: xMax, yMin: yMin, yMax: yMax },
      segment: segment, tolerance: tolerance, gridSize: gridSize,
      language: language, paramsText: input.paramsText || input.parameters || "",
      warnings: warnings
    };
  }

  /* ---------- Производные ---------- */

  function numericD1(fn, x) {
    var h = 1e-5 * Math.max(1, Math.abs(x));
    var a = fn(x + h), b = fn(x - h);
    if (!C.isFiniteNumber(a) || !C.isFiniteNumber(b)) {
      h *= 10;
      a = fn(x + h); b = fn(x - h);
    }
    if (!C.isFiniteNumber(a) || !C.isFiniteNumber(b)) return NaN;
    return (a - b) / (2 * h);
  }

  function verifyDerivative(symbolicFn, fn, xMin, xMax, kind) {
    var ok = 0, total = 0;
    for (var i = 1; i <= 12; i++) {
      var x = xMin + ((xMax - xMin) * i) / 13;
      var expected = kind === "second" ? C.secondDifference(fn, x) : numericD1(fn, x);
      var actual = symbolicFn(x);
      if (!C.isFiniteNumber(expected) || !C.isFiniteNumber(actual)) continue;
      total++;
      var scale = Math.max(1, Math.abs(expected));
      if (Math.abs(actual - expected) <= 2e-3 * scale + 1e-7) ok++;
    }
    return total >= 4 && ok / total >= 0.6;
  }

  function buildDerivatives(ast, params, variable, fn, windowBounds) {
    var M = window.MathVizorMath;
    var d1ast = M.simplify(M.derivative(ast, variable));
    var d2ast = M.simplify(M.derivative(d1ast, variable));
    var d1fn = C.makeFn(d1ast, params, variable);
    var d2fn = C.makeFn(d2ast, params, variable);

    var d1mode = verifyDerivative(d1fn, fn, windowBounds.xMin, windowBounds.xMax, "first") ? "symbolic" : "numeric";
    var d2mode = verifyDerivative(d2fn, fn, windowBounds.xMin, windowBounds.xMax, "second") ? "symbolic" : "numeric";

    var d1Text = d1mode === "symbolic" ? M.nodeToString(d1ast) : "численная производная";
    var d2Text = d2mode === "symbolic" ? M.nodeToString(d2ast) : "численная вторая производная";

    return {
      d1ast: d1ast, d2ast: d2ast,
      d1fn: d1mode === "symbolic" ? d1fn : function (x) { return numericD1(fn, x); },
      d2fn: d2mode === "symbolic" ? d2fn : function (x) { return C.secondDifference(fn, x); },
      d1mode: d1mode, d2mode: d2mode,
      d1Text: d1Text, d2Text: d2Text
    };
  }

  /* ---------- S0 ---------- */

  function runS0(ctx) {
    var params = ctx.params;
    var rec = S.newStage("S0", "Разбор и валидация", "normalizer + recursive-descent parser + whitelist", { expr: params.expr });
    var parsed = C.parseInput(params.expr, params.variable);
    if (!parsed.ok) {
      S.failStage(rec, parsed.error.code, parsed.error.message, parsed.error.pos);
      S.addStep(rec,
        "Разбор выражения",
        "Введённая строка должна быть корректным математическим выражением.",
        "f(x) = …",
        "позиция ошибки: " + (parsed.error.pos + 1) + " (нумерация с 1)",
        parsed.error.message);
      return S.finish(rec);
    }
    ctx.parsed = parsed;
    ctx.ast = parsed.ast;
    ctx.fn = C.makeFn(parsed.ast, params.values, params.variable);

    var paramInfo = parseParameterText(params.paramsText, parsed.parameters);
    params.values = paramInfo.values;
    paramInfo.notes.forEach(function (n) {
      S.warn(rec, "S0_PARAMETER", n);
    });
    if (parsed.parameters.length) {
      parsed.parameters.forEach(function (name) {
        if (!(name in params.values)) params.values[name] = 1;
      });
      S.warn(rec, "S0_PARAMETERS", "В выражении есть параметры: " + parsed.parameters.join(", ") + ". Приняты значения: " +
        parsed.parameters.map(function (n) { return n + " = " + C.fmt(params.values[n], 4); }).join(", ") + ".");
    }

    var calls = C.collectCalls(parsed.ast, []).map(function (n) { return n.name; });
    var functions = [];
    calls.forEach(function (name) { if (functions.indexOf(name) === -1) functions.push(name); });

    var d = buildDerivatives(parsed.ast, params.values, params.variable, ctx.fn, params.plotWindow);
    ctx.d1ast = d.d1ast; ctx.d2ast = d.d2ast;
    ctx.d1fn = d.d1fn; ctx.d2fn = d.d2fn;
    ctx.d1mode = d.d1mode; ctx.d2mode = d.d2mode;
    ctx.d1Text = d.d1Text; ctx.d2Text = d.d2Text;

    rec.output = {
      source: parsed.text,
      variable: parsed.variable,
      parameters: parsed.parameters,
      parameterValues: params.values,
      functions: functions,
      derivative: d.d1Text,
      secondDerivative: d.d2Text,
      derivativeMode: d.d1mode,
      secondDerivativeMode: d.d2mode
    };
    rec.confidence = "exact";

    S.addStep(rec,
      "Нормализация",
      "Строка приводится к единой записи: убираются пробелы, Unicode-минус заменяется на дефис, π — на pi, ** — на ^.",
      parsed.text,
      parsed.notes.length ? parsed.notes.join("; ") : "дополнительных замен не потребовалось",
      "выражение готово к разбору");
    S.addStep(rec,
      "Разбор в дерево",
      "Рекурсивный спуск строит AST; вычисления идут только по дереву, без исполнения строки как кода.",
      "f(x) = " + parsed.text,
      "переменная: " + parsed.variable + "; параметры: " + (parsed.parameters.length ? parsed.parameters.join(", ") : "нет") +
        "; функции: " + (functions.length ? functions.join(", ") : "нет"),
      "AST построено, посторонних символов нет");
    S.addStep(rec,
      "Подготовка производных",
      "Первая и вторая производные находятся символьно, если это возможно; иначе используется численное дифференцирование.",
      "f′(x) = " + d.d1Text + "; f″(x) = " + d.d2Text,
      "режим f′: " + d.d1mode + "; режим f″: " + d.d2mode,
      "функции f, f′, f″ готовы");
    return S.finish(rec);
  }

  /* ---------- Пропущенные этапы ---------- */

  function skippedStage(id, title, method, reason, source) {
    var rec = S.newStage(id, title, method, {});
    rec.status = "skipped";
    rec.confidence = "unknown";
    rec.output = { reason: reason, source: source || null };
    S.addStep(rec, "Этап пропущен", reason, "—", "причина: " + (source || "предыдущий этап"), "пропущен");
    return S.finish(rec);
  }

  function skipAllAfter(trace, reason, source) {
    var defs = [
      ["S1", "Область определения", "constraint-propagation"],
      ["S2", "Множество значений", "sampling + limits"],
      ["S3", "Точки пересечения с осями", "root finding"],
      ["S4", "Интервалы знакопостоянства", "probe points"],
      ["S5", "Периодичность, чётность и нечётность", "finite-sample symmetry"],
      ["S6", "Точки разрыва и их классификация", "one-sided limits"],
      ["S7", "Интервалы монотонности и экстремумы", "derivative sign"],
      ["S8", "Интервалы выпуклости и точки перегиба", "second derivative"],
      ["S9", "Асимптоты графика", "limits"],
      ["S10", "Построение графика", "sampling"],
      ["S11", "Наибольшее и наименьшее значение на отрезке", "critical points + endpoints"]
    ];
    defs.forEach(function (d) {
      trace.stages.push(skippedStage(d[0], d[1], d[2], reason, source));
    });
  }

  function safeRun(id, title, method, fn) {
    try {
      return fn();
    } catch (e) {
      var rec = S.newStage(id, title, method, {});
      S.failStage(rec, id + "_INTERNAL", "Внутренняя ошибка этапа: " + (e && e.message ? e.message : String(e)));
      return S.finish(rec);
    }
  }

  /* ---------- Запуск ---------- */

  function runStudy(userInput) {
    var params = normalizeParams(userInput);
    var trace = {
      traceId: uid(),
      input: {
        expr: params.expr, variable: params.variable,
        plotWindow: params.plotWindow, segment: params.segment,
        tolerance: params.tolerance, gridSize: params.gridSize, language: params.language
      },
      startedAt: new Date().toISOString(),
      finishedAt: null,
      status: "running",
      stages: [],
      warnings: params.warnings.slice()
    };
    var ctx = {
      params: params,
      window: params.plotWindow,
      variable: params.variable,
      values: params.values || {}
    };

    var s0 = runS0(ctx);
    trace.stages.push(s0);
    if (s0.status === "failed") {
      skipAllAfter(trace, "этап S0 завершился ошибкой: " + s0.error.message, "S0");
      return finalize(trace, ctx);
    }

    var s1 = safeRun("S1", "Область определения", "constraint-propagation", function () { return S.stageS1(ctx); });
    trace.stages.push(s1);
    if (s1.status === "failed" || !s1.output || !s1.output.intervals || !s1.output.intervals.length) {
      var why = s1.status === "failed" ? s1.error.message : "область определения пуста";
      ["S2", "S3", "S4", "S5", "S6", "S7", "S8", "S9", "S10", "S11"].forEach(function (id) {
        trace.stages.push(skippedStage(id, stageTitle(id), stageMethod(id), "S1 не дал области определения: " + why, "S1"));
      });
      return finalize(trace, ctx);
    }
    ctx.domain = s1.output;

    var s2 = safeRun("S2", "Множество значений", "sampling + limits", function () { return S.stageS2(ctx); });
    trace.stages.push(s2);
    ctx.range = s2.output || {};

    var s3 = safeRun("S3", "Точки пересечения с осями", "root finding", function () { return S.stageS3(ctx); });
    trace.stages.push(s3);
    ctx.intercepts = s3.output || { xIntercepts: [], yIntercept: null };

    var s4 = safeRun("S4", "Интервалы знакопостоянства", "probe points", function () { return S.stageS4(ctx); });
    trace.stages.push(s4);
    ctx.signs = s4.output || {};

    var s5 = safeRun("S5", "Периодичность, чётность и нечётность", "finite-sample symmetry", function () { return S.stageS5(ctx); });
    trace.stages.push(s5);
    ctx.parity = s5.output ? s5.output.parity : "neither";
    ctx.periodicity = s5.output ? s5.output.periodicity : { isPeriodic: false, period: null };

    var s6 = safeRun("S6", "Точки разрыва и их классификация", "one-sided limits", function () { return S.stageS6(ctx); });
    trace.stages.push(s6);
    ctx.discontinuities = (s6.output && s6.output.discontinuities) || [];

    var s7 = safeRun("S7", "Интервалы монотонности и экстремумы", "derivative sign", function () { return A.stageS7(ctx); });
    trace.stages.push(s7);
    ctx.monotonicity = (s7.output && s7.output.monotonicity) || [];
    ctx.extrema = (s7.output && s7.output.extrema) || [];

    var s8 = safeRun("S8", "Интервалы выпуклости и точки перегиба", "second derivative", function () { return A.stageS8(ctx); });
    trace.stages.push(s8);
    ctx.convexity = (s8.output && s8.output.convexity) || [];
    ctx.inflections = (s8.output && s8.output.inflections) || [];

    var s9 = safeRun("S9", "Асимптоты графика", "limits", function () { return A.stageS9(ctx); });
    trace.stages.push(s9);
    ctx.asymptotes = (s9.output && s9.output.asymptotes) || [];

    var s10 = safeRun("S10", "Построение графика", "sampling", function () { return A.stageS10(ctx); });
    trace.stages.push(s10);
    ctx.plot = (s10.output && s10.output.plot) || null;

    var s11 = safeRun("S11", "Наибольшее и наименьшее значение на отрезке", "critical points + endpoints", function () { return A.stageS11(ctx); });
    trace.stages.push(s11);
    ctx.segmentExtrema = (s11.output && s11.output.segmentExtrema) || null;

    return finalize(trace, ctx);
  }

  function stageTitle(id) {
    return {
      S1: "Область определения", S2: "Множество значений", S3: "Точки пересечения с осями",
      S4: "Интервалы знакопостоянства", S5: "Периодичность, чётность и нечётность",
      S6: "Точки разрыва и их классификация", S7: "Интервалы монотонности и экстремумы",
      S8: "Интервалы выпуклости и точки перегиба", S9: "Асимптоты графика",
      S10: "Построение графика", S11: "Наибольшее и наименьшее значение на отрезке"
    }[id] || id;
  }

  function stageMethod(id) {
    return {
      S1: "constraint-propagation", S2: "sampling + limits", S3: "root finding",
      S4: "probe points", S5: "finite-sample symmetry", S6: "one-sided limits",
      S7: "derivative sign", S8: "second derivative", S9: "limits",
      S10: "sampling", S11: "critical points + endpoints"
    }[id] || "numeric";
  }

  function finalize(trace, ctx) {
    trace.finishedAt = new Date().toISOString();
    var failed = trace.stages.some(function (s) { return s.status === "failed"; });
    var partial = trace.stages.some(function (s) { return s.status === "partial"; });
    var skippedCore = trace.stages.some(function (s) {
      return s.status === "skipped" && s.id !== "S11";
    });
    trace.status = failed ? "failed" : (partial || skippedCore ? "partial" : "success");

    var explanations = NS.report ? NS.report.explain(trace) : [];
    var result = {
      status: trace.status,
      input: trace.input,
      parsed: ctx.parsed ? {
        source: ctx.parsed.text, variable: ctx.parsed.variable,
        parameters: ctx.parsed.parameters, variables: ctx.parsed.variables
      } : null,
      domain: ctx.domain || null,
      range: ctx.range || null,
      intercepts: ctx.intercepts || null,
      signs: ctx.signs || null,
      parity: ctx.parity || "neither",
      periodicity: ctx.periodicity || null,
      discontinuities: ctx.discontinuities || [],
      monotonicity: ctx.monotonicity || [],
      extrema: ctx.extrema || [],
      convexity: ctx.convexity || [],
      inflections: ctx.inflections || [],
      asymptotes: ctx.asymptotes || [],
      plot: ctx.plot || null,
      segmentExtrema: ctx.segmentExtrema || null,
      derivative: ctx.d1Text || "",
      secondDerivative: ctx.d2Text || "",
      trace: trace,
      explanations: explanations,
      warnings: trace.warnings.concat.apply(trace.warnings, trace.stages.map(function (s) { return s.warnings || []; }))
    };
    NS._lastResult = result;
    return result;
  }

  NS.study = runStudy;
  NS.normalizeParams = normalizeParams;
  NS.api = {
    study: function (params) {
      return Promise.resolve(runStudy(params));
    },
    health: function () {
      return Promise.resolve({ status: "ok", mode: "client-side", version: "2.0" });
    },
    lastTrace: function () {
      return NS._lastResult ? NS._lastResult.trace : null;
    }
  };
})(window.MathVizorStudy = window.MathVizorStudy || {});
