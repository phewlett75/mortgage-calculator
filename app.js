/* Home Mortgage Calculator — UI, persistence, and live updates. */
(function () {
  "use strict";

  const M = window.MortgageCalc;
  const STORAGE_KEY = "mortgage-calc-inputs-v1";

  const fields = {
    price: { el: document.getElementById("price"), type: "currency", digits: 2 },
    years: { el: document.getElementById("years"), type: "int", digits: 0 },
    ratePct: { el: document.getElementById("ratePct"), type: "percent", digits: 4 },
    closingPct: { el: document.getElementById("closingPct"), type: "percent", digits: 4 },
    insurance: { el: document.getElementById("insurance"), type: "currency", digits: 2 },
    taxes: { el: document.getElementById("taxes"), type: "currency", digits: 2 },
    down: { el: document.getElementById("down"), type: "currency", digits: 2 },
  };

  const financeNo = document.getElementById("finance-no");
  const financeYes = document.getElementById("finance-yes");
  const toggleNote = document.getElementById("toggle-note");
  const errorList = document.getElementById("error-list");
  const resetBtn = document.getElementById("reset");
  const scheduleCard = document.getElementById("schedule-card");
  const scheduleToggle = document.getElementById("schedule-toggle");
  const scheduleTable = document.getElementById("schedule-table");
  const scheduleEmpty = document.getElementById("schedule-empty");
  const viewMonth = document.getElementById("view-month");
  const viewYear = document.getElementById("view-year");
  const dueNote = document.getElementById("due-note");

  let finance = false;
  let scheduleOpen = false;
  let scheduleView = "month";
  let lastSchedule = null;

  function loadInputs() {
    let saved = null;
    try {
      saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    } catch (e) {
      saved = null;
    }
    const src = saved && typeof saved === "object" ? saved : {};
    const merged = {
      price: src.price != null ? src.price : M.DEFAULTS.price,
      years: src.years != null ? src.years : M.DEFAULTS.years,
      ratePct: src.ratePct != null ? src.ratePct : M.DEFAULTS.ratePct,
      closingPct: src.closingPct != null ? src.closingPct : M.DEFAULTS.closingPct,
      insurance: src.insurance != null ? src.insurance : M.DEFAULTS.insurance,
      taxes: src.taxes != null ? src.taxes : M.DEFAULTS.taxes,
      down: src.down != null ? src.down : M.DEFAULTS.down,
      finance: typeof src.finance === "boolean" ? src.finance : M.DEFAULTS.finance,
    };
    applyToForm(merged);
  }

  function applyToForm(values) {
    finance = !!values.finance;
    setFinance(finance, false);
    Object.keys(fields).forEach(function (key) {
      const meta = fields[key];
      const n = values[key];
      meta.el.value = formatField(key, n);
      meta.el.dataset.dirty = "0";
    });
  }

  function formatField(key, n) {
    const meta = fields[key];
    if (!Number.isFinite(n)) return "";
    if (meta.type === "currency") return M.formatCurrency(n);
    if (meta.type === "percent") return M.formatPercent(n, meta.digits);
    if (meta.type === "int") return String(Math.trunc(n));
    return M.formatNumber(n, meta.digits);
  }

  function readForm() {
    const values = { finance: finance };
    Object.keys(fields).forEach(function (key) {
      values[key] = M.parseNumber(fields[key].el.value);
    });
    return values;
  }

  function saveInputs(values) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(values));
    } catch (e) {
      /* private mode / quota — calculator still works */
    }
  }

  function setFinance(on, recalc) {
    finance = !!on;
    financeYes.setAttribute("aria-pressed", finance ? "true" : "false");
    financeNo.setAttribute("aria-pressed", finance ? "false" : "true");
    toggleNote.textContent = finance
      ? "Closing costs are rolled into the loan. Due at closing is your down payment."
      : "Closing costs are paid in cash at closing, on top of your down payment.";
    dueNote.textContent = finance
      ? "Down payment"
      : "Down payment + closing costs";
    if (recalc !== false) recalcAll();
  }

  function setText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  }

  function recalcAll() {
    const values = readForm();
    saveInputs(values);
    const result = M.calculate(values);

    Object.keys(fields).forEach(function (key) {
      const meta = fields[key];
      const hasErr = result.errors.some(function (e) {
        return e.field === key;
      });
      meta.el.closest(".field").classList.toggle("invalid", hasErr);
    });

    if (result.errors.length) {
      errorList.innerHTML = result.errors
        .map(function (e) {
          return "<li>" + escapeHtml(e.message) + "</li>";
        })
        .join("");
      errorList.classList.add("visible");
      ["out-closing", "out-loan", "out-pi", "out-total", "out-due", "out-interest", "dock-total", "dock-pi", "dock-due"].forEach(
        function (id) {
          setText(id, "—");
        }
      );
      lastSchedule = null;
      renderSchedule(null);
      return;
    }

    errorList.classList.remove("visible");
    errorList.innerHTML = "";
    setText("out-closing", M.formatCurrency(result.closing));
    setText("out-loan", M.formatCurrency(result.loan));
    setText("out-pi", M.formatCurrency(result.pi));
    setText("out-total", M.formatCurrency(result.totalMonthly));
    setText("out-due", M.formatCurrency(result.due));
    setText("out-interest", M.formatCurrency(result.totalInterest));
    setText("dock-total", M.formatCurrency(result.totalMonthly));
    setText("dock-pi", M.formatCurrency(result.pi));
    setText("dock-due", M.formatCurrency(result.due));

    lastSchedule = {
      rows: M.amortizationSchedule(result.loan, result.annualRate, result.n, result.pi),
    };
    lastSchedule.years = M.yearlySchedule(lastSchedule.rows);
    renderSchedule(lastSchedule);
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderSchedule(data) {
    if (!scheduleOpen) return;
    if (!data || !data.rows.length) {
      scheduleTable.querySelector("tbody").innerHTML = "";
      scheduleEmpty.hidden = false;
      scheduleEmpty.textContent = "Enter valid loan details to see the schedule.";
      return;
    }
    scheduleEmpty.hidden = true;
    const useYear = scheduleView === "year";
    const head = scheduleTable.querySelector("thead tr");
    head.innerHTML = useYear
      ? "<th>Year</th><th>Paid</th><th>Interest</th><th>Principal</th><th>Balance</th>"
      : "<th>#</th><th>Payment</th><th>Interest</th><th>Principal</th><th>Balance</th>";
    const items = useYear ? data.years : data.rows;
    const body = items
      .map(function (row) {
        if (useYear) {
          return (
            "<tr><td>" +
            row.year +
            "</td><td>" +
            M.formatCurrency(row.payment) +
            "</td><td>" +
            M.formatCurrency(row.interest) +
            "</td><td>" +
            M.formatCurrency(row.principal) +
            "</td><td>" +
            M.formatCurrency(row.balance) +
            "</td></tr>"
          );
        }
        return (
          "<tr><td>" +
          row.period +
          "</td><td>" +
          M.formatCurrency(row.payment) +
          "</td><td>" +
          M.formatCurrency(row.interest) +
          "</td><td>" +
          M.formatCurrency(row.principal) +
          "</td><td>" +
          M.formatCurrency(row.balance) +
          "</td></tr>"
        );
      })
      .join("");
    scheduleTable.querySelector("tbody").innerHTML = body;
  }

  function setScheduleOpen(open) {
    scheduleOpen = !!open;
    scheduleCard.classList.toggle("open", scheduleOpen);
    scheduleToggle.setAttribute("aria-expanded", scheduleOpen ? "true" : "false");
    if (scheduleOpen) renderSchedule(lastSchedule);
  }

  function setScheduleView(view) {
    scheduleView = view === "year" ? "year" : "month";
    viewMonth.setAttribute("aria-pressed", scheduleView === "month" ? "true" : "false");
    viewYear.setAttribute("aria-pressed", scheduleView === "year" ? "true" : "false");
    renderSchedule(lastSchedule);
  }

  Object.keys(fields).forEach(function (key) {
    const el = fields[key].el;
    el.addEventListener("input", function () {
      el.dataset.dirty = "1";
      recalcAll();
    });
    el.addEventListener("focus", function () {
      const n = M.parseNumber(el.value);
      if (Number.isFinite(n)) {
        if (fields[key].type === "int") el.value = String(Math.trunc(n));
        else el.value = M.trimTrailingZeros(n, fields[key].digits);
      }
      el.select();
    });
    el.addEventListener("blur", function () {
      const n = M.parseNumber(el.value);
      el.value = formatField(key, n);
      el.dataset.dirty = "0";
    });
    el.addEventListener("keydown", function (ev) {
      if (ev.key === "Enter") {
        ev.preventDefault();
        el.blur();
      }
    });
  });

  financeNo.addEventListener("click", function () {
    setFinance(false);
  });
  financeYes.addEventListener("click", function () {
    setFinance(true);
  });

  resetBtn.addEventListener("click", function () {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (e) {}
    applyToForm(M.DEFAULTS);
    recalcAll();
  });

  scheduleToggle.addEventListener("click", function () {
    setScheduleOpen(!scheduleOpen);
  });
  viewMonth.addEventListener("click", function () {
    setScheduleView("month");
  });
  viewYear.addEventListener("click", function () {
    setScheduleView("year");
  });

  loadInputs();
  recalcAll();

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("./sw.js").catch(function () {
        /* registration can fail on file:// — that's expected */
      });
    });
  }
})();
