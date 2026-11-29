/* MathVizor Study — детерминированный генератор пояснений из Trace. */
(function (NS) {
  "use strict";

  var C = NS.core;

  function list(items, empty) {
    return items && items.length ? items.join(", ") : (empty || "—");
  }

  function signIntervalsText(intervals, sign) {
    return intervals.filter(function (d) { return d.sign === sign; }).map(function (d) {
      return C.fmtInterval(d.from, d.to, true, true);
    }).join(", ");
  }

  function summaryFor(stage) {
    var o = stage.output || {};
    switch (stage.id) {
      case "S0":
        if (stage.status === "failed") return stage.error ? stage.error.message : "Разбор не удался.";
        return "Введено: " + (o.source || "—") + ". Переменная: " + (o.variable || "x") +
          ". Параметры: " + (o.parameters && o.parameters.length ? o.parameters.join(", ") : "нет") +
          ". Производные: " + (o.derivativeMode === "symbolic" ? "символьно" : "численно") + ".";
      case "S1":
        return "D(f) = " + (o.text || "—") + ". Выколотых точек: " + ((o.excludedPoints || []).length) + ".";
      case "S2":
        return "E(f) = " + (o.text || "—") + (o.confidence === "numeric" ? " (численная оценка)." : ".");
      case "S3": {
        var xs = (o.xIntercepts || []).map(function (r) { return C.fmt(r.x, 4); });
        var y = o.yIntercept ? "y = " + C.fmt(o.yIntercept.y, 4) : "точек с Oy нет";
        return "С осью Ox: " + (xs.length ? xs.slice(0, 6).join(", ") + (xs.length > 6 ? " …" : "") : "корней нет") +
          " (всего " + xs.length + "). С осью Oy: " + y + ".";
      }
      case "S4": {
        var pos = signIntervalsText(o.signIntervals || [], "+");
        var neg = signIntervalsText(o.signIntervals || [], "−");
        return "f(x) > 0: " + (pos || "нет промежутков") + ". f(x) < 0: " + (neg || "нет промежутков") + ".";
      }
      case "S5": {
        var p = o.periodicity || {};
        var par = o.parity === "even" ? "чётная" : (o.parity === "odd" ? "нечётная" : "ни чётная, ни нечётная");
        var per = p.isPeriodic ? (p.period ? "период T = " + C.fmt(p.period, 6) : "период любой") : "не периодична или период не подтверждён";
        return "Функция " + par + "; " + per + ".";
      }
      case "S6": {
        var ds = o.discontinuities || [];
        if (!ds.length) return "Точек разрыва не найдено.";
        return "Точек разрыва: " + ds.length + ". " + ds.slice(0, 5).map(function (d) {
          return "x = " + C.fmt(d.x, 4) + " — " + typeName(d.type);
        }).join("; ") + (ds.length > 5 ? " …" : "") + ".";
      }
      case "S7": {
        var ext = o.extrema || [];
        var inc = (o.monotonicity || []).filter(function (m) { return m.direction === "increasing"; })
          .map(function (m) { return C.fmtInterval(m.from, m.to, true, true); });
        var dec = (o.monotonicity || []).filter(function (m) { return m.direction === "decreasing"; })
          .map(function (m) { return C.fmtInterval(m.from, m.to, true, true); });
        return "Возрастает: " + (inc.slice(0, 4).join(", ") || "нет") + ". Убывает: " + (dec.slice(0, 4).join(", ") || "нет") +
          ". Экстремумы: " + (ext.length ? ext.slice(0, 5).map(function (e) {
            return C.fmtPoint(e.x, e.y) + " (" + (e.type === "max" ? "max" : "min") + ")";
          }).join(", ") + (ext.length > 5 ? " …" : "") : "нет") + ".";
      }
      case "S8": {
        var down = (o.convexity || []).filter(function (d) { return d.direction === "down"; })
          .map(function (d) { return C.fmtInterval(d.from, d.to, true, true); });
        var up = (o.convexity || []).filter(function (d) { return d.direction === "up"; })
          .map(function (d) { return C.fmtInterval(d.from, d.to, true, true); });
        var infl = o.inflections || [];
        return "Выпуклая вниз: " + (down.slice(0, 4).join(", ") || "нет") + ". Выпуклая вверх: " + (up.slice(0, 4).join(", ") || "нет") +
          ". Перегибы: " + (infl.length ? infl.slice(0, 5).map(function (p) { return C.fmtPoint(p.x, p.y); }).join(", ") + (infl.length > 5 ? " …" : "") : "нет") + ".";
      }
      case "S9": {
        var as = o.asymptotes || [];
        return as.length ? "Асимптоты: " + as.map(function (a) { return a.equation; }).join(", ") + "." : "Асимптот нет.";
      }
      case "S10":
        return o.plot ? "Построено серий: " + o.plot.series.length + "; маркеров: " + o.plot.markers.length +
          "; линий асимптот: " + o.plot.asymptoteLines.length + "." : "Данные графика не построены.";
      case "S11":
        if (stage.status === "skipped") return "Этап пропущен: " + ((o.reason) || "отрезок не задан") + ".";
        if (o.segmentExtrema) {
          return "max = " + C.fmtPoint(o.segmentExtrema.max.x, o.segmentExtrema.max.y) +
            "; min = " + C.fmtPoint(o.segmentExtrema.min.x, o.segmentExtrema.min.y) + ".";
        }
        return "Значения на отрезке не найдены.";
      default:
        return "";
    }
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

  function explain(trace) {
    return (trace.stages || []).map(function (stage) {
      var blocks = (stage.steps || []).map(function (s) {
        return {
          what: s.what || "", why: s.why || "", formula: s.formula || "",
          numbers: s.numbers || "", result: s.result || ""
        };
      });
      var caveats = "";
      if (stage.status === "skipped") {
        caveats = "Этап не выполнялся: " + ((stage.output && stage.output.reason) || "причина не записана") + ".";
      } else if (stage.status === "failed") {
        caveats = "Этап завершился ошибкой " + (stage.error ? stage.error.code : "") + ". " +
          (stage.error ? stage.error.message : "");
      } else if (stage.confidence === "numeric") {
        caveats = "Результат получен численно; возможна погрешность, указанная в предупреждениях этапа.";
      } else if (stage.confidence === "unknown") {
        caveats = "Достоверность результата не установлена.";
      }
      if (stage.id === "S5" && stage.status === "success") {
        caveats += " Периодичность и чётность проверены на конечной выборке точек.";
      }
      if (stage.id === "S2" && stage.output && stage.output.note) {
        caveats += " " + stage.output.note;
      }
      return {
        stageId: stage.id,
        title: stage.title,
        status: stage.status,
        summary: summaryFor(stage),
        blocks: blocks,
        caveats: caveats.trim(),
        warnings: (stage.warnings || []).map(function (w) { return w.code + ": " + w.message; })
      };
    });
  }

  function toMarkdown(result) {
    var lines = [];
    lines.push("# Полное исследование функции");
    lines.push("");
    lines.push("**Ввод:** `" + (result.input.expr || "") + "`");
    lines.push("");
    lines.push("**Статус:** " + result.status);
    lines.push("");
    lines.push("| Этап | Название | Статус | Краткий итог |");
    lines.push("|---|---|---|---|");
    (result.explanations || []).forEach(function (e) {
      lines.push("| " + e.stageId + " | " + e.title + " | " + e.status + " | " + e.summary.replace(/\|/g, "\\|") + " |");
    });
    lines.push("");
    (result.explanations || []).forEach(function (e) {
      lines.push("## " + e.stageId + ". " + e.title);
      lines.push("");
      lines.push("**Статус:** " + e.status + ". " + e.summary);
      lines.push("");
      (e.blocks || []).forEach(function (b, i) {
        lines.push("### Шаг " + (i + 1) + (b.what ? ": " + b.what : ""));
        lines.push("");
        if (b.why) lines.push("- **Зачем:** " + b.why);
        if (b.formula) lines.push("- **Формула:** `" + b.formula + "`");
        if (b.numbers) lines.push("- **Числа:** " + b.numbers);
        if (b.result) lines.push("- **Результат:** " + b.result);
        lines.push("");
      });
      if (e.caveats) {
        lines.push("> " + e.caveats);
        lines.push("");
      }
      if (e.warnings && e.warnings.length) {
        e.warnings.forEach(function (w) { lines.push("- ⚠ " + w); });
        lines.push("");
      }
    });
    return lines.join("\n");
  }

  function toJSON(result) {
    return JSON.stringify({
      input: result.input,
      status: result.status,
      stages: (result.trace.stages || []).map(function (s) {
        return {
          id: s.id, title: s.title, status: s.status, method: s.method,
          confidence: s.confidence, output: s.output, warnings: s.warnings, error: s.error
        };
      }),
      explanations: result.explanations,
      trace: result.trace
    }, null, 2);
  }

  NS.report = {
    explain: explain,
    summaryFor: summaryFor,
    toMarkdown: toMarkdown,
    toJSON: toJSON
  };
})(window.MathVizorStudy = window.MathVizorStudy || {});
