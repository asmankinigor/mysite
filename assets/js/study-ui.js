/* MathVizor Study — интерфейс страницы полного исследования. */
(function (NS) {
  "use strict";

  var C = NS.core;

  var EXAMPLES = [
    { label: "(x² − 1)/(x² − 4)", expr: "(x^2 - 1)/(x^2 - 4)", xMin: -6, xMax: 6, a: "", b: "" },
    { label: "x³ − 3x", expr: "x^3 - 3x", xMin: -4, xMax: 4, a: "", b: "" },
    { label: "x/(x² − 1)", expr: "x/(x^2 - 1)", xMin: -6, xMax: 6, a: "", b: "" },
    { label: "ln(x)", expr: "ln(x)", xMin: -1, xMax: 8, a: "", b: "" },
    { label: "sin(x)", expr: "sin(x)", xMin: -7, xMax: 7, a: "", b: "" },
    { label: "x + 1/x", expr: "x + 1/x", xMin: -6, xMax: 6, a: "", b: "" },
    { label: "exp(−x²)", expr: "exp(-x^2)", xMin: -4, xMax: 4, a: "", b: "" },
    { label: "abs(x)", expr: "abs(x)", xMin: -4, xMax: 4, a: "", b: "" },
    { label: "1/x²", expr: "1/x^2", xMin: -5, xMax: 5, a: "", b: "" },
    { label: "x³/(x² − 1)", expr: "x^3/(x^2 - 1)", xMin: -6, xMax: 6, a: "", b: "" },
    { label: "x² − 4 на [−1; 3]", expr: "x^2 - 4", xMin: -3, xMax: 4, a: -1, b: 3 },
    { label: "sin(1/x)", expr: "sin(1/x)", xMin: -2, xMax: 2, a: "", b: "" }
  ];

  var STATUS_RU = {
    success: "выполнено",
    partial: "частично",
    failed: "ошибка",
    skipped: "пропущено"
  };

  function esc(s) {
    return String(s === undefined || s === null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function statusPill(status) {
    return '<span class="status-pill status-' + esc(status) + '">' + esc(STATUS_RU[status] || status) + '</span>';
  }

  function readForm() {
    function val(id) {
      var el = document.getElementById(id);
      return el ? el.value.trim() : "";
    }
    return {
      expr: val("study-expr"),
      xMin: val("study-xmin"),
      xMax: val("study-xmax"),
      yMin: val("study-ymin"),
      yMax: val("study-ymax"),
      a: val("study-a"),
      b: val("study-b"),
      tolerance: val("study-tolerance"),
      gridSize: val("study-grid"),
      paramsText: val("study-params")
    };
  }

  function setField(id, value) {
    var el = document.getElementById(id);
    if (el) el.value = value === null || value === undefined ? "" : value;
  }

  function fillExample(example) {
    setField("study-expr", example.expr);
    setField("study-xmin", example.xMin);
    setField("study-xmax", example.xMax);
    setField("study-ymin", "");
    setField("study-ymax", "");
    setField("study-a", example.a);
    setField("study-b", example.b);
    setField("study-params", example.paramsText || "");
  }

  function statusBanner(result) {
    var cls = "study-banner study-banner-" + result.status;
    var text;
    if (result.status === "success") {
      text = "Исследование завершено: все этапы S1–S10 выполнены" + (result.input.segment ? ", S11 — для заданного отрезка" : "") + ".";
    } else if (result.status === "partial") {
      text = "Исследование завершено частично: часть этапов пропущена или уточнена численно. Пояснения сохранены для каждого этапа.";
    } else {
      var s0 = result.trace.stages[0];
      text = "Исследование не выполнено: " + (s0 && s0.error ? s0.error.message : "ошибка разбора") +
        (s0 && s0.error && typeof s0.error.pos === "number" ? " (позиция " + (s0.error.pos + 1) + ")" : "") + ".";
    }
    return '<div class="' + cls + '" role="status">' + esc(text) + '</div>';
  }

  function warningsBlock(result) {
    var seen = {}, list = [];
    (result.warnings || []).forEach(function (w) {
      var key = w.code + "|" + w.message;
      if (seen[key]) return;
      seen[key] = true;
      list.push(w);
    });
    if (!list.length) return "";
    return '<details class="study-warnings"><summary>Предупреждения (' + list.length + ')</summary><ul>' +
      list.map(function (w) { return '<li><code>' + esc(w.code) + '</code> ' + esc(w.message) + '</li>'; }).join("") +
      '</ul></details>';
  }

  function summaryCards(result) {
    var wanted = ["S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8", "S9", "S10"];
    if (result.input.segment) wanted.push("S11");
    var cards = wanted.map(function (id) {
      var stage = (result.trace.stages || []).filter(function (s) { return s.id === id; })[0];
      var explanation = (result.explanations || []).filter(function (e) { return e.stageId === id; })[0];
      if (!stage) return "";
      return '<article class="study-card status-' + esc(stage.status) + '">' +
        '<div class="study-card-head">' +
        '<span class="stage-badge">' + esc(id) + '</span>' +
        '<h3>' + esc(stage.title) + '</h3>' + statusPill(stage.status) +
        '</div>' +
        '<p>' + esc(explanation ? explanation.summary : "") + '</p>' +
        '<button type="button" class="text-link study-goto" data-stage="' + esc(id) + '">Пояснение ↓</button>' +
        '</article>';
    }).join("");
    return '<section class="study-block" aria-labelledby="study-summary-title">' +
      '<div class="study-block-head"><h2 id="study-summary-title">Сводка исследования</h2>' +
      '<div class="study-actions">' +
      '<button type="button" class="btn btn-light" id="study-export-md">Скачать отчёт .md</button>' +
      '<button type="button" class="btn btn-light" id="study-export-json">Скачать JSON</button>' +
      '</div></div>' +
      '<div class="study-cards">' + cards + '</div></section>';
  }

  function plotBlock(result) {
    if (!result.plot) {
      return '<section class="study-block"><h2>График</h2><p class="study-empty">Данные графика не построены.</p></section>';
    }
    return '<section class="study-block" aria-labelledby="study-plot-title">' +
      '<h2 id="study-plot-title">График</h2>' +
      '<div class="study-plot-wrap" id="study-plot"></div>' +
      '</section>';
  }

  function timeline(result) {
    var items = (result.explanations || []).map(function (e) {
      var blocks = (e.blocks || []).map(function (b, i) {
        return '<div class="study-step">' +
          '<h4>Шаг ' + (i + 1) + (b.what ? ': ' + esc(b.what) : '') + '</h4>' +
          '<dl>' +
          (b.why ? '<dt>Зачем</dt><dd>' + esc(b.why) + '</dd>' : '') +
          (b.formula ? '<dt>Формула</dt><dd><code>' + esc(b.formula) + '</code></dd>' : '') +
          (b.numbers ? '<dt>Числа</dt><dd>' + esc(b.numbers) + '</dd>' : '') +
          (b.result ? '<dt>Результат</dt><dd>' + esc(b.result) + '</dd>' : '') +
          '</dl></div>';
      }).join("");
      var warnings = (e.warnings || []).length
        ? '<ul class="study-stage-warnings">' + e.warnings.map(function (w) { return '<li>' + esc(w) + '</li>'; }).join("") + '</ul>'
        : "";
      return '<details class="study-stage status-' + esc(e.status) + '" id="expl-' + esc(e.stageId) + '"' +
        (e.status === "failed" ? ' open' : '') + '>' +
        '<summary><span class="stage-badge">' + esc(e.stageId) + '</span>' +
        '<span class="study-stage-title">' + esc(e.title) + '</span>' + statusPill(e.status) + '</summary>' +
        '<p class="study-stage-summary">' + esc(e.summary) + '</p>' +
        '<div class="study-steps">' + blocks + '</div>' +
        (e.caveats ? '<p class="study-caveat">' + esc(e.caveats) + '</p>' : '') +
        warnings +
        '</details>';
    }).join("");
    return '<section class="study-block" aria-labelledby="study-timeline-title">' +
      '<h2 id="study-timeline-title">Пояснения по этапам</h2>' +
      '<div class="study-timeline">' + items + '</div></section>';
  }

  function traceBlock(result) {
    var json = JSON.stringify(result.trace, null, 2);
    return '<section class="study-block"><details class="study-trace">' +
      '<summary>Trace (JSON) — журнал выполнения</summary>' +
      '<pre class="study-trace-pre">' + esc(json) + '</pre>' +
      '</details></section>';
  }

  function render(result) {
    var host = document.getElementById("study-result");
    var status = document.getElementById("study-status");
    status.hidden = true;
    host.hidden = false;
    var plot = plotBlock(result);
    host.innerHTML = statusBanner(result) + warningsBlock(result) + summaryCards(result) + plot + timeline(result) + traceBlock(result);

    if (result.plot) {
      var plotHost = document.getElementById("study-plot");
      try {
        NS.plot.mount(plotHost, result.plot, { label: result.input.expr });
      } catch (e) {
        plotHost.innerHTML = '<p class="study-empty">Не удалось построить график: ' + esc(e.message) + '</p>';
      }
    }

    Array.prototype.forEach.call(host.querySelectorAll(".study-goto"), function (button) {
      button.addEventListener("click", function () {
        var id = button.getAttribute("data-stage");
        var details = document.getElementById("expl-" + id);
        if (details) {
          details.open = true;
          details.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      });
    });

    document.getElementById("study-export-md").addEventListener("click", function () {
      download("mathvizor-study.md", NS.report.toMarkdown(result), "text/markdown;charset=utf-8");
    });
    document.getElementById("study-export-json").addEventListener("click", function () {
      download("mathvizor-study.json", NS.report.toJSON(result), "application/json;charset=utf-8");
    });

    if (result.status === "failed") {
      var s0 = result.trace.stages[0];
      var input = document.getElementById("study-expr");
      if (s0 && s0.error && typeof s0.error.pos === "number") {
        input.setAttribute("aria-invalid", "true");
        input.focus();
        try { input.setSelectionRange(s0.error.pos, s0.error.pos); } catch (e) { /* noop */ }
      }
    } else {
      document.getElementById("study-expr").removeAttribute("aria-invalid");
    }
  }

  function download(filename, text, type) {
    var blob = new Blob([text], { type: type || "text/plain;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function runTestsUI() {
    var out = document.getElementById("study-test-output");
    if (!out) return;
    out.hidden = false;
    out.innerHTML = '<p class="study-test-loading">Выполняется самопроверка по 16 тест-кейсам…</p>';
    setTimeout(function () {
      var tests;
      try {
        tests = NS.runTests();
      } catch (e) {
        out.innerHTML = '<p class="study-empty">Самопроверка не запустилась: ' + esc(e.message) + '</p>';
        return;
      }
      var passed = tests.filter(function (t) { return t.passed; }).length;
      out.innerHTML = '<h2>Самопроверка: ' + passed + ' из ' + tests.length + '</h2>' +
        '<p class="field-hint">Проверяются тест-кейсы §12 ТЗ и инварианты INV-1…INV-7. Запуск полностью локальный.</p>' +
        '<div class="study-test-list">' + tests.map(function (t) {
          return '<details class="study-test ' + (t.passed ? "is-pass" : "is-fail") + '">' +
            '<summary>' + (t.passed ? "✓" : "✗") + ' ' + esc(t.name) + '</summary>' +
            '<ul>' + t.checks.map(function (c) {
              return '<li class="' + (c.ok ? "ok" : "bad") + '">' + (c.ok ? "✓" : "✗") + ' ' + esc(c.label) + '</li>';
            }).join("") + '</ul></details>';
        }).join("") + '</div>';
    }, 40);
  }

  function initStudy() {
    var form = document.getElementById("study-form");
    if (!form) return;
    var status = document.getElementById("study-status");
    var resultHost = document.getElementById("study-result");
    var submit = form.querySelector('button[type="submit"]');
    var exampleIndex = 0;

    form.addEventListener("submit", function (event) {
      event.preventDefault();
      var data = readForm();
      if (!data.expr) {
        status.hidden = false;
        status.className = "study-status study-status-error";
        status.textContent = "Введите функцию, например (x^2 - 1)/(x^2 - 4).";
        document.getElementById("study-expr").focus();
        return;
      }
      status.hidden = false;
      status.className = "study-status";
      status.innerHTML = '<span class="study-spinner" aria-hidden="true"></span> Исследование выполняется: S0 → S10…';
      submit.disabled = true;
      resultHost.hidden = true;
      setTimeout(function () {
        var result;
        try {
          result = NS.study(data);
        } catch (e) {
          status.className = "study-status study-status-error";
          status.textContent = "Внутренняя ошибка: " + e.message;
          submit.disabled = false;
          return;
        }
        submit.disabled = false;
        render(result);
        resultHost.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 30);
    });

    form.addEventListener("reset", function () {
      resultHost.hidden = true;
      resultHost.innerHTML = "";
      status.hidden = true;
      status.className = "study-status";
      var out = document.getElementById("study-test-output");
      if (out) { out.hidden = true; out.innerHTML = ""; }
      document.getElementById("study-expr").removeAttribute("aria-invalid");
    });

    var examplesButton = document.getElementById("study-examples");
    if (examplesButton) {
      examplesButton.addEventListener("click", function () {
        var example = EXAMPLES[exampleIndex % EXAMPLES.length];
        exampleIndex++;
        fillExample(example);
        examplesButton.textContent = "Пример: " + example.label;
        document.getElementById("study-expr").focus();
      });
    }

    var testsButton = document.getElementById("study-tests");
    if (testsButton) testsButton.addEventListener("click", runTestsUI);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initStudy);
  } else {
    initStudy();
  }
})(window.MathVizorStudy = window.MathVizorStudy || {});
