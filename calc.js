/* Home Mortgage Calculator — calculation engine (shared by the app and Node tests). */
(function (root, factory) {
  if (typeof module !== "undefined" && module.exports) {
    module.exports = factory();
  } else {
    root.MortgageCalc = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const DEFAULTS = Object.freeze({
    price: 235000,
    years: 15,
    ratePct: 6.63,
    closingPct: 2.8511,
    insurance: 90,
    taxes: 78,
    down: 150000,
    finance: false,
  });

  function parseNumber(value) {
    if (typeof value === "number") {
      return Number.isFinite(value) ? value : NaN;
    }
    if (value == null) return NaN;
    const cleaned = String(value)
      .trim()
      .replace(/[$,%\s]/g, "")
      .replace(/,/g, "");
    if (cleaned === "" || cleaned === "-" || cleaned === "." || cleaned === "-.") {
      return NaN;
    }
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : NaN;
  }

  function roundCents(n) {
    if (!Number.isFinite(n)) return NaN;
    // Half-away-from-zero via Math.round, with a tiny bias to dodge binary leftovers.
    return Math.round((n + Math.sign(n) * 1e-10) * 100) / 100;
  }

  function formatCurrency(n) {
    if (!Number.isFinite(n)) return "—";
    const cents = Math.round((n + Math.sign(n) * 1e-10) * 100);
    const sign = cents < 0 ? "-" : "";
    const abs = Math.abs(cents);
    const dollars = Math.floor(abs / 100);
    const c = String(abs % 100).padStart(2, "0");
    return sign + "$" + dollars.toLocaleString("en-US") + "." + c;
  }

  function formatPercent(n, digits) {
    if (!Number.isFinite(n)) return "—";
    const d = digits == null ? 4 : digits;
    return trimTrailingZeros(n, d) + "%";
  }

  function trimTrailingZeros(n, maxDigits) {
    let s = n.toFixed(maxDigits);
    if (s.indexOf(".") !== -1) {
      s = s.replace(/0+$/, "").replace(/\.$/, "");
    }
    return s;
  }

  function formatNumber(n, maxFractionDigits) {
    if (!Number.isFinite(n)) return "";
    const d = maxFractionDigits == null ? 2 : maxFractionDigits;
    const s = trimTrailingZeros(n, d);
    const parts = s.split(".");
    parts[0] = Number(parts[0]).toLocaleString("en-US");
    if (s.charAt(0) === "-" && parts[0].charAt(0) !== "-") {
      /* Number() already kept the sign on parts[0] for negatives. */
    }
    return parts.join(".");
  }

  function validate(input) {
    const errors = [];
    const price = input.price;
    const years = input.years;
    const ratePct = input.ratePct;
    const closingPct = input.closingPct;
    const insurance = input.insurance;
    const taxes = input.taxes;
    const down = input.down;

    function bad(n) {
      return !Number.isFinite(n);
    }

    if (bad(price) || price < 0) {
      errors.push({ field: "price", message: "Enter a valid purchase price." });
    }
    if (!Number.isInteger(years) || years < 1 || years > 40) {
      errors.push({
        field: "years",
        message: "Years of loan must be a whole number from 1 to 40.",
      });
    }
    if (bad(ratePct) || ratePct < 0 || ratePct > 30) {
      errors.push({
        field: "ratePct",
        message: "Interest rate must be between 0% and 30%.",
      });
    }
    if (bad(closingPct) || closingPct < 0) {
      errors.push({
        field: "closingPct",
        message: "Closing costs percent cannot be negative.",
      });
    }
    if (bad(insurance) || insurance < 0) {
      errors.push({
        field: "insurance",
        message: "Monthly insurance cannot be negative.",
      });
    }
    if (bad(taxes) || taxes < 0) {
      errors.push({
        field: "taxes",
        message: "Monthly property taxes cannot be negative.",
      });
    }
    if (bad(down) || down < 0) {
      errors.push({
        field: "down",
        message: "Enter a valid down payment.",
      });
    } else if (Number.isFinite(price) && down > price) {
      errors.push({
        field: "down",
        message: "Down payment cannot exceed the purchase price.",
      });
    }

    return errors;
  }

  /**
   * Standard mortgage payment (Excel PMT compatible).
   * P&I = rate==0 ? loan/(years*12) : loan*r/(1-(1+r)^-n)
   */
  function monthlyPI(loan, annualRate, years) {
    const n = years * 12;
    if (!n) return NaN;
    if (loan === 0) return 0;
    if (annualRate === 0) return loan / n;
    const r = annualRate / 12;
    return (loan * r) / (1 - Math.pow(1 + r, -n));
  }

  /**
   * closing = price * closingPct
   * loan = No: price - down; Yes: price - down + closing
   * total monthly = P&I + insurance + taxes
   * due at closing = No: down + closing; Yes: down
   * total interest = P&I*n - loan
   */
  function calculate(input) {
    const errors = validate(input);
    const result = {
      errors: errors,
      valid: errors.length === 0,
      closing: NaN,
      loan: NaN,
      pi: NaN,
      totalMonthly: NaN,
      due: NaN,
      totalInterest: NaN,
      n: NaN,
      annualRate: NaN,
    };
    if (errors.length) return result;

    const price = input.price;
    const years = input.years;
    const annualRate = input.ratePct / 100;
    const closingPct = input.closingPct / 100;
    const insurance = input.insurance;
    const taxes = input.taxes;
    const down = input.down;
    const finance = !!input.finance;

    const closing = price * closingPct;
    const loan = finance ? price - down + closing : price - down;
    const n = years * 12;
    const pi = monthlyPI(loan, annualRate, years);
    const totalMonthly = pi + insurance + taxes;
    const due = finance ? down : down + closing;
    const totalInterest = pi * n - loan;

    result.closing = closing;
    result.loan = loan;
    result.pi = pi;
    result.totalMonthly = totalMonthly;
    result.due = due;
    result.totalInterest = totalInterest;
    result.n = n;
    result.annualRate = annualRate;
    result.finance = finance;
    result.years = years;
    return result;
  }

  /**
   * Monthly amortization schedule.
   * Interest is charged on the remaining balance. The final payment is
   * adjusted so the remaining balance is exactly 0.
   */
  function amortizationSchedule(loan, annualRate, n, pi) {
    const rows = [];
    if (!Number.isFinite(loan) || !Number.isFinite(n) || n <= 0) return rows;
    let balance = loan;
    const monthlyRate = annualRate / 12;
    for (let i = 1; i <= n; i++) {
      const interest = balance * monthlyRate;
      let payment, principal, remaining;
      if (i === n) {
        principal = balance;
        payment = principal + interest;
        remaining = 0;
      } else {
        payment = pi;
        principal = payment - interest;
        remaining = balance - principal;
        if (remaining < 0 && remaining > -0.0001) remaining = 0;
      }
      rows.push({
        period: i,
        payment: payment,
        interest: interest,
        principal: principal,
        balance: remaining,
      });
      balance = remaining;
    }
    return rows;
  }

  function yearlySchedule(monthlyRows) {
    const years = [];
    for (let i = 0; i < monthlyRows.length; i += 12) {
      const chunk = monthlyRows.slice(i, i + 12);
      let payment = 0,
        interest = 0,
        principal = 0;
      for (let j = 0; j < chunk.length; j++) {
        payment += chunk[j].payment;
        interest += chunk[j].interest;
        principal += chunk[j].principal;
      }
      years.push({
        year: years.length + 1,
        periods: chunk.length,
        payment: payment,
        interest: interest,
        principal: principal,
        balance: chunk[chunk.length - 1].balance,
      });
    }
    return years;
  }

  return {
    DEFAULTS: DEFAULTS,
    parseNumber: parseNumber,
    roundCents: roundCents,
    formatCurrency: formatCurrency,
    formatPercent: formatPercent,
    formatNumber: formatNumber,
    trimTrailingZeros: trimTrailingZeros,
    validate: validate,
    monthlyPI: monthlyPI,
    calculate: calculate,
    amortizationSchedule: amortizationSchedule,
    yearlySchedule: yearlySchedule,
  };
});
