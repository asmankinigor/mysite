/* MathVizor Study — ядро полного исследования функции (S0–S6).
   Работает без eval/new Function; AST — единственный источник вычислений. */
(function (NS) {
  "use strict";

  var FUNC_NAMES = [
    "arcsin", "arccos", "arctan", "asin", "acos", "atan",
    "sinh", "cosh", "tanh", "sin", "cos", "tan", "cot",
    "sqrt", "root", "exp", "log10", "log2", "log", "ln", "lg",
    "abs", "sign", "floor", "ceil", "pow", "min", "max", "hypot"
  ];
  var CONSTS = { pi: Math.PI, e: Math.E };

  /* ---------- Форматирование чисел ---------- */

  function round(v, d) {
    var k = Math.pow(10, d === undefined ? 4 : d);
    return Math.round(v * k) / k;
  }

  function fmt(v, d) {
    if (typeof v !== "number" || !isFinite(v)) {
      if (v === Infinity) return "+∞";
      if (v === -Infinity) return "−∞";
      return "—";
    }
    if (Math.abs(v) < 1e-12) v = 0;
    var r = round(v, d === undefined ? 4 : d);
    return String(r).replace("-", "−");
  }

  function fmtPoint(x, y) {
    return "(" + fmt(x, 4) + "; " + fmt(y, 4) + ")";
  }

  function fmtInterval(from, to, openLeft, openRight) {
    var left = from === -Infinity ? "−∞" : fmt(from, 4);
    var right = to === Infinity ? "+∞" : fmt(to, 4);
    return (openLeft ? "(" : "[") + left + "; " + right + (openRight ? ")" : "]");
  }

  function plural(n, one, few, many) {
    var a = Math.abs(n) % 100, b = a % 10;
    if (a > 10 && a < 20) return many;
    if (b > 1 && b < 5) return few;
    if (b === 1) return one;
    return many;
  }

  /* ---------- Нормализация ---------- */

  function normalizeInput(raw) {
    var notes = [];
    var original = String(raw == null ? "" : raw);
    var s = original.trim();
    if (!s) return { text: "", notes: notes, unsafe: null };

    s = s
      .replace(/[\u2212\u2013\u2014]/g, "-")
      .replace(/[\u00d7\u2217\u22c5\u2022]/g, "*")
      .replace(/\u00f7/g, "/")
      .replace(/\u03c0/g, "pi")
      .replace(/\u221a/g, "sqrt")
      .replace(/\u00b2/g, "^2").replace(/\u00b3/g, "^3")
      .replace(/\u2070/g, "^0").replace(/\u00b9/g, "^1")
      .replace(/\u2074/g, "^4").replace(/\u2075/g, "^5")
      .replace(/\u2076/g, "^6").replace(/\u2077/g, "^7")
      .replace(/\u2078/g, "^8").replace(/\u2079/g, "^9")
      .replace(/\*\*/g, "^")
      .replace(/(\d),(\d)/g, "$1.$2")
      .replace(/\s+/g, "")
      .toLowerCase();

    var assign = s.match(/^(?:y|f\(x\)|g\(x\)|h\(x\))=/);
    if (assign) {
      notes.push("левая часть «" + assign[0] + "» отброшена: исследуется выражение справа");
      s = s.slice(assign[0].length);
    }
    if (s.length > 2000) {
      return {
        text: s, notes: notes,
        unsafe: { code: "E1_TOO_LONG", pos: 0, message: "Выражение длиннее 2000 символов." }
      };
    }
    if (/__|import|require|eval|function|window|document|process|constructor|prototype|=>|[;{}[\]"'`\\#$@&|!~?:<>%]/.test(s)) {
      return {
        text: s, notes: notes,
        unsafe: {
          code: "E1_UNSAFE", pos: 0,
          message: "Выражение содержит символы или слова, недопустимые в математической записи."
        }
      };
    }
    return { text: s, notes: notes, unsafe: null };
  }

  /* ---------- Токенайзер с позициями ---------- */

  function tokenize(text) {
    var tokens = [], i = 0, m, ch;
    while (i < text.length) {
      ch = text.charAt(i);
      if (/[0-9.]/.test(ch)) {
        m = text.slice(i).match(/^(?:\d+(?:\.\d*)?|\.\d+)/);
        if (!m) throw { code: "E1_SYNTAX", pos: i, message: "Некорректная запись числа." };
        tokens.push({ type: "num", value: parseFloat(m[0]), pos: i });
        i += m[0].length;
      } else if (/[a-z]/.test(ch)) {
        m = text.slice(i).match(/^[a-z]+/);
        var run = m[0], pos = i, j = i + run.length;
        if (run === "log" && /[12]/.test(text.charAt(j))) {
          run += text.charAt(j);
          j += 1;
        }
        if (run === "pi") {
          tokens.push({ type: "num", value: Math.PI, pos: pos });
          i = j;
        } else if (run === "e") {
          tokens.push({ type: "num", value: Math.E, pos: pos });
          i = j;
        } else if (FUNC_NAMES.indexOf(run) !== -1) {
          tokens.push({ type: "ident", value: run, pos: pos });
          i = j;
        } else {
          for (var k = 0; k < run.length; k++) {
            tokens.push({ type: "ident", value: run.charAt(k), pos: pos + k });
          }
          i = j;
        }
      } else if ("+-*/^(),".indexOf(ch) !== -1) {
        tokens.push({ type: "op", value: ch, pos: i });
        i++;
      } else {
        throw { code: "E1_UNSAFE", pos: i, message: "Недопустимый символ: " + ch };
      }
    }
    return tokens;
  }

  function mkNum(v) { return { t: "num", v: v }; }
  function mkVar(name) { return { t: "var", name: name }; }
  function mkBin(op, l, r) { return { t: "bin", op: op, l: l, r: r }; }
  function mkNeg(a) { return { t: "neg", a: a }; }
  function mkCall(name, args) { return { t: "call", name: name, args: args }; }
  function mkSin(a) { return mkCall("sin", [a]); }
  function mkCos(a) { return mkCall("cos", [a]); }

  function Parser(tokens) {
    this.tokens = tokens;
    this.pos = 0;
  }
  Parser.prototype.peek = function () { return this.tokens[this.pos] || null; };
  Parser.prototype.next = function () { return this.tokens[this.pos++] || null; };
  Parser.prototype.fail = function (message, token) {
    var t = token || this.peek() || this.tokens[this.tokens.length - 1];
    throw { code: "E1_SYNTAX", pos: t ? t.pos : 0, message: message };
  };
  Parser.prototype.expect = function (value) {
    var t = this.next();
    if (!t || t.value !== value) this.fail("Ожидалось «" + value + "».", t);
    return t;
  };
  Parser.prototype.isAtomStart = function () {
    var t = this.peek();
    return !!t && (t.type === "num" || t.type === "ident" || (t.type === "op" && t.value === "("));
  };
  Parser.prototype.parseExpr = function () {
    var node = this.parseTerm(), t;
    while ((t = this.peek()) && t.type === "op" && (t.value === "+" || t.value === "-")) {
      this.next();
      node = mkBin(t.value, node, this.parseTerm());
    }
    return node;
  };
  Parser.prototype.parseTerm = function () {
    var node = this.parseUnary(), t;
    while ((t = this.peek()) && t.type === "op" && (t.value === "*" || t.value === "/")) {
      this.next();
      node = mkBin(t.value, node, this.parseUnary());
    }
    return node;
  };
  Parser.prototype.parseUnary = function () {
    var t = this.peek();
    if (t && t.type === "op" && (t.value === "+" || t.value === "-")) {
      this.next();
      var a = this.parseUnary();
      return t.value === "-" ? mkNeg(a) : a;
    }
    return this.parsePower();
  };
  Parser.prototype.parsePower = function () {
    var base = this.parsePrimary(), t = this.peek();
    if (t && t.type === "op" && t.value === "^") {
      this.next();
      return mkBin("^", base, this.parseUnary());
    }
    return base;
  };
  Parser.prototype.parsePrimary = function () {
    var node = this.parseAtom();
    while (this.isAtomStart()) node = mkBin("*", node, this.parseAtomPower());
    return node;
  };
  Parser.prototype.parseAtomPower = function () {
    var base = this.parseAtom(), t = this.peek();
    if (t && t.type === "op" && t.value === "^") {
      this.next();
      return mkBin("^", base, this.parseUnary());
    }
    return base;
  };
  Parser.prototype.parseAtom = function () {
    var t = this.next(), next, args, name;
    if (!t) this.fail("Формула обрывается: не хватает операнда.");
    if (t.type === "num") return mkNum(t.value);
    if (t.type === "op" && t.value === "(") {
      var inner = this.parseExpr();
      this.expect(")");
      return inner;
    }
    if (t.type === "ident") {
      name = t.value;
      next = this.peek();
      if (next && next.type === "op" && next.value === "(") {
        if (FUNC_NAMES.indexOf(name) === -1) {
          this.fail("Неизвестная функция «" + name + "».", t);
        }
        this.next();
        args = [];
        if (!(this.peek() && this.peek().value === ")")) {
          args.push(this.parseExpr());
          while (this.peek() && this.peek().value === ",") {
            this.next();
            args.push(this.parseExpr());
          }
        }
        this.expect(")");
        return mkCall(name, args);
      }
      return mkVar(name);
    }
    this.fail("Неожиданный символ «" + t.value + "».", t);
  };

  /* ---------- Разбор выражения ---------- */

  function parseInput(raw, variable) {
    variable = variable || "x";
    var norm = normalizeInput(raw);
    if (norm.unsafe) {
      return { ok: false, error: norm.unsafe, notes: norm.notes, text: norm.text };
    }
    if (!norm.text) {
      return {
        ok: false, notes: norm.notes, text: "",
        error: { code: "E1_EMPTY", pos: 0, message: "Введите функцию, например (x^2 - 1)/(x^2 - 4)." }
      };
    }
    var tokens;
    try {
      tokens = tokenize(norm.text);
    } catch (e) {
      return { ok: false, error: e, notes: norm.notes, text: norm.text };
    }
    if (!tokens.length) {
      return {
        ok: false, notes: norm.notes, text: norm.text,
        error: { code: "E1_EMPTY", pos: 0, message: "Выражение пустое." }
      };
    }
    if (tokens.length > 500) {
      return {
        ok: false, notes: norm.notes, text: norm.text,
        error: { code: "E1_TOO_MANY_TOKENS", pos: tokens[500].pos, message: "Слишком сложное выражение: больше 500 токенов." }
      };
    }
    var parser = new Parser(tokens), ast;
    try {
      ast = parser.parseExpr();
      if (parser.peek()) parser.fail("Лишний фрагмент «" + parser.peek().value + "».");
    } catch (e) {
      return { ok: false, error: e, notes: norm.notes, text: norm.text };
    }
    var vars = [];
    collectVars(ast, vars);
    var parameters = vars.filter(function (v) { return v !== variable; });
    return {
      ok: true, ast: ast, text: norm.text, notes: norm.notes,
      variables: vars, parameters: parameters, variable: variable
    };
  }

  /* ---------- Обход AST ---------- */

  function collectVars(n, list) {
    list = list || [];
    if (!n) return list;
    if (n.t === "var") {
      if (list.indexOf(n.name) === -1) list.push(n.name);
    } else if (n.t === "bin") {
      collectVars(n.l, list); collectVars(n.r, list);
    } else if (n.t === "neg") {
      collectVars(n.a, list);
    } else if (n.t === "call") {
      n.args.forEach(function (a) { collectVars(a, list); });
    }
    return list;
  }

  function collectCalls(n, list) {
    list = list || [];
    if (!n) return list;
    if (n.t === "call") {
      list.push(n);
      n.args.forEach(function (a) { collectCalls(a, list); });
    } else if (n.t === "bin") {
      collectCalls(n.l, list); collectCalls(n.r, list);
    } else if (n.t === "neg") {
      collectCalls(n.a, list);
    }
    return list;
  }

  function dependsOn(n, name) {
    if (!n) return false;
    if (n.t === "var") return n.name === name;
    if (n.t === "neg") return dependsOn(n.a, name);
    if (n.t === "bin") return dependsOn(n.l, name) || dependsOn(n.r, name);
    if (n.t === "call") return n.args.some(function (a) { return dependsOn(a, name); });
    return false;
  }

  function isConstNumber(n, value) {
    return !!n && n.t === "num" && Math.abs(n.v - value) < 1e-12;
  }

  function isIntegerNumber(v) {
    return typeof v === "number" && isFinite(v) && Math.abs(v - Math.round(v)) < 1e-10;
  }

  /* ---------- Вычисление ---------- */

  function makeFn(ast, params, variable) {
    var M = window.MathVizorMath;
    variable = variable || "x";
    return function (x) {
      var values = {};
      values[variable] = x;
      var v = M.evalNode(ast, values, params || {});
      return (typeof v === "number" && isFinite(v)) ? v : NaN;
    };
  }

  function isFiniteNumber(v) {
    return typeof v === "number" && isFinite(v);
  }

  function snapZero(v) {
    if (typeof v === "number" && isFinite(v) && Math.abs(v) < 1e-9) return 0;
    return v;
  }

  function signOf(v, tol) {
    tol = tol || 1e-10;
    if (!isFiniteNumber(v) || Math.abs(v) <= tol) return 0;
    return v > 0 ? 1 : -1;
  }

  /* ---------- Численные методы ---------- */

  function bisect(fn, a, b, fa, fb, iterations) {
    if (fa === undefined) fa = fn(a);
    if (fb === undefined) fb = fn(b);
    if (fa === 0) return a;
    if (fb === 0) return b;
    var lo = a, hi = b, flo = fa;
    for (var i = 0; i < (iterations || 70); i++) {
      var mid = (lo + hi) / 2, fm = fn(mid);
      if (!isFiniteNumber(fm)) break;
      if (fm === 0) return mid;
      if (flo * fm < 0) { hi = mid; } else { lo = mid; flo = fm; }
      if (hi - lo < 1e-13 * Math.max(1, Math.abs(mid))) break;
    }
    return (lo + hi) / 2;
  }

  function goldenMin(fn, lo, hi, iterations) {
    var gr = (Math.sqrt(5) - 1) / 2;
    var a = lo, b = hi, c = b - gr * (b - a), d = a + gr * (b - a);
    var fc = fn(c), fd = fn(d);
    for (var i = 0; i < (iterations || 70); i++) {
      if (!isFiniteNumber(fc)) { a = c; c = d; fc = fd; d = a + gr * (b - a); fd = fn(d); continue; }
      if (!isFiniteNumber(fd)) { b = d; d = c; fd = fc; c = b - gr * (b - a); fc = fn(c); continue; }
      if (fc < fd) { b = d; d = c; fd = fc; c = b - gr * (b - a); fc = fn(c); }
      else { a = c; c = d; fc = fd; d = a + gr * (b - a); fd = fn(d); }
    }
    return (a + b) / 2;
  }

  function findRoots(fn, lo, hi, options) {
    options = options || {};
    var n = options.samples || 800;
    var limit = options.limit || 200;
    var roots = [];
    if (!isFinite(lo) || !isFinite(hi) || hi <= lo) return roots;
    var step = (hi - lo) / n, xs = [], vals = [], i, v;
    for (i = 0; i <= n; i++) {
      xs.push(lo + i * step);
      vals.push(fn(xs[i]));
    }
    for (i = 0; i <= n; i++) {
      v = vals[i];
      /* Точное попадание в корень на узле сетки: значения слева и справа
         должны иметь разные знаки. Иначе «почти нули» в хвосте функции
         (например, exp(−x²) при больших x) давали бы ложные корни. */
      if (i > 0 && i < n && isFiniteNumber(v) && Math.abs(v) <= (options.zeroTol || 1e-12) &&
          isFiniteNumber(vals[i - 1]) && isFiniteNumber(vals[i + 1]) && vals[i - 1] * vals[i + 1] < 0) {
        roots.push(xs[i]);
      }
      if (i > 0 && isFiniteNumber(v) && isFiniteNumber(vals[i - 1]) && v * vals[i - 1] < 0) {
        roots.push(bisect(fn, xs[i - 1], xs[i], vals[i - 1], v));
      }
    }
    if (isFiniteNumber(vals[0]) && Math.abs(vals[0]) <= (options.zeroTol || 1e-12) &&
        isFiniteNumber(vals[1]) && Math.abs(vals[1]) > 1e-6) roots.push(xs[0]);
    if (isFiniteNumber(vals[n]) && Math.abs(vals[n]) <= (options.zeroTol || 1e-12) &&
        isFiniteNumber(vals[n - 1]) && Math.abs(vals[n - 1]) > 1e-6) roots.push(xs[n]);
    if (options.tangent) {
      var tangentTol = options.tangentTol || 1e-7;
      for (i = 1; i < n; i++) {
        var a0 = Math.abs(vals[i - 1]), b0 = Math.abs(vals[i]), c0 = Math.abs(vals[i + 1]);
        if (isFiniteNumber(b0) && b0 < tangentTol &&
            b0 <= a0 && b0 <= c0 && (b0 < a0 || b0 < c0)) {
          var m = goldenMin(function (x) { return Math.abs(fn(x)); }, xs[i - 1], xs[i + 1], 60);
          if (Math.abs(fn(m)) < tangentTol) roots.push(m);
        }
      }
    }
    roots.sort(function (p, q) { return p - q; });
    var unique = [], tol = Math.max(1e-9, step * 1e-3);
    roots.forEach(function (r) {
      if (!unique.length || Math.abs(r - unique[unique.length - 1]) > tol) unique.push(r);
    });
    if (unique.length > limit) unique = unique.slice(0, limit);
    return unique;
  }

  function limitSide(fn, x0, direction) {
    var scale = Math.max(1, Math.abs(x0));
    var hs = [1e-2, 1e-3, 1e-4, 1e-5, 1e-6, 1e-7, 1e-8, 1e-9, 1e-10];
    var values = [], i, v;
    for (i = 0; i < hs.length; i++) {
      v = fn(x0 + direction * hs[i] * scale);
      if (isFiniteNumber(v)) values.push(v);
    }
    if (!values.length) return { status: "undefined", note: "функция не определена в односторонней окрестности" };
    var last = values[values.length - 1];
    var maxAbs = Math.max.apply(null, values.map(Math.abs));
    if (maxAbs > 1e6 && Math.abs(last) > 1e4) {
      return { status: "infinite", value: last > 0 ? Infinity : -Infinity, sign: last > 0 ? 1 : -1 };
    }

    /* Медленная расходимость (например, ln(x) при x → 0+): значения
       монотонно растут по модулю, но не успевают стать огромными. */
    var monotone = values.length >= 3;
    var step0 = values.length >= 2 ? values[1] - values[0] : 0;
    if (monotone && step0 !== 0) {
      for (i = 1; i < values.length; i++) {
        if ((values[i] - values[i - 1]) * step0 <= 0) { monotone = false; break; }
      }
    }
    if (monotone && Math.abs(last) > 5 && Math.abs(last) > 2 * Math.abs(values[0])) {
      return { status: "infinite", value: last > 0 ? Infinity : -Infinity, sign: last > 0 ? 1 : -1 };
    }

    var recent = values.slice(-3);
    var spread = Math.max.apply(null, recent) - Math.min.apply(null, recent);
    var level = Math.max(1, Math.abs(recent[recent.length - 1]));
    if (recent.length >= 3 && !monotone && spread > 0.08 * level) {
      return { status: "oscillatory", min: Math.min.apply(null, recent), max: Math.max.apply(null, recent) };
    }
    if (values.length >= 2) {
      var prev = values[values.length - 2];
      if (Math.abs(last - prev) <= 1e-3 * Math.max(1, Math.abs(last))) {
        return { status: "finite", value: snapZero(last) };
      }
    }
    return { status: "unstable", value: last };
  }

  function limitInfinity(fn, direction) {
    var xs = [10, 100, 1000, 1e4, 1e5, 1e6];
    var values = [], i, v;
    for (i = 0; i < xs.length; i++) {
      v = fn(direction * xs[i]);
      if (isFiniteNumber(v)) values.push(v);
    }
    if (!values.length) return { status: "undefined" };
    var last = values[values.length - 1];
    if (Math.abs(last) > 1e6) {
      return { status: "infinite", value: last > 0 ? Infinity : -Infinity, sign: last > 0 ? 1 : -1 };
    }
    if (values.length >= 3) {
      var a = values[values.length - 3], b = values[values.length - 2], c = last;
      var d1 = b - a, d2 = c - b;
      var scale = Math.max(1, Math.abs(c));
      if (Math.abs(c - b) <= 1e-3 * scale) return { status: "finite", value: snapZero(c) };
      if (d1 * d2 > 0 && Math.abs(d2) > 1e-4 * scale) {
        return { status: "infinite", value: c > b ? Infinity : -Infinity, sign: c > b ? 1 : -1 };
      }
      if (Math.abs(d2) >= Math.abs(d1) * 0.9 && Math.abs(c) > 100) {
        return { status: "infinite", value: c > b ? Infinity : -Infinity, sign: c > b ? 1 : -1 };
      }
    }
    if (values.length >= 2) {
      var p = values[values.length - 2];
      if (Math.abs(last - p) <= 1e-2 * Math.max(1, Math.abs(last))) {
        return { status: "finite", value: snapZero(last), approximate: true };
      }
    }
    return { status: "unstable", value: last };
  }

  function secondDifference(fn, x) {
    var h = 1e-3 * Math.max(1, Math.abs(x));
    var f0 = fn(x);
    var fp1 = fn(x + h), fm1 = fn(x - h);
    var fp2 = fn(x + 2 * h), fm2 = fn(x - 2 * h);
    if (![f0, fp1, fm1, fp2, fm2].every(isFiniteNumber)) return NaN;
    return (-fp2 + 16 * fp1 - 30 * f0 + 16 * fm1 - fm2) / (12 * h * h);
  }

  /* ---------- Ограничения области определения ---------- */

  function collectConstraints(n, variable, out) {
    out = out || [];
    if (!n) return out;
    if (n.t === "bin") {
      if (n.op === "/") {
        out.push({ fn: n.r, type: "nonzero", reason: "знаменатель не равен нулю" });
      }
      if (n.op === "^") {
        var exp = n.r;
        if (exp.t === "num" && !isIntegerNumber(exp.v)) {
          out.push({
            fn: n.l, type: exp.v < 0 ? "positive" : "nonneg",
            reason: "основание степени с нецелым показателем"
          });
        }
      }
      collectConstraints(n.l, variable, out);
      collectConstraints(n.r, variable, out);
    } else if (n.t === "neg") {
      collectConstraints(n.a, variable, out);
    } else if (n.t === "call") {
      var a = n.args[0];
      if (n.name === "sqrt") {
        out.push({ fn: a, type: "nonneg", reason: "подкоренное выражение неотрицательно" });
      } else if (n.name === "root" && n.args.length > 1) {
        var index = n.args[1];
        if (!(index.t === "num" && isIntegerNumber(index.v) && Math.abs(index.v % 2) === 1)) {
          out.push({ fn: a, type: "nonneg", reason: "подкоренное выражение чётного корня неотрицательно" });
        }
      } else if (["ln", "lg", "log", "log10", "log2"].indexOf(n.name) !== -1) {
        out.push({ fn: a, type: "positive", reason: "аргумент логарифма положителен" });
      } else if (n.name === "tan") {
        out.push({ fn: mkCos(a), type: "nonzero", reason: "косинус аргумента тангенса не равен нулю" });
      } else if (n.name === "cot") {
        out.push({ fn: mkSin(a), type: "nonzero", reason: "синус аргумента котангенса не равен нулю" });
      } else if (n.name === "asin" || n.name === "acos") {
        out.push({ fn: mkBin("+", a, mkNum(1)), type: "nonneg", reason: "аргумент обратной тригонометрической функции от −1 до 1" });
        out.push({ fn: mkBin("-", mkNum(1), a), type: "nonneg", reason: "аргумент обратной тригонометрической функции от −1 до 1" });
      } else if (n.name === "pow" && n.args.length >= 2) {
        var p = n.args[1];
        if (!(p.t === "num" && isIntegerNumber(p.v))) {
          out.push({ fn: a, type: "nonneg", reason: "основание степени с нецелым показателем неотрицательно" });
        }
      }
      n.args.forEach(function (arg) { collectConstraints(arg, variable, out); });
    }
    return out;
  }

  function bisectPredicate(predicate, a, b) {
    var pa = predicate(a), pb = predicate(b);
    if (pa === pb) return (a + b) / 2;
    for (var i = 0; i < 70; i++) {
      var mid = (a + b) / 2, pm = predicate(mid);
      if (pm === pa) a = mid; else b = mid;
      if (Math.abs(b - a) < 1e-12 * Math.max(1, Math.abs(mid))) break;
    }
    return (a + b) / 2;
  }

  /* ---------- S1. Область определения ---------- */

  function buildDomain(ast, fn, params, variable, windowBounds, gridSize) {
    var warnings = [];
    var R = Math.max(50, 10 * Math.max(Math.abs(windowBounds.xMin), Math.abs(windowBounds.xMax), 1));
    R = Math.min(R, 1e5);
    var constraints = collectConstraints(ast, variable, []);
    var cuts = [];
    var constraintInfo = [];

    constraints.forEach(function (constraint) {
      var cfn = makeFn(constraint.fn, params, variable);
      var roots = findRoots(cfn, -R, R, { samples: 1200, limit: 400, tangent: true, tangentTol: 1e-9 });
      constraintInfo.push({
        reason: constraint.reason,
        type: constraint.type,
        boundaries: roots
      });
      roots.forEach(function (r) { cuts.push(r); });
    });

    var N = Math.max(400, Math.min(gridSize || 2000, 4000));
    var xs = [], bad = [], i, v;
    for (i = 0; i <= N; i++) {
      xs.push(-R + (2 * R * i) / N);
      v = fn(xs[i]);
      bad.push(!isFiniteNumber(v));
    }
    var edgeTol = 1e-7;
    function addCut(c) {
      if (!isFiniteNumber(c)) return;
      var near = cuts.some(function (q) {
        return Math.abs(q - c) <= edgeTol * Math.max(1, Math.abs(c), Math.abs(q));
      });
      if (!near) cuts.push(c);
    }
    for (i = 1; i <= N; i++) {
      if (bad[i] !== bad[i - 1]) {
        addCut(bisectPredicate(function (x) { return isFiniteNumber(fn(x)); }, xs[i - 1], xs[i]));
      }
    }
    if (bad[0] && !bad[1]) addCut(xs[0]);
    if (bad[N] && !bad[N - 1]) addCut(xs[N]);

    cuts.sort(function (a, b) { return a - b; });
    var unique = [], tol = Math.max(1e-8, (2 * R / N) * 1e-3);
    cuts.forEach(function (c) {
      if (!unique.length || Math.abs(c - unique[unique.length - 1]) > tol) unique.push(c);
    });
    cuts = unique;

    var bounds = [-Infinity].concat(cuts, [Infinity]);
    var segments = [];
    for (i = 0; i < bounds.length - 1; i++) {
      var from = bounds[i], to = bounds[i + 1];
      var mid;
      if (from === -Infinity && to === Infinity) mid = 0;
      else if (from === -Infinity) mid = to - Math.max(1, Math.abs(to)) * 0.5;
      else if (to === Infinity) mid = from + Math.max(1, Math.abs(from)) * 0.5;
      else mid = (from + to) / 2;
      if (!isFiniteNumber(fn(mid))) continue;
      segments.push({ from: from, to: to });
    }

    /* Граница считается принадлежащей D(f), только если в самой точке
       значение конечно и односторонние пределы не уходят в бесконечность.
       Так полюс не склеивает соседние промежутки, даже если бисекция
       остановилась в микрометрах от него. */
    var includedCache = {};
    function boundaryIncluded(b) {
      if (!isFiniteNumber(b)) return false;
      var key = String(b);
      if (Object.prototype.hasOwnProperty.call(includedCache, key)) return includedCache[key];
      var result = false;
      if (isFiniteNumber(fn(b))) {
        var left = limitSide(fn, b, -1);
        var right = limitSide(fn, b, 1);
        result = left.status !== "infinite" && left.status !== "oscillatory" &&
          right.status !== "infinite" && right.status !== "oscillatory";
      }
      includedCache[key] = result;
      return result;
    }

    var merged = [];
    segments.forEach(function (seg) {
      var openLeft = seg.from === -Infinity ? true : !boundaryIncluded(seg.from);
      var openRight = seg.to === Infinity ? true : !boundaryIncluded(seg.to);
      var prev = merged[merged.length - 1];
      if (prev && prev.to === seg.from && !prev.openRight && !openLeft) {
        prev.to = seg.to;
        prev.openRight = openRight;
      } else {
        merged.push({ from: seg.from, to: seg.to, openLeft: openLeft, openRight: openRight });
      }
    });

    var excluded = [];
    cuts.forEach(function (c) {
      if (!boundaryIncluded(c)) excluded.push(c);
    });

    if (!merged.length) {
      cuts.forEach(function (c) {
        if (isFiniteNumber(fn(c))) merged.push({ from: c, to: c, openLeft: false, openRight: false });
      });
    }
    if (cuts.length > 300) warnings.push({ code: "S1_MANY_BOUNDARIES", message: "Найдено много границ области определения; показаны первые 300." });

    return {
      intervals: merged,
      excludedPoints: excluded,
      constraints: constraintInfo,
      scanRange: R,
      warnings: warnings,
      text: merged.map(function (d) { return fmtInterval(d.from, d.to, d.openLeft, d.openRight); }).join(" ∪ ")
    };
  }

  function domainContains(domain, x, tol) {
    tol = tol || 1e-9;
    for (var i = 0; i < domain.intervals.length; i++) {
      var d = domain.intervals[i];
      if (x < d.from - tol || x > d.to + tol) continue;
      if (Math.abs(x - d.from) <= tol && d.openLeft) continue;
      if (Math.abs(x - d.to) <= tol && d.openRight) continue;
      return true;
    }
    return false;
  }

  function finiteDomainParts(domain, windowBounds) {
    var lo = windowBounds.xMin, hi = windowBounds.xMax;
    var parts = [];
    domain.intervals.forEach(function (d) {
      var a = d.from === -Infinity ? lo - (hi - lo) : Math.max(d.from, lo - (hi - lo));
      var b = d.to === Infinity ? hi + (hi - lo) : Math.min(d.to, hi + (hi - lo));
      if (b > a) parts.push({ from: a, to: b, source: d });
    });
    return parts;
  }

  /* ---------- Экспорт ---------- */

  NS.core = {
    FUNC_NAMES: FUNC_NAMES,
    round: round,
    fmt: fmt,
    fmtPoint: fmtPoint,
    fmtInterval: fmtInterval,
    plural: plural,
    normalizeInput: normalizeInput,
    parseInput: parseInput,
    tokenize: tokenize,
    collectVars: collectVars,
    collectCalls: collectCalls,
    dependsOn: dependsOn,
    makeFn: makeFn,
    isFiniteNumber: isFiniteNumber,
    signOf: signOf,
    bisect: bisect,
    goldenMin: goldenMin,
    findRoots: findRoots,
    limitSide: limitSide,
    limitInfinity: limitInfinity,
    secondDifference: secondDifference,
    collectConstraints: collectConstraints,
    buildDomain: buildDomain,
    domainContains: domainContains,
    finiteDomainParts: finiteDomainParts,
    mkNum: mkNum,
    mkVar: mkVar,
    mkBin: mkBin,
    mkNeg: mkNeg,
    mkCall: mkCall
  };
})(window.MathVizorStudy = window.MathVizorStudy || {});
