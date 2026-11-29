/* MathVizor Study — самопроверка по тест-кейсам §12 ТЗ. */
(function (NS) {
  "use strict";

  var C = NS.core;

  function approx(a, b, tol) {
    tol = tol === undefined ? 2e-2 : tol;
    if (!C.isFiniteNumber(a) || !C.isFiniteNumber(b)) return false;
    return Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));
  }

  function hasPoint(list, x, y, tol) {
    return (list || []).some(function (p) {
      return approx(p.x, x, tol === undefined ? 2e-2 : tol) &&
        (y === undefined || approx(p.y, y, tol === undefined ? 2e-2 : tol));
    });
  }

  function hasAsymptote(list, type, value) {
    return (list || []).some(function (a) {
      if (a.type !== type) return false;
      if (type === "vertical") return approx(a.at, value, 2e-2);
      if (type === "horizontal") return approx(a.value, value, 2e-2);
      if (type === "oblique") return approx(a.k, value.k, 2e-2) && approx(a.b, value.b, 2e-2);
      return false;
    });
  }

  function inDomain(result, x) {
    return result.domain ? C.domainContains(result.domain, x, 1e-6) : false;
  }

  function stage(result, id) {
    return (result.trace.stages || []).filter(function (s) { return s.id === id; })[0] || null;
  }

  function check(ok, label) {
    return { ok: !!ok, label: label };
  }

  function invariants(result) {
    var out = [];
    var stages = result.trace.stages || [];
    var explanations = result.explanations || [];
    out.push(check(explanations.length === stages.length, "INV-4: пояснений столько же, сколько этапов"));
    var ids = stages.map(function (s) { return s.id; });
    var core = ["S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8", "S9", "S10"];
    out.push(check(core.every(function (id) { return ids.indexOf(id) !== -1; }), "INV-1: присутствуют S1–S10"));
    out.push(check(explanations.every(function (e) { return e.blocks.length > 0 || e.status !== "success"; }), "Пояснения содержат шаги"));

    /* INV-2: этапы идут строго по возрастанию номера, пояснения — в том же порядке. */
    var nums = ids.map(function (id) { return parseInt(String(id).replace(/\D/g, ""), 10); });
    var ordered = nums.every(function (n, i) { return i === 0 || n > nums[i - 1]; });
    out.push(check(ordered, "INV-2: этапы идут по порядку S0→S11"));
    out.push(check(explanations.every(function (e, i) { return e.stageId === ids[i]; }), "INV-4: пояснения привязаны к своим этапам"));

    /* INV-6: численный или неопределённый результат не выдаётся за точный. */
    out.push(check(stages.every(function (s) {
      return ["exact", "numeric", "unknown"].indexOf(s.confidence) !== -1;
    }), "INV-6: у каждого этапа указана достоверность"));
    out.push(check(explanations.every(function (e, i) {
      var s = stages[i];
      if (!s || s.status !== "success" || s.confidence !== "numeric") return true;
      return /численн|погрешност|Достоверность/i.test(e.caveats || "");
    }), "INV-6: у численных этапов есть оговорка о погрешности"));

    /* INV-5: в пояснения не попадают неопределённые числа. */
    out.push(check(explanations.every(function (e) {
      var text = (e.summary || "") + (e.caveats || "") +
        (e.blocks || []).map(function (b) { return b.numbers + b.result; }).join("");
      return !/NaN|undefined|Infinity/.test(text);
    }), "INV-5: в пояснениях нет NaN/undefined"));

    /* INV-3/INV-7: выражение разбирается, а не исполняется как код. */
    out.push(check(!/\beval\s*\(|new\s+Function\s*\(/.test(String(C.parseInput)), "INV-7: парсер не использует eval/new Function"));

    return out;
  }

  function caseResult(name, input, buildChecks) {
    var result;
    try {
      result = NS.study(Object.assign({ gridSize: 700, tolerance: 1e-8 }, input));
    } catch (e) {
      return { name: name, passed: false, checks: [check(false, "Исключение: " + e.message)], result: null };
    }
    var checks = [];
    try {
      checks = buildChecks(result) || [];
    } catch (e) {
      checks.push(check(false, "Ошибка проверки: " + e.message));
    }
    checks = checks.concat(invariants(result));
    return {
      name: name, passed: checks.every(function (c) { return c.ok; }),
      checks: checks, result: result
    };
  }

  function runTests() {
    var tests = [];

    tests.push(caseResult("1. (x^2 − 1)/(x^2 − 4)", { expr: "(x^2 - 1)/(x^2 - 4)" }, function (r) {
      return [
        check(!inDomain(r, 2) && !inDomain(r, -2) && inDomain(r, 0), "D(f): x ≠ ±2"),
        check(r.parity === "even", "функция чётная"),
        check(r.discontinuities.some(function (d) { return approx(d.x, 2) && d.type === "pole"; }) &&
          r.discontinuities.some(function (d) { return approx(d.x, -2) && d.type === "pole"; }), "разрывы II рода в ±2"),
        check(hasAsymptote(r.asymptotes, "vertical", 2) && hasAsymptote(r.asymptotes, "vertical", -2), "вертикальные асимптоты x = ±2"),
        check(hasAsymptote(r.asymptotes, "horizontal", 1), "горизонтальная асимптота y = 1"),
        check(hasPoint(r.extrema, 0, 0.25) && r.extrema.some(function (e) { return approx(e.x, 0) && e.type === "max"; }), "максимум в x = 0"),
        check(r.inflections.length === 0, "точек перегиба нет")
      ];
    }));

    tests.push(caseResult("2. x^3 − 3x", { expr: "x^3 - 3x" }, function (r) {
      return [
        check(inDomain(r, -100) && inDomain(r, 0) && inDomain(r, 100), "D(f) = ℝ"),
        check(r.parity === "odd", "функция нечётная"),
        check(hasPoint(r.intercepts.xIntercepts, 0, 0) && hasPoint(r.intercepts.xIntercepts, Math.sqrt(3), 0) &&
          hasPoint(r.intercepts.xIntercepts, -Math.sqrt(3), 0), "корни 0, ±√3"),
        check(hasPoint(r.extrema, -1, 2) && r.extrema.some(function (e) { return approx(e.x, -1) && e.type === "max"; }), "max (−1; 2)"),
        check(hasPoint(r.extrema, 1, -2) && r.extrema.some(function (e) { return approx(e.x, 1) && e.type === "min"; }), "min (1; −2)"),
        check(hasPoint(r.inflections, 0, 0), "перегиб (0; 0)"),
        check(r.asymptotes.length === 0, "асимптот нет")
      ];
    }));

    tests.push(caseResult("3. x/(x^2 − 1)", { expr: "x/(x^2 - 1)" }, function (r) {
      return [
        check(r.parity === "odd", "функция нечётная"),
        check(r.discontinuities.some(function (d) { return approx(d.x, 1); }) &&
          r.discontinuities.some(function (d) { return approx(d.x, -1); }), "разрывы в ±1"),
        check(hasAsymptote(r.asymptotes, "vertical", 1) && hasAsymptote(r.asymptotes, "vertical", -1), "вертикальные асимптоты x = ±1"),
        check(hasAsymptote(r.asymptotes, "horizontal", 0), "горизонтальная асимптота y = 0"),
        check(hasPoint(r.inflections, 0, 0), "перегиб (0; 0)"),
        check(r.extrema.length === 0, "экстремумов нет (f′ < 0 на D(f))")
      ];
    }));

    tests.push(caseResult("4. ln(x)", { expr: "ln(x)" }, function (r) {
      return [
        check(inDomain(r, 1) && !inDomain(r, 0) && !inDomain(r, -1), "D(f) = (0; +∞)"),
        check(r.range && r.range.intervals.some(function (d) { return d.from === -Infinity && d.to === Infinity; }), "E(f) = ℝ"),
        check(hasPoint(r.intercepts.xIntercepts, 1, 0), "корень x = 1"),
        check(hasAsymptote(r.asymptotes, "vertical", 0), "вертикальная асимптота x = 0"),
        check(r.convexity.some(function (d) { return d.direction === "up"; }), "выпуклость вверх"),
        check(r.parity === "neither" && r.periodicity && !r.periodicity.isPeriodic, "нет чётности и периодичности")
      ];
    }));

    tests.push(caseResult("5. sin(x)", { expr: "sin(x)" }, function (r) {
      var range = r.range && r.range.intervals[0];
      return [
        check(inDomain(r, -100) && inDomain(r, 100), "D(f) = ℝ"),
        check(range && approx(range.from, -1, 5e-2) && approx(range.to, 1, 5e-2), "E(f) ≈ [−1; 1]"),
        check(r.parity === "odd", "функция нечётная"),
        check(r.periodicity && r.periodicity.isPeriodic && approx(r.periodicity.period, 2 * Math.PI, 1e-3), "период 2π"),
        check(hasPoint(r.intercepts.xIntercepts, 0, 0) && hasPoint(r.intercepts.xIntercepts, Math.PI, 0), "корни πk"),
        check(hasPoint(r.extrema, Math.PI / 2, 1) && hasPoint(r.extrema, -Math.PI / 2, -1), "экстремумы π/2 + πk"),
        check(hasPoint(r.inflections, 0, 0), "перегибы πk"),
        check(r.asymptotes.length === 0, "асимптот нет")
      ];
    }));

    tests.push(caseResult("6. x + 1/x", { expr: "x + 1/x" }, function (r) {
      return [
        check(r.parity === "odd", "функция нечётная"),
        check(r.discontinuities.some(function (d) { return approx(d.x, 0); }), "разрыв x = 0"),
        check(hasAsymptote(r.asymptotes, "oblique", { k: 1, b: 0 }), "наклонная асимптота y = x"),
        check(hasPoint(r.extrema, -1, -2) && hasPoint(r.extrema, 1, 2), "max (−1; −2), min (1; 2)"),
        check(r.inflections.length === 0, "перегибов нет")
      ];
    }));

    tests.push(caseResult("7. exp(−x^2)", { expr: "exp(-x^2)" }, function (r) {
      var range = r.range && r.range.intervals[0];
      return [
        check(r.parity === "even", "функция чётная"),
        check(range && range.to >= 1 - 1e-3 && range.from <= 1e-6, "E(f) ≈ (0; 1]"),
        check(hasPoint(r.extrema, 0, 1) && r.extrema.some(function (e) { return approx(e.x, 0) && e.type === "max"; }), "max (0; 1)"),
        check(hasPoint(r.inflections, 1 / Math.sqrt(2), Math.exp(-0.5)) && hasPoint(r.inflections, -1 / Math.sqrt(2), Math.exp(-0.5)), "перегибы ±1/√2"),
        check(hasAsymptote(r.asymptotes, "horizontal", 0), "горизонтальная асимптота y = 0")
      ];
    }));

    tests.push(caseResult("8. abs(x)", { expr: "abs(x)" }, function (r) {
      return [
        check(r.parity === "even", "функция чётная"),
        check(inDomain(r, -5) && inDomain(r, 0) && inDomain(r, 5), "D(f) = ℝ"),
        check(hasPoint(r.extrema, 0, 0) && r.extrema.some(function (e) { return approx(e.x, 0) && e.type === "min"; }), "min (0; 0)"),
        check(r.asymptotes.length === 0, "асимптот нет"),
        check(r.convexity.some(function (d) { return d.direction === "down"; }), "выпуклость вниз")
      ];
    }));

    tests.push(caseResult("9. 1/x^2", { expr: "1/x^2" }, function (r) {
      var range = r.range && r.range.intervals[0];
      return [
        check(r.parity === "even", "функция чётная"),
        check(r.discontinuities.some(function (d) { return approx(d.x, 0) && d.type === "pole"; }), "разрыв II рода x = 0"),
        check(range && range.from === 0 && range.to === Infinity, "E(f) = (0; +∞)"),
        check(hasAsymptote(r.asymptotes, "vertical", 0) && hasAsymptote(r.asymptotes, "horizontal", 0), "асимптоты x = 0, y = 0"),
        check(r.convexity.some(function (d) { return d.direction === "down"; }), "выпуклость вниз")
      ];
    }));

    tests.push(caseResult("10. x^3/(x^2 − 1)", { expr: "x^3/(x^2 - 1)" }, function (r) {
      return [
        check(r.parity === "odd", "функция нечётная"),
        check(r.discontinuities.some(function (d) { return approx(d.x, 1); }) &&
          r.discontinuities.some(function (d) { return approx(d.x, -1); }), "разрывы ±1"),
        check(hasAsymptote(r.asymptotes, "oblique", { k: 1, b: 0 }), "наклонная асимптота y = x"),
        check(hasPoint(r.inflections, 0, 0), "перегиб (0; 0)"),
        check(hasPoint(r.extrema, Math.sqrt(3), 1.5 * Math.sqrt(3)) &&
          hasPoint(r.extrema, -Math.sqrt(3), -1.5 * Math.sqrt(3)), "экстремумы ±√3")
      ];
    }));

    tests.push(caseResult("11. 7", { expr: "7" }, function (r) {
      var range = r.range && r.range.intervals[0];
      return [
        check(inDomain(r, -10) && inDomain(r, 10), "D(f) = ℝ"),
        check(range && approx(range.from, 7) && approx(range.to, 7), "E(f) = {7}"),
        check((r.intercepts.xIntercepts || []).length === 0, "корней нет"),
        check(r.parity === "even", "функция чётная"),
        check(r.periodicity && r.periodicity.isPeriodic && r.periodicity.period === null, "период любой"),
        check(hasAsymptote(r.asymptotes, "horizontal", 7), "горизонтальная асимптота y = 7")
      ];
    }));

    tests.push(caseResult("12. sqrt(−x)", { expr: "sqrt(-x)" }, function (r) {
      var range = r.range && r.range.intervals[0];
      return [
        check(inDomain(r, -1) && inDomain(r, 0) && !inDomain(r, 1), "D(f) = (−∞; 0]"),
        check(range && range.from === 0 && range.to === Infinity, "E(f) = [0; +∞)"),
        check(hasPoint(r.intercepts.xIntercepts, 0, 0), "корень x = 0"),
        check(!hasAsymptote(r.asymptotes, "vertical", 0), "x = 0 — граница области, не асимптота")
      ];
    }));

    tests.push(caseResult("13. x +", { expr: "x +" }, function (r) {
      var s0 = stage(r, "S0");
      return [
        check(r.status === "failed", "статус failed"),
        check(s0 && s0.error && s0.error.code === "E1_SYNTAX", "S0: E1_SYNTAX"),
        check(s0 && s0.error && typeof s0.error.pos === "number", "позиция ошибки записана"),
        check(r.trace.stages.filter(function (s) { return s.id !== "S0"; }).every(function (s) { return s.status === "skipped"; }), "S1–S11 пропущены"),
        check(r.explanations.length === r.trace.stages.length, "пояснения есть и для пропущенных этапов")
      ];
    }));

    tests.push(caseResult("14. __import__('os')", { expr: "__import__('os')" }, function (r) {
      var s0 = stage(r, "S0");
      return [
        check(r.status === "failed", "статус failed"),
        check(s0 && s0.error && s0.error.code === "E1_UNSAFE", "S0: E1_UNSAFE"),
        check(typeof window.__import__ === "undefined", "код не исполняется")
      ];
    }));

    tests.push(caseResult("15. sin(1/x)", { expr: "sin(1/x)" }, function (r) {
      var d = r.discontinuities.filter(function (x) { return approx(x.x, 0, 1e-3); })[0];
      return [
        check(!inDomain(r, 0), "0 не входит в D(f)"),
        check(!!d && (d.type === "essential" || d.type === "unknown"), "разрыв/колебание в 0"),
        check(!hasAsymptote(r.asymptotes, "vertical", 0), "вертикальной асимптоты в 0 нет"),
        check((stage(r, "S6").warnings || []).some(function (w) { return w.code === "S6_LIMIT_UNSTABLE"; }) ||
          (d && d.type === "essential"), "предупреждение о неустойчивости предела")
      ];
    }));

    tests.push(caseResult("16. x^2 − 4 на [−1; 3]", { expr: "x^2 - 4", a: -1, b: 3 }, function (r) {
      var s11 = stage(r, "S11");
      return [
        check(s11 && s11.status === "success", "S11 выполнен"),
        check(r.segmentExtrema && approx(r.segmentExtrema.max.x, 3) && approx(r.segmentExtrema.max.y, 5), "max f(3) = 5"),
        check(r.segmentExtrema && approx(r.segmentExtrema.min.x, 0) && approx(r.segmentExtrema.min.y, -4), "min f(0) = −4"),
        check(r.segmentExtrema && r.segmentExtrema.candidates.length >= 3, "кандидаты перечислены")
      ];
    }));

    return tests;
  }

  NS.runTests = runTests;
})(window.MathVizorStudy = window.MathVizorStudy || {});
