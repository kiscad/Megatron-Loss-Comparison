(function () {
  "use strict";

  var COLORS = {
    base: "#1f6feb",
    test: "#c2413b",
    error: "#16794c",
    grid: "#e8edf1",
    axis: "#73808a",
    text: "#172026"
  };

  var els = {
    baseFile: document.getElementById("baseFile"),
    testFile: document.getElementById("testFile"),
    baseLegend: document.getElementById("baseLegend"),
    testLegend: document.getElementById("testLegend"),
    metricSelect: document.getElementById("metricSelect"),
    errorType: document.getElementById("errorType"),
    rangeStart: document.getElementById("rangeStart"),
    rangeEnd: document.getElementById("rangeEnd"),
    clearRange: document.getElementById("clearRange"),
    loadSamples: document.getElementById("loadSamples"),
    resetZoom: document.getElementById("resetZoom"),
    matchedPoints: document.getElementById("matchedPoints"),
    stepRangeLabel: document.getElementById("stepRangeLabel"),
    meanError: document.getElementById("meanError"),
    meanAbsError: document.getElementById("meanAbsError"),
    meanRelError: document.getElementById("meanRelError"),
    chartTitle: document.getElementById("chartTitle"),
    chartSubtitle: document.getElementById("chartSubtitle"),
    legend: document.getElementById("legend"),
    status: document.getElementById("status"),
    dropOverlay: document.getElementById("dropOverlay"),
    canvas: document.getElementById("chart")
  };

  var state = {
    runs: { base: null, test: null },
    metric: "",
    errorType: els.errorType.value || "error",
    rangeStart: "",
    rangeEnd: "",
    view: null,
    hoverX: null,
    dragStart: null,
    dragEnd: null,
    dragDepth: 0
  };

  var ctx = els.canvas.getContext("2d");

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function runLabel(kind) {
    if (kind === "base") {
      return els.baseLegend.value.trim() || "Baseline";
    }
    return els.testLegend.value.trim() || "Test";
  }

  function errorLabel() {
    return state.errorType === "relative" ? "Rel-Error" : "Error";
  }

  function formatNumber(value) {
    if (value === null || value === undefined || !Number.isFinite(value)) {
      return "-";
    }
    var abs = Math.abs(value);
    if ((abs > 0 && abs < 0.001) || abs >= 100000) {
      return value.toExponential(4);
    }
    return value.toLocaleString(undefined, { maximumFractionDigits: 6 });
  }

  function parseTrainingLog(text, name) {
    var rows = [];
    var fields = new Set();

    text.split(/\r?\n/).forEach(function (line) {
      if (line.indexOf("iteration") === -1 || line.indexOf("|") === -1) {
        return;
      }

      var iterationMatch = line.match(/\biteration\s+(\d+)\s*\//);
      if (!iterationMatch) {
        return;
      }

      var metrics = {};
      line.split("|").forEach(function (part) {
        var idx = part.indexOf(":");
        if (idx === -1) {
          return;
        }

        var key = part.slice(0, idx).trim();
        var match = part.slice(idx + 1).trim().match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/);
        if (!key || !match) {
          return;
        }

        var value = Number(match[0]);
        if (Number.isFinite(value)) {
          metrics[key] = value;
          fields.add(key);
        }
      });

      rows.push({ iteration: Number(iterationMatch[1]), metrics: metrics });
    });

    rows.sort(function (a, b) { return a.iteration - b.iteration; });
    return { name: name, rows: rows, fields: fields };
  }

  function readLocalFile(file, fallbackName) {
    return file.text().then(function (text) {
      return parseTrainingLog(text, file.name || fallbackName);
    });
  }

  function fetchLog(url, name) {
    return fetch(url).then(function (response) {
      if (!response.ok) {
        throw new Error("Could not load " + url);
      }
      return response.text();
    }).then(function (text) {
      return parseTrainingLog(text, name);
    });
  }

  function activeRuns() {
    return [state.runs.base, state.runs.test].filter(Boolean);
  }

  function availableFields() {
    var runs = activeRuns();
    if (!runs.length) {
      return [];
    }

    var fields = Array.from(runs[0].fields);
    runs.slice(1).forEach(function (run) {
      fields = fields.filter(function (field) { return run.fields.has(field); });
    });

    return fields.sort(function (a, b) {
      if (a === "lm loss") {
        return -1;
      }
      if (b === "lm loss") {
        return 1;
      }
      return a.localeCompare(b);
    });
  }

  function updateMetricOptions() {
    var fields = availableFields();
    var previous = state.metric;
    els.metricSelect.innerHTML = "";

    if (!fields.length) {
      var empty = document.createElement("option");
      empty.value = "";
      empty.textContent = activeRuns().length ? "No numeric fields" : "Load a log first";
      els.metricSelect.appendChild(empty);
      state.metric = "";
      return;
    }

    fields.forEach(function (field) {
      var option = document.createElement("option");
      option.value = field;
      option.textContent = field;
      els.metricSelect.appendChild(option);
    });

    state.metric = fields.indexOf(previous) !== -1 ? previous : (fields.indexOf("lm loss") !== -1 ? "lm loss" : fields[0]);
    els.metricSelect.value = state.metric;
  }

  function buildSeries(run, metric) {
    var points = [];
    var byStep = new Map();

    if (!run || !metric) {
      return { points: points, byStep: byStep };
    }

    run.rows.forEach(function (row) {
      var value = row.metrics[metric];
      if (Number.isFinite(value)) {
        var point = { x: row.iteration, y: value };
        points.push(point);
        byStep.set(point.x, point);
      }
    });

    return { points: points, byStep: byStep };
  }

  function minMaxX(points) {
    if (!points.length) {
      return null;
    }
    return {
      minX: Math.min.apply(null, points.map(function (point) { return point.x; })),
      maxX: Math.max.apply(null, points.map(function (point) { return point.x; }))
    };
  }

  function combinedPoints(model) {
    return model.base.points.concat(model.test.points).sort(function (a, b) {
      return a.x - b.x;
    });
  }

  function matchedPairs(base, test) {
    return base.points.reduce(function (pairs, basePoint) {
      var testPoint = test.byStep.get(basePoint.x);
      if (testPoint) {
        pairs.push({ x: basePoint.x, base: basePoint.y, test: testPoint.y });
      }
      return pairs;
    }, []);
  }

  function normalizedStepRange() {
    var start = state.rangeStart === "" ? null : Number(state.rangeStart);
    var end = state.rangeEnd === "" ? null : Number(state.rangeEnd);

    if (!Number.isFinite(start)) {
      start = null;
    }
    if (!Number.isFinite(end)) {
      end = null;
    }
    if (start !== null && end !== null && start > end) {
      return { start: end, end: start };
    }
    return { start: start, end: end };
  }

  function rangeLabel(range) {
    if (range.start === null && range.end === null) {
      return "All";
    }
    if (range.start !== null && range.end !== null) {
      return Math.round(range.start) + "-" + Math.round(range.end);
    }
    return range.start !== null ? ">=" + Math.round(range.start) : "<=" + Math.round(range.end);
  }

  function pairsInRange(pairs, range) {
    return pairs.filter(function (pair) {
      return (range.start === null || pair.x >= range.start) && (range.end === null || pair.x <= range.end);
    });
  }

  function errorValue(pair, type) {
    var signed = pair.base - pair.test;
    if (type === "relative") {
      return pair.base === 0 ? null : Math.abs(signed) / Math.abs(pair.base);
    }
    return signed;
  }

  function errorSeries(pairs, type) {
    return pairs.reduce(function (points, pair) {
      var value = errorValue(pair, type);
      if (Number.isFinite(value)) {
        points.push({ x: pair.x, y: value });
      }
      return points;
    }, []);
  }

  function errorStats(pairs) {
    if (!pairs.length) {
      return null;
    }

    var signed = 0;
    var absolute = 0;
    var relative = 0;
    var relativeCount = 0;

    pairs.forEach(function (pair) {
      var diff = pair.base - pair.test;
      var abs = Math.abs(diff);
      signed += diff;
      absolute += abs;
      if (pair.base !== 0) {
        relative += abs / Math.abs(pair.base);
        relativeCount += 1;
      }
    });

    return {
      count: pairs.length,
      meanError: signed / pairs.length,
      meanAbs: absolute / pairs.length,
      meanRelative: relativeCount ? relative / relativeCount : null
    };
  }

  function displayXRange(basePoints, testPoints) {
    var baseRange = minMaxX(basePoints);
    var testRange = minMaxX(testPoints);
    var minX;
    var maxX;

    if (baseRange && testRange) {
      minX = Math.max(baseRange.minX, testRange.minX);
      maxX = Math.min(baseRange.maxX, testRange.maxX);
      if (minX > maxX) {
        return null;
      }
    } else if (baseRange) {
      minX = baseRange.minX;
      maxX = baseRange.maxX;
    } else if (testRange) {
      minX = testRange.minX;
      maxX = testRange.maxX;
    } else {
      return null;
    }

    if (state.view) {
      var viewMin = Math.max(minX, state.view.minX);
      var viewMax = Math.min(maxX, state.view.maxX);
      if (viewMin < viewMax) {
        return { minX: viewMin, maxX: viewMax, fullMinX: minX, fullMaxX: maxX };
      }
      state.view = null;
    }

    return { minX: minX, maxX: maxX, fullMinX: minX, fullMaxX: maxX };
  }

  function yBounds(seriesList, xRange, includeZero) {
    var values = [];
    seriesList.forEach(function (points) {
      points.forEach(function (point) {
        if (point.x >= xRange.minX && point.x <= xRange.maxX && Number.isFinite(point.y)) {
          values.push(point.y);
        }
      });
    });

    if (!values.length) {
      return null;
    }

    var minY = Math.min.apply(null, values);
    var maxY = Math.max.apply(null, values);
    if (includeZero) {
      minY = Math.min(0, minY);
      maxY = Math.max(0, maxY);
    }
    if (minY === maxY) {
      minY -= 1;
      maxY += 1;
    }

    var pad = (maxY - minY) * 0.08;
    return { minX: xRange.minX, maxX: xRange.maxX, minY: minY - pad, maxY: maxY + pad };
  }

  function buildModel() {
    var model = {
      hasBase: Boolean(state.runs.base),
      hasTest: Boolean(state.runs.test),
      base: buildSeries(state.runs.base, state.metric),
      test: buildSeries(state.runs.test, state.metric),
      statRange: normalizedStepRange()
    };

    model.pairs = matchedPairs(model.base, model.test);
    model.rangedPairs = pairsInRange(model.pairs, model.statRange);
    model.errorPoints = errorSeries(model.pairs, state.errorType);
    model.mainPoints = combinedPoints(model);
    model.xRange = displayXRange(model.base.points, model.test.points);
    model.mainBounds = model.xRange ? yBounds([model.base.points, model.test.points], model.xRange, false) : null;
    model.errorBounds = model.xRange ? yBounds([model.errorPoints], model.xRange, true) : null;
    if (model.xRange && !model.errorBounds) {
      model.errorBounds = { minX: model.xRange.minX, maxX: model.xRange.maxX, minY: -1, maxY: 1 };
    }
    return model;
  }

  function updateStats(model) {
    var stats = errorStats(model.rangedPairs);
    els.matchedPoints.textContent = stats ? String(stats.count) : "0";
    els.stepRangeLabel.textContent = rangeLabel(model.statRange);
    els.meanError.textContent = stats ? formatNumber(stats.meanError) : "-";
    els.meanAbsError.textContent = stats ? formatNumber(stats.meanAbs) : "-";
    els.meanRelError.textContent = stats && stats.meanRelative !== null ? formatNumber(stats.meanRelative) : "-";
  }

  function updateRangePlaceholders(model) {
    var points = model.pairs.length ? model.pairs : model.mainPoints;
    if (!points.length) {
      els.rangeStart.placeholder = "Start step";
      els.rangeEnd.placeholder = "End step";
      return;
    }
    els.rangeStart.placeholder = "Start step (" + points[0].x + ")";
    els.rangeEnd.placeholder = "End step (" + points[points.length - 1].x + ")";
  }

  function layout(rect) {
    var left = 76;
    var right = 28;
    var top = 22;
    var bottom = 38;
    var gap = 50;
    var width = Math.max(120, rect.width - left - right);
    var available = Math.max(320, rect.height - top - bottom - gap);
    var mainHeight = Math.max(190, Math.round(available * 0.62));
    var errorHeight = Math.max(120, available - mainHeight);

    return {
      main: { left: left, top: top, width: width, height: mainHeight },
      error: { left: left, top: top + mainHeight + gap, width: width, height: errorHeight }
    };
  }

  function resizeCanvas() {
    var rect = els.canvas.getBoundingClientRect();
    var scale = window.devicePixelRatio || 1;
    var width = Math.max(320, Math.floor(rect.width * scale));
    var height = Math.max(420, Math.floor(rect.height * scale));
    if (els.canvas.width !== width || els.canvas.height !== height) {
      els.canvas.width = width;
      els.canvas.height = height;
    }
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
  }

  function xToScreen(value, bounds, plot) {
    return plot.left + ((value - bounds.minX) / (bounds.maxX - bounds.minX || 1)) * plot.width;
  }

  function drawAxes(bounds, plot, options) {
    var opts = options || {};
    ctx.strokeStyle = COLORS.grid;
    ctx.lineWidth = 1;
    ctx.fillStyle = COLORS.axis;
    ctx.font = "12px system-ui, sans-serif";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";

    for (var i = 0; i <= 4; i += 1) {
      var y = plot.top + (plot.height * i / 4);
      var value = bounds.maxY - ((bounds.maxY - bounds.minY) * i / 4);
      ctx.beginPath();
      ctx.moveTo(plot.left, y);
      ctx.lineTo(plot.left + plot.width, y);
      ctx.stroke();
      ctx.fillText(formatNumber(value), plot.left - 10, y);
    }

    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (var j = 0; j <= 6; j += 1) {
      var x = plot.left + (plot.width * j / 6);
      var xValue = bounds.minX + ((bounds.maxX - bounds.minX) * j / 6);
      ctx.beginPath();
      ctx.moveTo(x, plot.top);
      ctx.lineTo(x, plot.top + plot.height);
      ctx.stroke();
      if (opts.showXLabels !== false) {
        ctx.fillText(String(Math.round(xValue)), x, plot.top + plot.height + 10);
      }
    }

    ctx.strokeStyle = COLORS.axis;
    ctx.beginPath();
    ctx.moveTo(plot.left, plot.top);
    ctx.lineTo(plot.left, plot.top + plot.height);
    ctx.lineTo(plot.left + plot.width, plot.top + plot.height);
    ctx.stroke();

    if (opts.label) {
      ctx.fillStyle = COLORS.text;
      ctx.font = "13px system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText(opts.label, plot.left + 8, plot.top + 8);
    }
  }

  function drawSeries(points, bounds, plot, color) {
    var visible = points.filter(function (point) {
      return point.x >= bounds.minX && point.x <= bounds.maxX;
    });
    if (!visible.length) {
      return;
    }

    function yToScreen(value) {
      return plot.top + (1 - ((value - bounds.minY) / (bounds.maxY - bounds.minY || 1))) * plot.height;
    }

    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    visible.forEach(function (point, index) {
      var x = xToScreen(point.x, bounds, plot);
      var y = yToScreen(point.y);
      if (index === 0) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    });
    ctx.stroke();
  }

  function drawRangeOverlay(range, bounds, plot) {
    if (range.start === null && range.end === null) {
      return;
    }
    var start = range.start === null ? bounds.minX : range.start;
    var end = range.end === null ? bounds.maxX : range.end;
    var x1 = clamp(xToScreen(start, bounds, plot), plot.left, plot.left + plot.width);
    var x2 = clamp(xToScreen(end, bounds, plot), plot.left, plot.left + plot.width);
    var width = Math.abs(x2 - x1);
    if (width <= 0) {
      return;
    }

    ctx.fillStyle = "rgba(22, 121, 76, 0.08)";
    ctx.fillRect(Math.min(x1, x2), plot.top, width, plot.height);
    ctx.strokeStyle = "rgba(22, 121, 76, 0.45)";
    ctx.lineWidth = 1;
    ctx.strokeRect(Math.min(x1, x2), plot.top, width, plot.height);
  }

  function drawMessage(plot, message) {
    ctx.save();
    ctx.fillStyle = COLORS.axis;
    ctx.font = "14px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(message, plot.left + plot.width / 2, plot.top + plot.height / 2);
    ctx.restore();
  }

  function drawEmpty(rect, message) {
    ctx.fillStyle = COLORS.text;
    ctx.font = "16px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(message, rect.width / 2, rect.height / 2);
  }

  function drawCrosshair(bounds, plot, step) {
    if (step < bounds.minX || step > bounds.maxX) {
      return;
    }
    ctx.save();
    ctx.strokeStyle = "rgba(23, 32, 38, 0.55)";
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(xToScreen(step, bounds, plot), plot.top);
    ctx.lineTo(xToScreen(step, bounds, plot), plot.top + plot.height);
    ctx.stroke();
    ctx.restore();
  }

  function drawReadout(plot, rows) {
    if (!rows.length) {
      return;
    }

    var width = Math.min(270, Math.max(190, plot.width - 16));
    var lineHeight = 18;
    var padding = 9;
    var height = padding * 2 + rows.length * lineHeight;
    var x = plot.left + plot.width - width - 8;
    var y = plot.top + 8;

    ctx.save();
    ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
    ctx.strokeStyle = "rgba(215, 222, 227, 0.95)";
    ctx.lineWidth = 1;
    ctx.fillRect(x, y, width, height);
    ctx.strokeRect(x, y, width, height);
    ctx.font = "12px system-ui, sans-serif";
    ctx.textBaseline = "middle";

    rows.forEach(function (row, index) {
      var cy = y + padding + lineHeight * index + lineHeight / 2;
      ctx.fillStyle = row.color || COLORS.text;
      ctx.fillRect(x + padding, cy - 4, 8, 8);
      ctx.fillStyle = COLORS.text;
      ctx.textAlign = "left";
      ctx.fillText(row.label, x + padding + 14, cy);
      ctx.textAlign = "right";
      ctx.fillText(row.value, x + width - padding, cy);
    });
    ctx.restore();
  }

  function nearestPoint(points, xValue, xRange) {
    if (!Number.isFinite(xValue)) {
      return null;
    }

    var best = null;
    var bestDistance = Infinity;
    points.forEach(function (point) {
      if (point.x < xRange.minX || point.x > xRange.maxX) {
        return;
      }
      var distance = Math.abs(point.x - xValue);
      if (distance < bestDistance) {
        best = point;
        bestDistance = distance;
      }
    });
    return best;
  }

  function pairAtStep(pairs, step) {
    for (var i = 0; i < pairs.length; i += 1) {
      if (pairs[i].x === step) {
        return pairs[i];
      }
    }
    return null;
  }

  function drawHover(model, plots) {
    var hoverPoint = nearestPoint(model.mainPoints, state.hoverX, model.xRange);
    if (!hoverPoint) {
      return;
    }

    var step = hoverPoint.x;
    var basePoint = model.base.byStep.get(step);
    var testPoint = model.test.byStep.get(step);
    var pair = pairAtStep(model.pairs, step);
    var mainRows = [{ label: "step", value: String(step), color: COLORS.axis }];

    if (basePoint) {
      mainRows.push({ label: runLabel("base"), value: formatNumber(basePoint.y), color: COLORS.base });
    }
    if (testPoint) {
      mainRows.push({ label: runLabel("test"), value: formatNumber(testPoint.y), color: COLORS.test });
    }

    drawCrosshair(model.mainBounds, plots.main, step);
    drawCrosshair(model.errorBounds, plots.error, step);
    drawReadout(plots.main, mainRows);

    if (pair) {
      drawReadout(plots.error, [
        { label: "step", value: String(step), color: COLORS.axis },
        { label: errorLabel(), value: formatNumber(errorValue(pair, state.errorType)), color: COLORS.error }
      ]);
    }
  }

  function drawSelection(rect) {
    if (state.dragStart === null || state.dragEnd === null) {
      return;
    }
    var x = Math.min(state.dragStart, state.dragEnd);
    var width = Math.abs(state.dragEnd - state.dragStart);
    ctx.fillStyle = "rgba(31, 111, 235, 0.14)";
    ctx.fillRect(x, 0, width, rect.height);
  }

  function renderLegend() {
    var items = [];
    if (state.runs.base) {
      items.push({ name: runLabel("base"), color: COLORS.base });
    }
    if (state.runs.test) {
      items.push({ name: runLabel("test"), color: COLORS.test });
    }
    if (state.runs.base && state.runs.test) {
      items.push({ name: errorLabel(), color: COLORS.error });
    }

    els.legend.innerHTML = "";
    items.forEach(function (item) {
      var el = document.createElement("span");
      var swatch = document.createElement("span");
      var text = document.createElement("span");
      el.className = "legend-item";
      swatch.className = "legend-swatch";
      swatch.style.background = item.color;
      text.textContent = item.name;
      el.appendChild(swatch);
      el.appendChild(text);
      els.legend.appendChild(el);
    });
  }

  function render() {
    resizeCanvas();
    var rect = els.canvas.getBoundingClientRect();
    ctx.clearRect(0, 0, rect.width, rect.height);
    renderLegend();

    var model = buildModel();
    updateRangePlaceholders(model);
    updateStats(model);

    if (!model.hasBase && !model.hasTest) {
      els.chartTitle.textContent = "Select logs to compare";
      els.status.textContent = "Upload, drop logs, or load the bundled examples.";
      drawEmpty(rect, "Waiting for log files");
      return;
    }

    if (!state.metric) {
      els.chartTitle.textContent = "No numeric metric";
      els.status.textContent = model.hasBase && model.hasTest ? "The selected files do not share numeric iteration fields." : "The selected file has no numeric iteration fields.";
      drawEmpty(rect, "No numeric fields");
      return;
    }

    if (!model.xRange) {
      els.chartTitle.textContent = state.metric;
      els.status.textContent = "The loaded logs have no overlapping step range for this metric.";
      drawEmpty(rect, "No overlapping step range");
      return;
    }

    if (!model.mainBounds) {
      els.chartTitle.textContent = state.metric;
      els.status.textContent = "No visible values for " + state.metric + ".";
      drawEmpty(rect, "No visible values for " + state.metric);
      return;
    }

    var plots = layout(rect);
    els.chartTitle.textContent = state.metric;
    els.chartSubtitle.textContent = "Drag across the main plot to zoom; Reset zoom restores both plots.";
    els.status.textContent = model.hasBase && model.hasTest
      ? state.runs.base.name + " vs " + state.runs.test.name + ". Display range is the overlapping step range; error stats use matched iterations in the selected step range."
      : activeRuns()[0].name + ". Load the second log to enable comparison error.";

    drawAxes(model.mainBounds, plots.main, { showXLabels: false, label: state.metric });
    drawRangeOverlay(model.statRange, model.mainBounds, plots.main);
    drawSeries(model.base.points, model.mainBounds, plots.main, COLORS.base);
    drawSeries(model.test.points, model.mainBounds, plots.main, COLORS.test);

    drawAxes(model.errorBounds, plots.error, { showXLabels: true, label: errorLabel() });
    drawRangeOverlay(model.statRange, model.errorBounds, plots.error);
    if (model.pairs.length) {
      drawSeries(model.errorPoints, model.errorBounds, plots.error, COLORS.error);
    } else {
      drawMessage(plots.error, "Load both logs to show comparison error");
    }

    drawHover(model, plots);
    drawSelection(rect);
  }

  function setRun(kind, run) {
    state.runs[kind] = run;
    updateMetricOptions();
    state.view = null;
    state.hoverX = null;
    render();
  }

  function loadFileInto(kind, file) {
    if (!file) {
      return Promise.resolve(null);
    }

    els.status.textContent = "Reading " + file.name + "...";
    return readLocalFile(file, kind).then(function (run) {
      setRun(kind, run);
      return run;
    }).catch(function (error) {
      els.status.textContent = error.message;
      throw error;
    });
  }

  function nextDropTarget() {
    return state.runs.base ? "test" : "base";
  }

  function handleDroppedFiles(fileList) {
    var files = Array.from(fileList || []).filter(function (file) { return file && file.name; });
    if (!files.length) {
      return;
    }

    files.reduce(function (chain, file) {
      return chain.then(function () {
        return loadFileInto(nextDropTarget(), file).catch(function () { return null; });
      });
    }, Promise.resolve()).then(function () {
      var baseName = state.runs.base ? state.runs.base.name : "none";
      var testName = state.runs.test ? state.runs.test.name : "none";
      els.status.textContent = "Loaded baseline: " + baseName + "; test: " + testName + ".";
    });
  }

  function setDragActive(active) {
    document.body.classList.toggle("drag-over", active);
    if (els.dropOverlay) {
      els.dropOverlay.setAttribute("aria-hidden", active ? "false" : "true");
    }
  }

  function hasDraggedFiles(event) {
    return event.dataTransfer && Array.from(event.dataTransfer.types || []).indexOf("Files") !== -1;
  }

  function canvasXToIteration(canvasX) {
    var model = buildModel();
    if (!model.xRange) {
      return null;
    }
    var plot = layout(els.canvas.getBoundingClientRect()).main;
    var x = clamp(canvasX, plot.left, plot.left + plot.width);
    return model.xRange.minX + ((x - plot.left) / plot.width) * (model.xRange.maxX - model.xRange.minX);
  }

  function pointInPlot(x, y, plot) {
    return x >= plot.left && x <= plot.left + plot.width && y >= plot.top && y <= plot.top + plot.height;
  }

  function handleMouseMove(event) {
    if (state.dragStart !== null) {
      state.dragEnd = event.offsetX;
      render();
      return;
    }

    if (!state.metric || !activeRuns().length) {
      return;
    }

    var plots = layout(els.canvas.getBoundingClientRect());
    state.hoverX = pointInPlot(event.offsetX, event.offsetY, plots.main) || pointInPlot(event.offsetX, event.offsetY, plots.error)
      ? canvasXToIteration(event.offsetX)
      : null;
    render();
  }

  function bindEvents() {
    els.baseFile.addEventListener("change", function () {
      loadFileInto("base", els.baseFile.files[0]).catch(function () {});
    });

    els.testFile.addEventListener("change", function () {
      loadFileInto("test", els.testFile.files[0]).catch(function () {});
    });

    els.metricSelect.addEventListener("change", function () {
      state.metric = els.metricSelect.value;
      state.view = null;
      state.hoverX = null;
      render();
    });

    els.errorType.addEventListener("change", function () {
      state.errorType = els.errorType.value;
      render();
    });

    els.baseLegend.addEventListener("input", render);
    els.testLegend.addEventListener("input", render);

    els.rangeStart.addEventListener("input", function () {
      state.rangeStart = els.rangeStart.value;
      render();
    });

    els.rangeEnd.addEventListener("input", function () {
      state.rangeEnd = els.rangeEnd.value;
      render();
    });

    els.clearRange.addEventListener("click", function () {
      state.rangeStart = "";
      state.rangeEnd = "";
      els.rangeStart.value = "";
      els.rangeEnd.value = "";
      render();
    });

    els.loadSamples.addEventListener("click", function () {
      els.status.textContent = "Loading bundled logs...";
      Promise.all([
        fetchLog("../example-logs/stdout-A100.log", "stdout-A100.log"),
        fetchLog("../example-logs/stdout-S5000.log", "stdout-S5000.log")
      ]).then(function (runs) {
        state.runs.base = runs[0];
        state.runs.test = runs[1];
        els.baseLegend.value = "CUDA A100";
        els.testLegend.value = "S5000";
        updateMetricOptions();
        state.view = null;
        state.hoverX = null;
        render();
      }).catch(function (error) {
        els.status.textContent = error.message + ". Start a local server from the repository root or upload files manually.";
      });
    });

    els.resetZoom.addEventListener("click", function () {
      state.view = null;
      state.hoverX = null;
      render();
    });

    els.canvas.addEventListener("mousedown", function (event) {
      if (!state.metric || !activeRuns().length) {
        return;
      }
      var mainPlot = layout(els.canvas.getBoundingClientRect()).main;
      if (!pointInPlot(event.offsetX, event.offsetY, mainPlot)) {
        return;
      }
      state.dragStart = event.offsetX;
      state.dragEnd = event.offsetX;
      render();
    });

    els.canvas.addEventListener("mousemove", handleMouseMove);

    els.canvas.addEventListener("mouseleave", function () {
      state.hoverX = null;
      render();
    });

    window.addEventListener("mouseup", function () {
      if (state.dragStart === null || state.dragEnd === null) {
        state.dragStart = null;
        state.dragEnd = null;
        return;
      }

      if (Math.abs(state.dragEnd - state.dragStart) > 12) {
        var a = canvasXToIteration(state.dragStart);
        var b = canvasXToIteration(state.dragEnd);
        if (a !== null && b !== null) {
          state.view = { minX: Math.min(a, b), maxX: Math.max(a, b) };
          state.hoverX = null;
        }
      }

      state.dragStart = null;
      state.dragEnd = null;
      render();
    });

    window.addEventListener("resize", render);

    document.addEventListener("dragenter", function (event) {
      if (!hasDraggedFiles(event)) {
        return;
      }
      event.preventDefault();
      state.dragDepth += 1;
      setDragActive(true);
    });

    document.addEventListener("dragover", function (event) {
      if (!hasDraggedFiles(event)) {
        return;
      }
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
    });

    document.addEventListener("dragleave", function (event) {
      if (!hasDraggedFiles(event)) {
        return;
      }
      event.preventDefault();
      state.dragDepth = Math.max(0, state.dragDepth - 1);
      if (state.dragDepth === 0) {
        setDragActive(false);
      }
    });

    document.addEventListener("drop", function (event) {
      if (!hasDraggedFiles(event)) {
        return;
      }
      event.preventDefault();
      state.dragDepth = 0;
      setDragActive(false);
      handleDroppedFiles(event.dataTransfer.files);
    });
  }

  bindEvents();
  updateMetricOptions();
  render();
}());
