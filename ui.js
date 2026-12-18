(function () {
  'use strict';
  var D = window.GAME_DATA;
  var E = window.Engine;
  var AI = window.AI;

  var COLORS = {
    alamein: { axis: '#d1a44e', cw: '#5fa3d6' },
    dunkirk: { de: '#8a99a8', al: '#5fa9e2' },
    kharkov: { de: '#9aa5ad', su: '#d24f40' },
    compass: { br: '#c99c5a', it: '#7fa268' }
  };
  var PHASE_NAMES = { move: '移动阶段', combat: '攻击阶段', reinf: '援军阶段' };
  var TERR_NAMES = { plain: '平地', hill: '山地', forest: '森林', swamp: '湿地', urban: '城镇', sea: '海洋', coast: '海岸' };
  var RES_DESC = {
    AE: '攻方全灭', AR: '攻方退却1格并混乱', EX: '激战：双方各清除最弱1单位', C: '接触：无效果',
    DR1: '守方退却1格并混乱', DR2: '守方退却2格并混乱', DR3: '守方退却3格并混乱', DR4: '守方退却4格并混乱', DE: '守方全灭'
  };
  var SPEED_DELAY = { slow: 1200, normal: 650, fast: 260, turbo: 45 };
  var GAME_ORDER = ['alamein', 'dunkirk', 'kharkov', 'compass'];

  var App = {
    gid: null, data: null, st: null,
    mode: 'human', humanSide: null, speed: 'normal', paused: false,
    selectedUid: null, selectedCell: null, selectedReinf: null,
    preview: null, timer: null, timerToken: 0,
    phaseSnap: null, suppressClick: false, drag: null,
    lastLogLen: -1, lastLogGid: null, legendGid: null,
    zoom: null, minZoom: 0.2, maxZoom: 2.8, userZoomed: false,
    points: {}, sharedCache: {}, reachCache: null, reinfValidCache: null,
    modalType: null
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '"' ? '&quot;' : '&#39;';
    });
  }
  function cloneState() { return JSON.parse(JSON.stringify(App.st)); }
  function sideShort(side) { return (App.data.sides[side] && App.data.sides[side].short) || side; }
  function sideFull(side) { return (App.data.sides[side] && App.data.sides[side].name) || sideShort(side); }
  function sideColor(side) {
    return (COLORS[App.gid] && COLORS[App.gid][side]) || (App.data.sides[side] && App.data.sides[side].color) || '#c9b37a';
  }
  function phaseName(t) { return PHASE_NAMES[t] || t; }
  function cellCityName(cid) {
    var d = App.data;
    if (!d) return '';
    if (d.cities && !Array.isArray(d.cities) && typeof d.cities === 'object') return d.cities[cid] || '';
    if (d.cityNames && d.cityNames[cid]) return d.cityNames[cid];
    return '';
  }
  function unitName(uid) { return (App.data.units[uid] && App.data.units[uid].n) || uid; }
  function unitKindLabel(ud) { return ud.tank ? '战车单位' : '步兵单位'; }
  function zoneText(rz) {
    if (rz === 'de_any') return '德军任意入场区';
    return '入场区 ' + rz;
  }
  function isHumanTurn() {
    var st = App.st;
    if (!st || st.result) return false;
    if (App.mode === 'hotseat') return true;
    if (App.mode === 'human') return st.activeSide === App.humanSide;
    return false;
  }
  function isWatch() { return App.mode === 'watch'; }

  function toast(msg, isError) {
    var wrap = $('toastWrap');
    if (!wrap) return;
    var el = document.createElement('div');
    el.className = 'toast' + (isError ? ' error' : '');
    el.textContent = msg;
    wrap.appendChild(el);
    while (wrap.children.length > 2) wrap.removeChild(wrap.firstChild);
    setTimeout(function () {
      if (el.parentNode === wrap) wrap.removeChild(el);
    }, isError ? 3400 : 2400);
  }
  function setThinking(show, text) {
    var el = $('aiThinking');
    if (!el) return;
    if (show) {
      if (text) $('aiThinkingText').textContent = text;
      el.classList.add('show');
    } else {
      el.classList.remove('show');
    }
  }

  function init() {
    renderTabs();
    bindEvents();
    startGame('alamein');
  }

  function renderTabs() {
    var html = '';
    for (var i = 0; i < GAME_ORDER.length; i++) {
      var gid = GAME_ORDER[i];
      var g = D.games[gid];
      if (!g) continue;
      html += '<button class="game-tab' + (gid === App.gid ? ' active' : '') + '" data-game="' + gid + '">' +
        '<span class="gt-cn">' + esc(g.title) + '</span>' +
        '<span class="gt-en">' + esc(g.en + ' · ' + g.turns + ' 回合') + '</span>' +
        '</button>';
    }
    $('gameTabs').innerHTML = html;
  }

  function bindEvents() {
    $('gameTabs').addEventListener('click', function (e) {
      var btn = e.target.closest('.game-tab');
      if (!btn) return;
      var gid = btn.getAttribute('data-game');
      if (gid && gid !== App.gid) {
        startGame(gid);
        toast('已切换战役：' + D.games[gid].title);
      }
    });
    $('modeSeg').addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-mode]');
      if (btn) setMode(btn.getAttribute('data-mode'));
    });
    $('sideSeg').addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-side]');
      if (btn) setHumanSide(btn.getAttribute('data-side'));
    });
    $('speedSeg').addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-speed]');
      if (btn) setSpeed(btn.getAttribute('data-speed'));
    });
    $('btnRules').addEventListener('click', openRulesModal);
    $('btnRestart').addEventListener('click', function () {
      startGame(App.gid);
      toast('已重开本局（新随机种子）');
    });
    $('btnUndo').addEventListener('click', undoPhase);
    $('btnEndPhase').addEventListener('click', onEndPhase);
    $('btnPause').addEventListener('click', togglePause);
    $('btnStep').addEventListener('click', stepAi);
    $('zoomIn').addEventListener('click', function () { zoomBy(1.25); });
    $('zoomOut').addEventListener('click', function () { zoomBy(1 / 1.25); });
    $('zoomFit').addEventListener('click', function () { fitMap(); });
    $('leftContent').addEventListener('click', onLeftClick);
    $('hexSvg').addEventListener('click', onHexSvgClick);
    $('hexSvg').addEventListener('mousemove', onHexSvgMove);
    $('hexSvg').addEventListener('mouseleave', hideTip);
    $('tokenLayer').addEventListener('click', onTokenLayerClick);
    $('tokenLayer').addEventListener('mousemove', onTokenLayerMove);
    $('tokenLayer').addEventListener('mouseleave', hideTip);
    $('modalRoot').addEventListener('click', onModalClick);
    $('modalRoot').addEventListener('change', onModalChange);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if ($('modalRoot').classList.contains('open')) closeModal();
      }
    });
    var vp = $('mapViewport');
    vp.addEventListener('mousedown', onMapMouseDown);
    window.addEventListener('mousemove', onMapMouseMove);
    window.addEventListener('mouseup', onMapMouseUp);
    vp.addEventListener('wheel', onMapWheel, { passive: false });
    window.addEventListener('resize', function () {
      if (!App.data) return;
      if (!App.userZoomed) fitMap();
      else clampView();
    });
  }

  function startGame(gid, opts) {
    opts = opts || {};
    clearTimeout(App.timer);
    App.timer = null;
    App.timerToken++;
    setThinking(false);
    App.gid = gid;
    App.data = D.games[gid];
    var seed = opts.seed || (Math.floor(Math.random() * 899999) + 100000);
    App.st = E.createGame(gid, { seed: seed });
    if (!App.humanSide || !App.data.sides[App.humanSide]) App.humanSide = App.data.firstSide;
    App.selectedUid = null;
    App.selectedCell = null;
    App.selectedReinf = null;
    App.preview = null;
    App.paused = false;
    App.phaseSnap = null;
    App.lastLogLen = -1;
    App.lastLogGid = null;
    App.legendGid = null;
    App.userZoomed = false;
    App.reachCache = null;
    App.reinfValidCache = null;
    App.modalType = null;
    App.pendingResultModal = false;
    closeModal();
    $('app').setAttribute('data-game', gid);
    $('leftContent').parentElement.scrollTop = 0;
    buildMapBase();
    fitMap();
    renderTabs();
    renderSideSeg();
    var sc = $('leftContent').parentElement;
    sc.scrollTop = 0;
    onPhaseChanged();
    sc.scrollTop = 0;
  }

  function renderSideSeg() {
    if (!App.data) return;
    var html = '';
    var order = App.data.sideOrder;
    for (var i = 0; i < order.length; i++) {
      var s = order[i];
      var on = s === App.humanSide;
      html += '<button class="' + (on ? 'on' : '') + '" data-side="' + s + '">' +
        '<span class="side-dot" style="background:' + sideColor(s) + '"></span>' + esc(sideShort(s)) + '</button>';
    }
    $('sideSeg').innerHTML = html;
  }

  function setMode(mode) {
    if (mode !== 'human' && mode !== 'hotseat' && mode !== 'watch') return;
    if (mode === App.mode) return;
    App.mode = mode;
    App.paused = false;
    if (!App.humanSide || !App.data.sides[App.humanSide]) App.humanSide = App.data.firstSide;
    App.selectedUid = null;
    App.selectedReinf = null;
    App.preview = null;
    if (App.st && !App.st.result) {
      if (isHumanTurn()) {
        if (!App.phaseSnap) App.phaseSnap = JSON.stringify(App.st);
      } else {
        App.phaseSnap = null;
      }
    }
    autoSelectReinfIfNeeded();
    updateAll();
    scheduleAuto();
    if (mode === 'hotseat') toast('双人对战：双方轮流在同一设备上操作');
    else if (mode === 'watch') toast('AI 观战：双方由 AI 自动推演，可暂停或单步');
    else toast('人机对战：由你执掌 ' + sideShort(App.humanSide));
  }

  function setHumanSide(side) {
    if (!App.data.sides[side] || side === App.humanSide) return;
    App.humanSide = side;
    if (App.mode !== 'human') App.mode = 'human';
    App.selectedUid = null;
    App.selectedReinf = null;
    App.preview = null;
    App.phaseSnap = (App.st && !App.st.result && isHumanTurn()) ? JSON.stringify(App.st) : null;
    autoSelectReinfIfNeeded();
    renderSideSeg();
    updateAll();
    scheduleAuto();
    toast('已切换执掌方：' + sideShort(side));
  }

  function setSpeed(sp) {
    if (!SPEED_DELAY[sp]) return;
    App.speed = sp;
    updateTopControls();
    if (App.timer) scheduleAuto();
  }

  function togglePause() {
    if (!isWatch() || !App.st || App.st.result) return;
    App.paused = !App.paused;
    updateAll();
    scheduleAuto();
    toast(App.paused ? '观战已暂停，可点击“单步推进”逐阶段推演' : '继续 AI 观战');
  }

  function stepAi() {
    if (App.mode !== 'watch' || !App.st || App.st.result) return;
    App.paused = true;
    clearTimeout(App.timer);
    App.timer = null;
    App.timerToken++;
    setThinking(false);
    runAiPhase(App.timerToken);
  }

  function scheduleAuto() {
    clearTimeout(App.timer);
    App.timer = null;
    App.timerToken++;
    if (!App.st || App.st.result) {
      setThinking(false);
      return;
    }
    var auto = App.mode === 'watch' ? !App.paused : (App.mode === 'human' && App.st.activeSide !== App.humanSide);
    if (!auto) {
      setThinking(false);
      return;
    }
    var token = App.timerToken;
    var delay = SPEED_DELAY[App.speed] || 650;
    setThinking(App.speed !== 'turbo', App.mode === 'watch' ? 'AI 自动推演中…' : 'AI 对手推演中…');
    App.timer = setTimeout(function () {
      if (token !== App.timerToken) return;
      runAiPhase(token);
    }, delay);
  }

  function runAiPhase(token) {
    if (token !== undefined && token !== App.timerToken) return;
    clearTimeout(App.timer);
    App.timer = null;
    setThinking(false);
    if (!App.st || App.st.result) return;
    AI.runPhase(App.st);
    if (App.st.result) {
      finishGame();
      return;
    }
    var r = E.endPhase(App.st);
    if (!r.ok) {
      toast('AI 无法结束阶段：' + (r.reason || '未知原因'), true);
      App.paused = true;
      updateAll();
      return;
    }
    if (App.st.result) {
      finishGame();
      return;
    }
    onPhaseChanged();
  }

  function onPhaseChanged() {
    App.selectedUid = null;
    App.selectedCell = null;
    App.selectedReinf = null;
    App.preview = null;
    hideTip();
    if (!App.st || App.st.result) {
      finishGame();
      return;
    }
    App.phaseSnap = isHumanTurn() ? JSON.stringify(App.st) : null;
    autoSelectReinfIfNeeded();
    updateAll();
    scheduleAuto();
  }

  function finishGame() {
    clearTimeout(App.timer);
    App.timer = null;
    App.timerToken++;
    setThinking(false);
    App.selectedUid = null;
    App.selectedReinf = null;
    App.selectedCell = null;
    App.preview = null;
    App.phaseSnap = null;
    hideTip();
    updateAll();
    scheduleAuto();
    showResultModal();
  }

  function availableReinfHuman() {
    if (!App.st || App.st.result || !isHumanTurn()) return [];
    return E.availableReinforcements(App.st);
  }

  function autoSelectReinfIfNeeded() {
    if (!App.st || App.st.result || !isHumanTurn()) {
      App.selectedReinf = null;
      return;
    }
    var avail = E.availableReinforcements(App.st);
    if (!avail.length) {
      App.selectedReinf = null;
      return;
    }
    if (App.selectedReinf && avail.indexOf(App.selectedReinf) >= 0) {
      var curValid = E.validReinfCells(App.st, App.selectedReinf);
      if (curValid.length) return;
    }
    for (var i = 0; i < avail.length; i++) {
      if (E.validReinfCells(App.st, avail[i]).length) {
        App.selectedReinf = avail[i];
        return;
      }
    }
    App.selectedReinf = avail[0];
  }

  function updateTopControls() {
    var st = App.st, d = App.data;
    if (!st || !d) return;
    var modeBtns = $('modeSeg').querySelectorAll('button[data-mode]');
    for (var i = 0; i < modeBtns.length; i++) modeBtns[i].classList.toggle('on', modeBtns[i].getAttribute('data-mode') === App.mode);
    var speedBtns = $('speedSeg').querySelectorAll('button[data-speed]');
    for (var j = 0; j < speedBtns.length; j++) speedBtns[j].classList.toggle('on', speedBtns[j].getAttribute('data-speed') === App.speed);
    $('humanSideWrap').classList.toggle('hidden', App.mode !== 'human');
    var sideBtns = $('sideSeg').querySelectorAll('button[data-side]');
    for (var k = 0; k < sideBtns.length; k++) sideBtns[k].classList.toggle('on', sideBtns[k].getAttribute('data-side') === App.humanSide);
    var pill = '第 ' + st.turn + ' / ' + d.turns + ' 回合 · ' + sideShort(st.activeSide) + ' · ' + phaseName(st.phaseType);
    if (st.result) pill += ' · 已终局';
    $('turnPill').textContent = pill;
    var watch = App.mode === 'watch' && !st.result;
    $('btnPause').classList.toggle('hidden', !watch);
    $('btnPause').textContent = App.paused ? '继续推演' : '暂停推演';
    $('btnStep').classList.toggle('hidden', !watch);
    $('btnStep').disabled = !watch;
    var human = isHumanTurn();
    var undoBtn = $('btnUndo');
    undoBtn.disabled = !(human && App.phaseSnap && !st.result);
    var endBtn = $('btnEndPhase');
    endBtn.disabled = !human;
    if (st.result) endBtn.textContent = '战局已终';
    else if (human) endBtn.textContent = '结束阶段 ▸';
    else if (isWatch()) endBtn.textContent = App.paused ? '观战已暂停' : 'AI 推演中';
    else endBtn.textContent = 'AI 行动中';
  }

  function updateAll() {
    if (!App.st || !App.data) return;
    updateTopControls();
    $('app').setAttribute('data-game', App.gid);
    $('mapGameTitle').textContent = App.data.title;
    $('mapSubtitle').textContent = App.data.en + ' · ' + App.data.subtitle;
    if (App.legendGid !== App.gid) {
      $('mapLegend').innerHTML = buildLegendHtml();
      App.legendGid = App.gid;
    }
    renderLeft();
    renderTokens();
    renderDynamicOverlays();
    renderLog();
    renderPhaseBanner();
    updateMapLegendVisibility();
  }

  function updateMapLegendVisibility() {
    var lg = $('mapLegend');
    if (!lg) return;
    lg.style.display = lg.innerHTML ? 'flex' : 'none';
  }

  function buildLegendHtml() {
    function sw(bg, border, extra) {
      var st = 'background:' + bg + ';';
      if (border) st += 'border-color:' + border + ';' + (extra || '');
      return st;
    }
    function item(style, label) {
      return '<span class="legend-item"><span class="legend-sw" style="' + style + '"></span>' + label + '</span>';
    }
    var items = [];
    var gid = App.gid;
    if (gid === 'alamein') {
      items.push(item(sw('rgba(224,184,90,.16)', '#ecc364', 'border-style:dashed;'), '目标格'));
      items.push(item(sw('rgba(224,150,70,.22)', '#ffb65e'), '关键目标'));
      items.push(item(sw('rgba(210,205,190,.1)', 'rgba(220,214,195,.5)'), '阵地/城镇'));
      items.push(item(sw('rgba(170,125,75,.12)', 'rgba(200,155,100,.45)'), '山地'));
      items.push(item(sw('rgba(78,220,175,.28)', '#63e6bd'), '可移动'));
      items.push(item(sw('rgba(255,236,180,.08)', '#ffe8aa', 'border-style:dashed;'), '选中格'));
    } else if (gid === 'dunkirk') {
      items.push(item(sw('rgba(245,230,195,.08)', 'rgba(245,225,185,.5)'), '都市/港口'));
      items.push(item(sw('rgba(95,165,215,.14)', 'rgba(110,180,230,.5)', 'border-style:dashed;'), '南端/西端边缘'));
      items.push(item(sw('#5fa9dd', '#5fa9dd'), '河流'));
      items.push(item(sw('rgba(78,220,175,.28)', '#63e6bd'), '可移动'));
      items.push(item(sw('rgba(230,185,90,.3)', '#ffda85'), '援军落点'));
    } else if (gid === 'kharkov') {
      items.push(item(sw('rgba(245,230,195,.07)', 'rgba(245,225,185,.5)'), '都市'));
      items.push(item(sw('rgba(238,138,55,.18)', 'rgba(245,150,65,.75)'), '橙色铁道'));
      items.push(item(sw('rgba(238,208,90,.14)', 'rgba(240,212,100,.65)', 'border-style:dashed;'), '黄色支线'));
      items.push(item(sw('#4d9fe0', '#4d9fe0'), '大河 / 小河'));
      items.push(item(sw('rgba(232,214,172,.5)', 'rgba(232,214,172,.7)', 'border-style:dashed;'), '铁路线'));
      items.push(item(sw('rgba(200,62,48,.16)', '#e25a4a'), '苏占都市'));
      items.push(item(sw('rgba(150,160,170,.14)', '#b9c0c6'), '德占都市'));
      items.push(item(sw('rgba(78,220,175,.28)', '#63e6bd'), '可移动'));
    } else if (gid === 'compass') {
      items.push(item(sw('rgba(230,185,85,.18)', '#f0c466'), 'VP 据点'));
      items.push(item(sw('rgba(210,205,190,.09)', 'rgba(220,214,195,.5)'), '阵地'));
      items.push(item(sw('rgba(170,125,75,.12)', 'rgba(200,155,100,.45)'), '山地'));
      items.push(item(sw('#d9a35b', '#2b1c14'), '悬崖'));
      items.push(item(sw('rgba(235,90,70,.2)', '#eb5f4e', 'border-style:dashed;'), '英军出现区'));
      items.push(item(sw('rgba(95,200,150,.15)', 'rgba(105,215,165,.55)', 'border-style:dashed;'), '补给出口'));
      items.push(item(sw('rgba(78,220,175,.28)', '#63e6bd'), '可移动'));
    }
    items.push(item(sw('rgba(220,75,60,.22)', '#ff6f5c'), '攻击宣言'));
    return items.join('');
  }

  function points(cid) { return App.points[cid] || ''; }

  function pillTextWidth(text, fs) {
    var w = 0;
    for (var i = 0; i < text.length; i++) {
      var ch = text.charCodeAt(i);
      if (ch > 255) w += fs;
      else if (text[i] === ' ') w += fs * 0.34;
      else w += fs * 0.6;
    }
    return w;
  }

  function mapPill(x, y, text, cls, fontSize) {
    fontSize = fontSize || 21;
    var padX = 13;
    var w = pillTextWidth(text, fontSize) + padX * 2;
    var h = fontSize + 13;
    var b = App.cellBounds;
    if (b) {
      var minX = b.x + 10 + w / 2, maxX = b.x + b.w - 10 - w / 2;
      x = minX > maxX ? b.x + b.w / 2 : Math.max(minX, Math.min(maxX, x));
      var minY = b.y + 8 + h / 2, maxY = b.y + b.h - 8 - h / 2;
      y = minY > maxY ? b.y + b.h / 2 : Math.max(minY, Math.min(maxY, y));
    }
    var rectX = x - w / 2;
    var rectY = y - h / 2;
    return '<g class="map-label" pointer-events="none">' +
      '<rect class="label-pill ' + (cls || '') + '" x="' + rectX.toFixed(1) + '" y="' + rectY.toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + h + '" rx="' + (h / 2) + '"/>' +
      '<text x="' + x.toFixed(1) + '" y="' + (y + fontSize * 0.35).toFixed(1) + '" text-anchor="middle" font-size="' + fontSize + '">' + esc(text) + '</text>' +
      '</g>';
  }

  function sharedEdgePts(a, b) {
    var cacheKey = a < b ? a + '|' + b : b + '|' + a;
    if (App.sharedCache[cacheKey] !== undefined) return App.sharedCache[cacheKey];
    var d = App.data;
    var ca = d.cells[a], cb = d.cells[b];
    if (!ca || !cb) {
      App.sharedCache[cacheKey] = null;
      return null;
    }
    var common = [];
    for (var i = 0; i < ca.p.length; i++) {
      for (var j = 0; j < cb.p.length; j++) {
        if (Math.abs(ca.p[i][0] - cb.p[j][0]) < 2.2 && Math.abs(ca.p[i][1] - cb.p[j][1]) < 2.2) {
          var dup = false;
          for (var k = 0; k < common.length; k++) {
            if (Math.abs(common[k][0] - ca.p[i][0]) < 1 && Math.abs(common[k][1] - ca.p[i][1]) < 1) dup = true;
          }
          if (!dup) common.push(ca.p[i]);
        }
      }
    }
    if (common.length >= 2) {
      App.sharedCache[cacheKey] = [common[0], common[1]];
      return App.sharedCache[cacheKey];
    }
    var mx = (ca.x + cb.x) / 2, my = (ca.y + cb.y) / 2;
    var dx = cb.x - ca.x, dy = cb.y - ca.y;
    var len = Math.sqrt(dx * dx + dy * dy) || 1;
    var px = -dy / len * 44, py = dx / len * 44;
    App.sharedCache[cacheKey] = [[mx - px, my - py], [mx + px, my + py]];
    return App.sharedCache[cacheKey];
  }

  function edgeLine(a, b, classNames) {
    var seg = sharedEdgePts(a, b);
    if (!seg) return '';
    return '<line class="' + classNames + '" x1="' + seg[0][0].toFixed(1) + '" y1="' + seg[0][1].toFixed(1) + '" x2="' + seg[1][0].toFixed(1) + '" y2="' + seg[1][1].toFixed(1) + '"/>';
  }

  function buildMapBase() {
    var d = App.data;
    App.points = {};
    for (var cid in d.cells) {
      var c = d.cells[cid];
      App.points[cid] = c.p.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' ');
    }
    App.sharedCache = {};
    var minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
    for (var cidB in d.cells) {
      var ccB = d.cells[cidB];
      for (var piB = 0; piB < ccB.p.length; piB++) {
        var pxB = ccB.p[piB][0], pyB = ccB.p[piB][1];
        if (pxB < minX) minX = pxB;
        if (pxB > maxX) maxX = pxB;
        if (pyB < minY) minY = pyB;
        if (pyB > maxY) maxY = pyB;
      }
    }
    if (minX > maxX) { minX = 0; minY = 0; maxX = d.mapW; maxY = d.mapH; }
    App.cellBounds = { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
    var stage = $('mapStage');
    stage.style.width = d.mapW + 'px';
    stage.style.height = d.mapH + 'px';
    var img = $('mapImg');
    img.src = d.map;
    var svg = $('hexSvg');
    svg.setAttribute('width', d.mapW);
    svg.setAttribute('height', d.mapH);
    svg.setAttribute('viewBox', '0 0 ' + d.mapW + ' ' + d.mapH);

    var fills = [], hexes = [], edges = [], labels = [];
    var gid = App.gid;
    function addFill(cls, list) {
      if (!list) return;
      var seen = {};
      for (var i = 0; i < list.length; i++) {
        var id = list[i];
        if (seen[id] || !d.cells[id]) continue;
        seen[id] = 1;
        fills.push('<polygon class="static-ov ' + cls + '" points="' + points(id) + '"/>');
      }
    }
    function addFillFromSet(cls, arr) { addFill(cls, arr); }

    if (gid === 'alamein') {
      var hills = [];
      for (var hid in d.cells) if (d.cells[hid].t === 'hill') hills.push(hid);
      addFill('ov-hill', hills);
      addFill('ov-fort', d.forts);
      addFill('ov-city', Object.keys(d.towns || {}));
      addFill('ov-goal', d.goals);
      var keys = ['1109', '1110', '0415'];
      for (var ki = 0; ki < keys.length; ki++) {
        if (d.cells[keys[ki]]) fills.push('<polygon class="static-ov ov-goal ov-key" points="' + points(keys[ki]) + '"/>');
      }
      if (d.cells['1109'] && d.cells['1110']) {
        var lx = (d.cells['1109'].x + d.cells['1110'].x) / 2;
        var ly = Math.min(d.cells['1109'].y, d.cells['1110'].y) - 46;
        labels.push(mapPill(lx, ly, '★ 岭阵地 1109 / 1110', 'gold', 20));
      }
      if (d.cells['0415']) labels.push(mapPill(d.cells['0415'].x, d.cells['0415'].y - 46, '★ 阿拉曼 0415', 'gold', 20));
      if (d.cells['0401']) labels.push(mapPill(d.cells['0401'].x, d.cells['0401'].y - 43, '沿海道路 04 列', 'olive', 18));
      if (d.cells['0402']) labels.push(mapPill(d.cells['0402'].x, d.cells['0402'].y + 46, '小学', 'olive', 17));
    } else if (gid === 'dunkirk') {
      addFill('ov-edge', d.southEdge);
      addFill('ov-edge', d.westEdge);
      addFill('ov-city', d.cities);
      for (var pi = 0; pi < d.ports.length; pi++) {
        var pcid = d.ports[pi];
        if (!d.cells[pcid]) continue;
        var pname = (d.cityNames && d.cityNames[pcid]) || ('港口 ' + pcid);
        labels.push(mapPill(d.cells[pcid].x, d.cells[pcid].y + 47, '⚓ ' + pname, 'blue', 20));
      }
      if (d.southEdge.length) {
        var sx = 0, sy = 0;
        for (var si = 0; si < d.southEdge.length; si++) {
          var sc = d.cells[d.southEdge[si]];
          if (sc) { sx += sc.x; sy += sc.y; }
        }
        sx /= d.southEdge.length; sy /= d.southEdge.length;
        labels.push(mapPill(sx, sy + 62, '南端边缘 · 补给出口', 'blue', 20));
      }
      if (d.westEdge.length) {
        var wx = 0, wy = 0;
        for (var wi = 0; wi < d.westEdge.length; wi++) {
          var wc = d.cells[d.westEdge[wi]];
          if (wc) { wx += wc.x; wy += wc.y; }
        }
        wx /= d.westEdge.length; wy /= d.westEdge.length;
        labels.push(mapPill(wx, wy - 58, '西端边缘', 'blue', 19));
      }
    } else if (gid === 'kharkov') {
      var railY = [], railO = [];
      if (d.targets) {
        railY = d.targets.yellow.slice();
        railO = d.targets.orange.slice();
      }
      addFill('ov-rail-yellow', railY);
      addFill('ov-rail-orange', railO);
      addFill('ov-city', Object.keys(d.cities));
      if (d.cells['0734']) labels.push(mapPill(d.cells['0734'].x, d.cells['0734'].y - 46, '★ 波尔塔瓦', 'gold', 21));
      if (d.cells['1833']) labels.push(mapPill(d.cells['1833'].x, d.cells['1833'].y - 46, '★ 第聂伯罗', 'gold', 21));
      var hk = ['0624', '0625', '0724', '0725'].filter(function (id) { return !!d.cells[id]; });
      if (hk.length) {
        var hx = 0, hy = 0, minY = 1e9;
        for (var hi = 0; hi < hk.length; hi++) {
          var hc = d.cells[hk[hi]];
          hx += hc.x; hy += hc.y;
          if (hc.y < minY) minY = hc.y;
        }
        hx /= hk.length;
        labels.push(mapPill(hx, minY - 52, '★ 哈尔科夫', 'gold', 22));
      }
    } else if (gid === 'compass') {
      addFill('ov-hill', d.hills);
      addFill('ov-fort', d.forts);
      addFill('ov-brsupply', d.brSupply);
      addFill('ov-appearance', d.appearance);
      addFill('ov-vp', Object.keys(d.vp));
      for (var vc in d.vp) {
        if (!d.cells[vc]) continue;
        labels.push(mapPill(d.cells[vc].x, d.cells[vc].y - 48, '★ ' + vc + ' · ' + d.vp[vc] + '分', 'gold', 20));
      }
      if (d.appearance.length) {
        var ax = 0, ay = 0, aMinY = 1e9;
        for (var ai = 0; ai < d.appearance.length; ai++) {
          var ac = d.cells[d.appearance[ai]];
          if (!ac) continue;
          ax += ac.x; ay += ac.y;
          if (ac.y < aMinY) aMinY = ac.y;
        }
        labels.push(mapPill(ax / d.appearance.length, aMinY - 58, '英军出现区', 'red', 21));
      }
      if (d.brSupply.length) {
        var bx = 0, by = 0, bMaxY = -1e9;
        for (var bi = 0; bi < d.brSupply.length; bi++) {
          var bc = d.cells[d.brSupply[bi]];
          if (!bc) continue;
          bx += bc.x; by += bc.y;
          if (bc.y > bMaxY) bMaxY = bc.y;
        }
        labels.push(mapPill(bx / d.brSupply.length, bMaxY + 58, '右侧边缘 · 补给出口', 'green', 20));
      }
    }

    if (d.rivers) {
      for (var rk in d.rivers) {
        var rp = rk.split('|');
        if (rp.length === 2) {
          var cls = (gid === 'kharkov' && d.rivers[rk] === 'small') ? 'river small' : 'river big';
          if (gid === 'dunkirk') cls = 'river big';
          edges.push(edgeLine(rp[0], rp[1], cls));
        }
      }
    }
    if (d.railEdges) {
      for (var ri = 0; ri < d.railEdges.length; ri++) {
        var rr = d.railEdges[ri].split('|');
        if (rr.length === 2) edges.push(edgeLine(rr[0], rr[1], 'railedge'));
      }
    }
    if (d.cliffs) {
      for (var ci = 0; ci < d.cliffs.length; ci++) {
        var cp = d.cliffs[ci].split('|');
        if (cp.length === 2) {
          edges.push(edgeLine(cp[0], cp[1], 'cliff'));
          edges.push(edgeLine(cp[0], cp[1], 'cliff-hi'));
        }
      }
    }

    for (var hid2 in d.cells) {
      hexes.push('<polygon class="hexcell" data-cell="' + hid2 + '" points="' + points(hid2) + '"/>');
    }

    var defs = '<defs>' +
      '<pattern id="hatchRed" width="16" height="16" patternTransform="rotate(45)" patternUnits="userSpaceOnUse">' +
      '<rect width="16" height="16" fill="rgba(190,60,45,0.09)"/>' +
      '<line x1="0" y1="0" x2="0" y2="16" stroke="rgba(240,95,75,0.5)" stroke-width="4"/>' +
      '</pattern>' +
      '</defs>';

    svg.innerHTML = defs +
      '<g class="static-ov-group">' + fills.join('') + '</g>' +
      '<g class="hex-group">' + hexes.join('') + '</g>' +
      '<g class="edge-group static-ov">' + edges.join('') + '</g>' +
      '<g class="label-group static-ov">' + labels.join('') + '</g>' +
      '<g id="dynOverlay" class="dyn-ov"></g>';
  }

  function fitMap() {
    var vp = $('mapViewport'), d = App.data;
    if (!vp || !d) return;
    var w = vp.clientWidth, h = vp.clientHeight;
    if (!w || !h) return;
    var b = App.cellBounds || { x: 0, y: 0, w: d.mapW, h: d.mapH };
    var baseK = Math.min(w / (b.w + 80), h / (b.h + 80)) * 0.985;
    if (baseK <= 0) return;
    var k = baseK;
    var cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    if (Object.keys(d.cells).length > 600) {
      k = baseK * 1.68;
      var ux = 0, uy = 0, un = 0;
      if (App.st && App.st.units) {
        for (var ftUid in App.st.units) {
          var ftU = App.st.units[ftUid];
          if (!ftU.alive || !ftU.cell) continue;
          var ftC = d.cells[ftU.cell];
          if (!ftC) continue;
          ux += ftC.x; uy += ftC.y; un++;
        }
      }
      if (un > 0) { cx = ux / un; cy = uy / un; }
      else { cx = d.mapW / 2; cy = d.mapH / 2; }
      var halfW = w / (2 * k), halfH = h / (2 * k);
      cx = b.w <= halfW * 2 ? b.x + b.w / 2 : Math.max(b.x + halfW, Math.min(b.x + b.w - halfW, cx));
      cy = b.h <= halfH * 2 ? b.y + b.h / 2 : Math.max(b.y + halfH, Math.min(b.y + b.h - halfH, cy));
    }
    App.zoom = { k: k, tx: w / 2 - cx * k, ty: h / 2 - cy * k };
    var fitFull = Math.min(w / d.mapW, h / d.mapH) * 0.9;
    App.minZoom = Math.min(fitFull, baseK * 0.72);
    App.maxZoom = Math.max(2.6, k * 3.4);
    App.userZoomed = false;
    applyTransform();
  }
  function clampView() {
    var vp = $('mapViewport'), d = App.data;
    if (!vp || !d || !App.zoom) return;
    var w = vp.clientWidth, h = vp.clientHeight;
    var mw = d.mapW * App.zoom.k, mh = d.mapH * App.zoom.k;
    var margin = 140;
    var minTx = Math.min(w - mw - margin, margin), maxTx = Math.max(margin, w - mw - margin);
    if (mw < w) { minTx = (w - mw) / 2 - margin; maxTx = (w - mw) / 2 + margin; }
    var minTy = Math.min(h - mh - margin, margin), maxTy = Math.max(margin, h - mh - margin);
    if (mh < h) { minTy = (h - mh) / 2 - margin; maxTy = (h - mh) / 2 + margin; }
    App.zoom.tx = Math.max(minTx, Math.min(maxTx, App.zoom.tx));
    App.zoom.ty = Math.max(minTy, Math.min(maxTy, App.zoom.ty));
    applyTransform();
  }
  function applyTransform() {
    var z = App.zoom;
    if (!z) return;
    $('mapStage').style.transform = 'translate(' + z.tx.toFixed(2) + 'px,' + z.ty.toFixed(2) + 'px) scale(' + z.k.toFixed(4) + ')';
  }
  function zoomBy(factor) {
    var vp = $('mapViewport');
    if (!vp || !App.zoom) return;
    var rect = vp.getBoundingClientRect();
    zoomAt(rect.width / 2, rect.height / 2, factor);
  }
  function zoomAt(cx, cy, factor) {
    if (!App.zoom) return;
    var old = App.zoom;
    var k2 = Math.max(App.minZoom, Math.min(App.maxZoom, old.k * factor));
    if (k2 === old.k) return;
    var mx = (cx - old.tx) / old.k;
    var my = (cy - old.ty) / old.k;
    App.zoom = { k: k2, tx: cx - mx * k2, ty: cy - my * k2 };
    App.userZoomed = true;
    applyTransform();
  }
  function onMapMouseDown(e) {
    if (e.button !== 0) return;
    if (e.target.closest('.zoom-btn') || e.target.closest('.modal')) return;
    if (!App.zoom) return;
    App.drag = { x: e.clientX, y: e.clientY, tx: App.zoom.tx, ty: App.zoom.ty, moved: false };
  }
  function onMapMouseMove(e) {
    if (!App.drag) return;
    var dx = e.clientX - App.drag.x, dy = e.clientY - App.drag.y;
    if (!App.drag.moved && (Math.abs(dx) > 4 || Math.abs(dy) > 4)) {
      App.drag.moved = true;
      $('mapViewport').classList.add('dragging');
      hideTip();
    }
    if (App.drag.moved) {
      App.zoom.tx = App.drag.tx + dx;
      App.zoom.ty = App.drag.ty + dy;
      applyTransform();
    }
  }
  function onMapMouseUp() {
    if (!App.drag) return;
    var moved = App.drag.moved;
    App.drag = null;
    $('mapViewport').classList.remove('dragging');
    if (moved) {
      App.suppressClick = true;
      clampView();
      setTimeout(function () { App.suppressClick = false; }, 70);
    }
  }
  function onMapWheel(e) {
    if (!App.zoom) return;
    e.preventDefault();
    var vp = $('mapViewport');
    var rect = vp.getBoundingClientRect();
    var cx = e.clientX - rect.left, cy = e.clientY - rect.top;
    var factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
    zoomAt(cx, cy, factor);
  }

  function renderLeft() {
    var st = App.st, d = App.data;
    if (!st || !d) return;
    var panel = $('leftContent');
    var scroller = panel.parentElement;
    var scrollTop = scroller.scrollTop;
    var html = '';
    if (st.result) {
      html += '<div class="card" style="border-color:rgba(238,196,108,.5)">' +
        '<div class="card-h"><h3>终局战报</h3><span class="ch-note">已结束</span></div>' +
        '<div class="score-break" style="font-size:12px;color:#ecdab2;line-height:1.65">' + esc(st.result.reason) + '</div>' +
        '<div class="action-row"><button class="btn btn-gold btn-sm" data-action="show-result">查看终局战报</button></div>' +
        '</div>';
    }
    html += renderPhaseCard();
    html += renderScoreCard();
    html += renderReinfCard();
    if (App.selectedUid && st.units[App.selectedUid] && st.units[App.selectedUid].alive) {
      html += renderUnitCard(App.selectedUid);
    } else if (App.selectedCell && d.cells[App.selectedCell]) {
      html += renderCellCard(App.selectedCell);
    } else {
      html += renderGuideCard();
    }
    html += renderCombatCard();
    panel.innerHTML = html;
    scroller.scrollTop = scrollTop;
  }

  function renderPhaseCard() {
    var st = App.st, d = App.data;
    var activeColor = sideColor(st.activeSide);
    var modeNote = App.mode === 'human' ? (isHumanTurn() ? '由你指挥' : '由 AI 对手指挥') :
      (App.mode === 'watch' ? (App.paused ? '观战已暂停' : 'AI 自动观战') : '双人轮流指挥');
    var track = '';
    for (var i = 0; i < d.phases.length; i++) {
      var ph = d.phases[i];
      var cls = i < st.phaseIdx ? 'done' : (i === st.phaseIdx ? 'current' : '');
      track += '<span class="track-item ' + cls + '"><span class="side-dot" style="background:' + sideColor(ph[0]) + '"></span>' +
        esc(sideShort(ph[0])) + '·' + esc(phaseName(ph[1])) + '</span>';
    }
    return '<div class="card">' +
      '<div class="card-h"><h3>战局态势</h3><span class="ch-note">' + esc(d.en) + '</span></div>' +
      '<div class="phase-top">' +
      '<div class="turn-big">第 ' + st.turn + ' 回合<small>/ 共 ' + d.turns + ' 回合</small></div>' +
      '<div class="phase-now" style="background:' + activeColor + '">' + esc(sideShort(st.activeSide)) + ' · ' + esc(phaseName(st.phaseType)) + '</div>' +
      '</div>' +
      '<div class="side-line">' +
      '<span class="side-badge"><span class="side-dot" style="background:' + activeColor + '"></span>' + esc(sideShort(st.activeSide)) + '行动</span>' +
      '<span>' + esc(modeNote) + '</span>' +
      '<span style="margin-left:auto;color:#6f7668">种子 #' + st.seed + '</span>' +
      '</div>' +
      '<div class="phase-track">' + track + '</div>' +
      '</div>';
  }

  function renderScoreCard() {
    var st = App.st, d = App.data, gid = App.gid;
    if (gid === 'alamein') return renderScoreAlamein();
    if (gid === 'dunkirk') return renderScoreDunkirk();
    if (gid === 'kharkov') return renderScoreKharkov();
    if (gid === 'compass') return renderScoreCompass();
    return '';
  }

  function renderScoreAlamein() {
    var st = App.st, d = App.data;
    var occ = {};
    for (var uid in st.units) {
      var u = st.units[uid];
      if (u.alive && u.side === 'axis' && u.cell) {
        if (d.goals.indexOf(u.cell) >= 0) occ[u.cell] = 1;
      }
    }
    var count = Object.keys(occ).length;
    var roadOcc = 0;
    for (var ri = 0; ri < d.roadEast.length; ri++) if (occ[d.roadEast[ri]]) roadOcc++;
    var breakable = 0;
    var cwZoc = null;
    if (st.phaseType === 'move' && st.activeSide === 'cw' && !st.result) cwZoc = E.computeZOC(st, 'cw');
    for (var uid2 in st.units) {
      var cu = st.units[uid2];
      if (cu.alive && cu.side === 'cw' && cu.cell && d.westEdge.indexOf(cu.cell) >= 0 && !cu.disorder && cu.mpLeft >= 1) {
        if (!cwZoc) cwZoc = E.computeZOC(st, 'cw');
        if (!cwZoc[cu.cell]) breakable++;
      }
    }
    var pct = Math.min(100, count / d.goals.length * 100);
    var html = '<div class="card">' +
      '<div class="card-h"><h3>胜负天秤</h3><span class="ch-note">目标格 ' + d.goals.length + ' 处</span></div>' +
      '<div class="score-main"><div class="score-big">' + count + '<small>/ ' + d.goals.length + ' 目标格被轴心军占领</small></div>' +
      '<div class="score-side">第 ' + st.turn + ' / ' + d.turns + ' 回合</div></div>' +
      '<div class="score-bar"><div class="bar-fill ' + (count > 0 ? 'win' : '') + '" style="width:' + pct.toFixed(1) + '%"></div></div>' +
      '<div class="goal-strip">' +
      '<span class="goal-chip ' + (occ['1109'] ? 'danger' : '') + '">1109 岭阵地' + (occ['1109'] ? ' · 已占' : '') + '</span>' +
      '<span class="goal-chip ' + (occ['1110'] ? 'danger' : '') + '">1110 岭阵地' + (occ['1110'] ? ' · 已占' : '') + '</span>' +
      '<span class="goal-chip ' + (occ['0415'] ? 'danger' : '') + '">0415 阿拉曼' + (occ['0415'] ? ' · 已占' : '') + '</span>' +
      '<span class="goal-chip ' + (roadOcc > 0 ? 'danger' : '') + '">第04列沿海道路 ' + roadOcc + '/15</span>' +
      (breakable > 0 ? '<span class="goal-chip danger">英联邦可自西端突破！</span>' : '<span class="goal-chip">西端突破线</span>') +
      '</div>' +
      '<div class="score-note">轴心军任占一个目标格并在英联邦军攻击阶段结束时保持 → 轴心胜。英联邦军守至第4回合结束，或移动阶段在西端边缘（非EZOC、余≥1MP）消耗1MP突破 → 英联邦胜。</div>' +
      '</div>';
    return html;
  }

  function renderScoreDunkirk() {
    var st = App.st;
    var sp = E.dunkirkSupply(st);
    var score = sp.score;
    var pct = Math.max(0, Math.min(100, score / 35 * 100));
    var win = score >= 35;
    return '<div class="card">' +
      '<div class="card-h"><h3>胜负天秤</h3><span class="ch-note">德军胜利线 35 分</span></div>' +
      '<div class="score-main"><div class="score-big">' + score + '<small>/ 35 · 德军得分</small></div>' +
      '<div class="score-side">' + (win ? '已达胜利线' : '距胜利线 ' + Math.max(0, 35 - score) + ' 分') + '</div></div>' +
      '<div class="score-bar"><div class="bar-fill ' + (win ? 'win' : '') + '" style="width:' + pct.toFixed(1) + '%"></div></div>' +
      '<div class="score-break">歼灭盟军战力 <b>' + sp.deadAl + '</b> + 断补给 <b>' + sp.cut + '</b> − 2×德军损失 <b>' + sp.deadDe + '</b> = <b>' + sp.score + '</b></div>' +
      '<div class="kv-grid">' +
      '<div class="kv"><div class="k">盟军总战力</div><div class="v">' + sp.totalStrength + ' <small>有补给 ' + sp.supplied + '</small></div></div>' +
      '<div class="kv"><div class="k">断补给战力</div><div class="v" style="color:' + (sp.cut > 0 ? '#ffb1a4' : '#9ce6c3') + '">' + sp.cut + ' <small>边缘 ' + sp.edgeSupplied + ' / 港口 ' + sp.portSupplied + '</small></div></div>' +
      '<div class="kv"><div class="k">被歼盟军</div><div class="v">' + sp.deadAl + ' <small>战力</small></div></div>' +
      '<div class="kv"><div class="k">德军损失</div><div class="v">' + sp.deadDe + ' <small>战力 −' + (2 * sp.deadDe) + '分</small></div></div>' +
      '</div>' +
      '<div class="score-note">终局得分 ≥35 德军胜，否则盟军胜。盟军单位须经四邻连通南端/西端边缘（端点不在德军ZOC）或5个港口（每港容量5战力）才保有补给；无联络线战力计入德军得分。</div>' +
      '</div>';
  }

  function renderScoreKharkov() {
    var st = App.st, d = App.data;
    var suCities = [], deCities = [];
    for (var cid in d.cities) {
      if (st.owner[cid] === 'su') suCities.push(cid);
      else if (st.owner[cid] === 'de') deCities.push(cid);
    }
    var suTotal = st.vp.su + 2 * suCities.length;
    var deTotal = st.vp.de + 2 * deCities.length;
    function ownerBadge(owner) {
      if (owner === 'su') return '<span class="sv bad">苏军控制</span>';
      if (owner === 'de') return '<span class="sv mid">德军控制</span>';
      return '<span class="sv dim">未定</span>';
    }
    var hkSu = ['0624', '0625', '0724', '0725'].filter(function (id) { return st.owner[id] === 'su'; }).length;
    var entered = Object.keys(st.cityEnteredSu || {}).length;
    return '<div class="card">' +
      '<div class="card-h"><h3>胜负天秤</h3><span class="ch-note">第 ' + st.turn + ' / ' + d.turns + ' 回合</span></div>' +
      '<div class="duel">' +
      '<div class="duel-side" style="--sc:' + sideColor('su') + '"><div class="dn"><span class="side-dot" style="background:' + sideColor('su') + '"></span>苏军</div><div class="dv">' + suTotal + '<span style="font-size:12px;color:#9a9f8f;font-weight:400"> VP</span></div><div class="ds">事件 ' + st.vp.su + ' + 都市 ' + suCities.length + '×2</div></div>' +
      '<div class="duel-vs">VS</div>' +
      '<div class="duel-side" style="--sc:' + sideColor('de') + '"><div class="dn"><span class="side-dot" style="background:' + sideColor('de') + '"></span>德军</div><div class="dv">' + deTotal + '<span style="font-size:12px;color:#9a9f8f;font-weight:400"> VP</span></div><div class="ds">事件 ' + st.vp.de + ' + 都市 ' + deCities.length + '×2</div></div>' +
      '</div>' +
      '<div class="site-list">' +
      '<div class="site-row"><span class="sn">★ 0734 波尔塔瓦 <small style="color:#8e9585">骤死点</small></span>' + ownerBadge(st.owner['0734']) + '</div>' +
      '<div class="site-row"><span class="sn">★ 1833 第聂伯罗 <small style="color:#8e9585">骤死点</small></span>' + ownerBadge(st.owner['1833']) + '</div>' +
      '<div class="site-row"><span class="sn">哈尔科夫四格</span><span class="sv ' + (hkSu === 4 ? 'bad' : hkSu > 0 ? 'mid' : 'dim') + '">苏军 ' + hkSu + ' / 4</span></div>' +
      '<div class="site-row"><span class="sn">苏军突入都市</span><span class="sv mid">' + entered + ' 处 · 已计入事件VP</span></div>' +
      '<div class="site-row"><span class="sn">本回合铁道切断</span><span class="sv ' + ((st.railAward || 0) >= 2 ? 'ok' : 'dim') + '">' + (st.railAward || 0) + ' / 2 VP</span></div>' +
      '</div>' +
      '<div class="score-note">终局比较总VP（事件分 + 己方控制都市每格×2）；苏军占领波尔塔瓦或第聂伯罗彼得罗夫斯克立即获胜。歼灭敌单位 +1VP（苏军歼德军战车/机械化 +2VP）。</div>' +
      '</div>';
  }

  function renderScoreCompass() {
    var st = App.st, d = App.data;
    var brTotal = 0;
    var rows = '';
    for (var cid in d.vp) {
      var owner = st.vpOwner ? st.vpOwner[cid] : null;
      var val = d.vp[cid];
      var supplied = owner === 'br' ? E.compassSiteSupplied(st, cid) : false;
      if (owner === 'br' && supplied) brTotal += val;
      var badge;
      if (owner === 'br' && supplied) badge = '<span class="sv ok">英军 +' + val + '分</span>';
      else if (owner === 'br') badge = '<span class="sv bad">英军 · 无联络线</span>';
      else if (owner === 'it') badge = '<span class="sv mid">意军控制</span>';
      else badge = '<span class="sv dim">未占领</span>';
      rows += '<div class="site-row"><span class="sn">★ 据点 ' + cid + ' <small style="color:#8e9585">' + val + '分</small></span>' + badge + '</div>';
    }
    var deadBr = 0;
    for (var i = 0; i < st.eliminated.length; i++) if (st.eliminated[i].side === 'br') deadBr++;
    var itTotal = Math.floor(deadBr / 2);
    var appLeft = 0;
    if (st.turn === 1) {
      for (var uid in st.units) {
        var u = st.units[uid];
        if (u.alive && u.side === 'br' && u.cell && d.appearance.indexOf(u.cell) >= 0) appLeft++;
      }
    }
    return '<div class="card">' +
      '<div class="card-h"><h3>胜负天秤</h3><span class="ch-note">第 ' + st.turn + ' / ' + d.turns + ' 回合</span></div>' +
      '<div class="duel">' +
      '<div class="duel-side" style="--sc:' + sideColor('br') + '"><div class="dn"><span class="side-dot" style="background:' + sideColor('br') + '"></span>英军</div><div class="dv">' + brTotal + '<span style="font-size:12px;color:#9a9f8f;font-weight:400"> 分</span></div><div class="ds">占有据点且保有联络线</div></div>' +
      '<div class="duel-vs">VS</div>' +
      '<div class="duel-side" style="--sc:' + sideColor('it') + '"><div class="dn"><span class="side-dot" style="background:' + sideColor('it') + '"></span>意军</div><div class="dv">' + itTotal + '<span style="font-size:12px;color:#9a9f8f;font-weight:400"> 分</span></div><div class="ds">每歼 2 个英军单位 +1分</div></div>' +
      '</div>' +
      '<div class="site-list">' + rows +
      '<div class="site-row"><span class="sn">被歼英军单位</span><span class="sv dim">' + deadBr + ' 个 → 意军 ' + itTotal + ' 分</span></div>' +
      (appLeft > 0 ? '<div class="site-row"><span class="sn">出现区剩余英军</span><span class="sv bad">' + appLeft + ' 个 · 必须离开</span></div>' : '') +
      '</div>' +
      '<div class="score-note">共5回合，按得分高低判定，同分平手。英军仅对“最后进入且能经陆地非悬崖连通右侧补给线（2905–2917）”的据点计分；联络线不可穿过意军单位/意军ZOC（有英军单位格除外）。</div>' +
      '</div>';
  }

  function renderReinfCard() {
    var st = App.st;
    if (!st || st.result) return '';
    var human = isHumanTurn();
    var avail = human ? E.availableReinforcements(st) : [];
    var isReinfPhase = st.phaseType === 'reinf';
    if (!avail.length && !(isReinfPhase && human)) return '';
    var html = '<div class="card" style="border-color:rgba(230,190,100,.42)">' +
      '<div class="card-h"><h3>援军待命</h3><span class="ch-note">' + (avail.length ? avail.length + ' 个单位待部署' : '本回合无援军') + '</span></div>';
    if (!avail.length) {
      html += '<div class="hint-text">本回合没有需要部署的援军，可直接点击顶部“结束阶段 ▸”。</div></div>';
      return html;
    }
    var hint = App.gid === 'dunkirk' ?
      '点击援军卡，再点击地图<span class="hl">南端边缘金色高亮格</span>放置。援军移动力−1；若落点在德军ZOC则本回合不能移动；可延迟部署。' :
      '点击援军卡，再点击地图<span class="hl">入场区金色高亮格</span>放置。受堆叠上限与“不可被两敌夹住”限制；可延迟部署。';
    html += '<div class="reinf-hint">' + hint + '</div><div class="reinf-list">';
    for (var i = 0; i < avail.length; i++) {
      var uid = avail[i];
      var ud = App.data.units[uid];
      var u = st.units[uid];
      var valid = E.validReinfCells(st, uid);
      var col = sideColor(u.side);
      var zone = ud.rz ? (' · ' + zoneText(ud.rz)) : '';
      var disabled = valid.length === 0;
      html += '<div class="reinf-item ' + (App.selectedReinf === uid ? 'selected ' : '') + (disabled ? 'disabled' : '') + '" data-action="select-reinf" data-uid="' + esc(uid) + '">' +
        '<img class="ri-img" style="--sc:' + col + '" src="' + esc(ud.img) + '" alt="" draggable="false">' +
        '<div class="ri-info"><div class="ri-name">' + esc(ud.n) + '</div>' +
        '<div class="ri-meta">' + esc(sideShort(u.side)) + ' · 战力 ' + ud.s + ' · 移动 ' + ud.m + esc(zone) + (disabled ? ' · 暂无可放格' : ' · 可放 ' + valid.length + ' 格') + '</div></div>' +
        '</div>';
    }
    html += '</div><div class="reinf-actions"><button class="btn btn-sm btn-ghost" data-action="auto-reinf">自动部署剩余援军</button>' +
      '<span style="font-size:10px;color:#818879">也可直接结束阶段以延迟</span></div></div>';
    return html;
  }

  function renderUnitCard(uid) {
    var st = App.st, d = App.data;
    var ud = d.units[uid], u = st.units[uid];
    var col = sideColor(u.side);
    var c = d.cells[u.cell];
    var cname = cellCityName(u.cell);
    var chips = '';
    if (u.disorder) chips += '<span class="chip disorder">混乱</span>';
    else chips += '<span class="chip ok">秩序</span>';
    if (ud.tank) chips += '<span class="chip">' + esc(unitKindLabel(ud)) + '</span>';
    else chips += '<span class="chip">' + esc(unitKindLabel(ud)) + '</span>';
    if (!st.result) {
      if (u.side !== st.activeSide) {
        chips += '<span class="chip">待命</span>';
      } else if (st.phaseType === 'move') {
        if (u.moved) chips += '<span class="chip">已移动</span>';
        else if (u.disorder) chips += '<span class="chip warn">混乱 · 不可移动</span>';
        else if (u.noMoveTurn === st.turn) chips += '<span class="chip warn">本回合不可移动</span>';
        else if (u.mpLeft <= 0) chips += '<span class="chip warn">无剩余MP</span>';
        else chips += '<span class="chip blue">可移动 · 余 ' + u.mpLeft + ' MP</span>';
      } else if (st.phaseType === 'combat') {
        if (u.attacked) chips += '<span class="chip">已攻击</span>';
        else if (u.disorder) chips += '<span class="chip warn">混乱 · 不可攻击</span>';
        else chips += '<span class="chip blue">可攻击</span>';
      } else if (st.phaseType === 'reinf') {
        chips += '<span class="chip blue">援军阶段</span>';
      }
    }
    var stackN = E.aliveAt(st, u.cell).length;
    if (stackN > 1) chips += '<span class="chip">同格 ' + stackN + ' 单位</span>';
    var hint = '';
    if (st.result) {
      hint = '对局已结束。';
    } else if (!isHumanTurn()) {
      hint = '等待 ' + esc(sideShort(st.activeSide)) + ' 行动。';
    } else if (st.phaseType === 'move' && u.side === st.activeSide) {
      if (u.disorder) hint = '该单位处于<span class="chip disorder" style="margin:0 2px">混乱</span>，本阶段不能移动或攻击，并在他方攻击阶段结束时恢复秩序。';
      else if (u.moved) hint = '该单位本阶段已完成移动（每单位每阶段限移动一次）。';
      else if (u.noMoveTurn === st.turn) hint = '该单位本回合因位于敌ZOC等原因不能移动。';
      else if (u.mpLeft <= 0) hint = '没有剩余移动力。';
      else {
        hint = '地图上<span class="hl">青色高亮</span>为该单位可到达格，点击目标格移动；进入敌ZOC会强制停下。';
        if (App.gid === 'alamein' && u.side === 'cw' && st.turn === 1) hint += ' 第1回合英联邦单位移动力减半。';
        if (App.gid === 'alamein' && u.side === 'cw' && E.canBreakthrough(st, uid)) {
          hint += ' <b>可从西端边缘突破出界立即获胜！</b>';
        }
      }
    } else if (st.phaseType === 'combat' && u.side === st.activeSide) {
      if (u.disorder) hint = '混乱单位不能攻击（但仍可被攻击）。';
      else if (u.attacked) hint = '该单位本阶段已宣言攻击。';
      else hint = '攻击阶段：点击与己方单位相邻的敌军所在格（或敌军算子）打开战斗预演并宣言攻击。';
    } else if (u.side !== st.activeSide) {
      hint = '这是敌方单位；当前为 <b>' + esc(sideShort(st.activeSide)) + ' · ' + esc(phaseName(st.phaseType)) + '</b>。';
    }
    var actions = '';
    if (!st.result && isHumanTurn() && App.gid === 'alamein' && st.phaseType === 'move' && u.side === 'cw' && E.canBreakthrough(st, uid)) {
      actions += '<button class="btn btn-gold btn-sm" data-action="breakthrough" data-uid="' + esc(uid) + '">从西端突破出界</button>';
    }
    actions += '<button class="btn btn-ghost btn-sm" data-action="deselect">取消选择</button>';
    return '<div class="card">' +
      '<div class="card-h"><h3>选中单位</h3><span class="ch-note">坐标 ' + esc(u.cell) + '</span></div>' +
      '<div class="unit-hero">' +
      '<img class="unit-pic" style="--sc:' + col + '" src="' + esc(ud.img) + '" alt="" draggable="false">' +
      '<div class="unit-info"><div class="unit-name">' + esc(ud.n) + '</div>' +
      '<div class="unit-sub"><span class="side-badge" style="border-color:' + col + '55"><span class="side-dot" style="background:' + col + '"></span>' + esc(sideFull(u.side)) + '</span></div>' +
      '<div class="unit-sub">' + esc(u.cell) + (cname ? ' · ' + esc(cname) : '') + ' · ' + esc(TERR_NAMES[c && c.t] || (c && c.t) || '') + '</div>' +
      '</div></div>' +
      '<div class="unit-stats">' +
      '<div class="stat"><div class="stat-k">战力</div><div class="stat-v">' + ud.s + '</div></div>' +
      '<div class="stat"><div class="stat-k">移动力</div><div class="stat-v">' + ud.m + '</div></div>' +
      '<div class="stat"><div class="stat-k">剩余MP</div><div class="stat-v">' + (u.side === st.activeSide && st.phaseType === 'move' && !st.result ? u.mpLeft : '—') + '</div></div>' +
      '</div>' +
      '<div class="chips">' + chips + '</div>' +
      '<div class="hint-text" style="margin-top:8px">' + hint + '</div>' +
      '<div class="action-row">' + actions + '</div>' +
      '</div>';
  }

  function renderCellCard(cid) {
    var st = App.st, d = App.data;
    var c = d.cells[cid];
    if (!c) return '';
    var cname = cellCityName(cid);
    var tags = [];
    if (cname) tags.push('<span class="chip warn">' + esc(cname) + '</span>');
    tags.push('<span class="chip">' + esc(TERR_NAMES[c.t] || c.t) + '</span>');
    if (App.gid === 'alamein') {
      if (d.goals.indexOf(cid) >= 0) tags.push('<span class="chip warn">轴心目标格</span>');
      if (cid === '1109' || cid === '1110') tags.push('<span class="chip warn">英军岭阵地</span>');
      if (d.forts.indexOf(cid) >= 0) tags.push('<span class="chip">阵地</span>');
      if (d.westEdge.indexOf(cid) >= 0) tags.push('<span class="chip blue">西端突破线</span>');
    } else if (App.gid === 'dunkirk') {
      if (d.ports.indexOf(cid) >= 0) tags.push('<span class="chip blue">港口</span>');
      if (d.southEdge.indexOf(cid) >= 0) tags.push('<span class="chip blue">南端边缘</span>');
      if (d.westEdge.indexOf(cid) >= 0) tags.push('<span class="chip blue">西端边缘</span>');
    } else if (App.gid === 'kharkov') {
      if (cname) tags.push('<span class="chip" style="color:' + (st.owner[cid] === 'su' ? '#ffb3a8' : '#dbe2e8') + '">' + (st.owner[cid] === 'su' ? '苏军控制' : '德军控制') + '</span>');
      if (d.targets.orange.indexOf(cid) >= 0) tags.push('<span class="chip warn">橙色铁道 +2VP</span>');
      if (d.targets.yellow.indexOf(cid) >= 0) tags.push('<span class="chip warn">黄色支线 +1VP</span>');
      if (cid === '0734' || cid === '1833') tags.push('<span class="chip disorder">苏军骤死点</span>');
    } else if (App.gid === 'compass') {
      if (d.vp[cid]) tags.push('<span class="chip warn">VP 据点 ' + d.vp[cid] + '分</span>');
      if (d.forts.indexOf(cid) >= 0) tags.push('<span class="chip">阵地</span>');
      if (d.appearance.indexOf(cid) >= 0) tags.push('<span class="chip disorder">英军出现区</span>');
      if (d.brSupply.indexOf(cid) >= 0) tags.push('<span class="chip ok">补给出口</span>');
      if (d.vpOwner && d.vpOwner[cid]) tags.push('<span class="chip">最后进入：' + esc(sideShort(d.vpOwner[cid])) + '</span>');
    }
    var us = E.aliveAt(st, cid);
    var unitsHtml = '';
    if (us.length) {
      for (var i = 0; i < us.length; i++) {
        var u = us[i], ud = d.units[u.uid];
        unitsHtml += '<div class="cell-unit" data-action="select-unit" data-uid="' + esc(u.uid) + '">' +
          '<img style="--sc:' + sideColor(u.side) + '" src="' + esc(ud.img) + '" alt="" draggable="false">' +
          '<span>' + esc(ud.n) + ' · ' + esc(sideShort(u.side)) + ' ' + ud.s + '-' + ud.m + (u.disorder ? ' · 混乱' : '') + '</span></div>';
      }
    } else {
      unitsHtml = '<div class="hint-text" style="margin-top:8px">该格没有单位。</div>';
    }
    return '<div class="card">' +
      '<div class="card-h"><h3>格位信息</h3><span class="ch-note">坐标 ' + esc(cid) + '</span></div>' +
      '<div class="chips">' + tags.join('') + '</div>' +
      '<div class="cell-units">' + unitsHtml + '</div>' +
      '<div class="action-row"><button class="btn btn-ghost btn-sm" data-action="deselect">取消选择</button></div>' +
      '</div>';
  }

  function renderGuideCard() {
    var st = App.st;
    var title = '操作指南';
    var body = '';
    if (st.result) {
      body = '对局已结束。可点击地图查看单位与格位信息，或点击顶部“重开本局”再战。';
    } else if (!isHumanTurn()) {
      if (App.mode === 'watch') {
        body = App.paused ? '观战已暂停。点击顶部“单步推进”执行一个 AI 阶段，或点击“继续推演”。' :
          'AI 正在自动推演双方行动。可调整推演速度，或点击顶部“暂停推演”。';
      } else {
        body = '当前由 AI 对手推演 <b>' + esc(sideShort(st.activeSide)) + ' · ' + esc(phaseName(st.phaseType)) + '</b>，请稍候…';
      }
    } else if (st.phaseType === 'reinf') {
      body = '援军阶段：在左侧“援军待命”选择单位，点击地图<span class="hl">金色高亮格</span>放置；或点击“自动部署剩余援军”。部署完毕点击顶部“结束阶段 ▸”。';
    } else if (st.phaseType === 'move') {
      body = '点击己方单位，地图以<span class="hl">青色高亮</span>显示可到达格，再点击目标格完成移动。每单位每阶段限移动一次；结束后点击“结束阶段 ▸”。';
      if (App.gid === 'alamein' && st.activeSide === 'cw' && st.turn === 1) body += ' <b>本回合英联邦单位移动力减半。</b>';
      if (App.gid === 'alamein' && st.activeSide === 'cw') body += ' 西端边缘且不在敌ZOC、余≥1MP的单位可在选中后点击“从西端突破出界”。';
      if (App.gid === 'compass' && st.turn === 1 && st.activeSide === 'br') body += ' <b>第1回合必须将所有英军单位移出右下角出现区。</b>';
      if (App.gid === 'kharkov' && st.activeSide === 'su') body += ' 进入橙色/黄色铁道格可获VP；占领波尔塔瓦或第聂伯罗立即获胜。';
      if (App.gid === 'dunkirk' && st.activeSide === 'al') body += ' 请留意部队与南端/西端边缘或港口的联络线。';
    } else if (st.phaseType === 'combat') {
      body = '点击相邻敌军所在格（或直接点击敌军算子）打开战斗预演；在弹窗中勾选参战单位并“宣言攻击”。可同时宣言多场战斗，最后点击左侧“结算全部战斗”。';
    }
    return '<div class="card">' +
      '<div class="card-h"><h3>' + title + '</h3><span class="ch-note">' + (isHumanTurn() ? '你的回合' : '自动推演') + '</span></div>' +
      '<div class="hint-text">' + body + '</div>' +
      '<div class="kbd-row" style="margin-top:8px"><span><span class="kbd">滚轮</span> 缩放</span><span><span class="kbd">拖动</span> 平移</span><span><span class="kbd">点击</span> 选择/移动</span><span><span class="kbd">Esc</span> 关闭弹窗</span></div>' +
      '</div>';
  }

  function renderCombatCard() {
    var st = App.st;
    if (!st || st.phaseType !== 'combat' || !isHumanTurn() || st.result) return '';
    var html = '<div class="card" style="border-color:rgba(220,110,90,.35)">' +
      '<div class="card-h"><h3>战斗宣言</h3><span class="ch-note">' + (st.locked ? '已结算' : (st.attacks.length ? st.attacks.length + ' 场待结算' : '尚未宣言')) + '</span></div>';
    if (st.locked) {
      html += '<div class="hint-text">本阶段攻击已结算并锁定，不能再追加宣言。点击顶部“结束阶段 ▸”继续；或“撤销本阶段”重新部署。</div></div>';
      return html;
    }
    if (!st.attacks.length) {
      html += '<div class="hint-text">尚未宣言攻击。点击相邻敌军所在格打开战斗预演；也可不进攻直接结束阶段。</div></div>';
      return html;
    }
    html += '<div class="atk-list">';
    for (var i = 0; i < st.attacks.length; i++) {
      var atk = st.attacks[i];
      var names = [];
      for (var j = 0; j < atk.attackers.length; j++) names.push(unitName(atk.attackers[j]));
      html += '<div class="atk-item"><div class="atk-head"><span class="atk-target">目标格 ' + esc(atk.defCell) + '</span>' +
        '<span class="atk-ratio">' + esc(atk.ratio) + (atk.mult > 1 ? ' · 守×2' : '') + '</span></div>' +
        '<div class="atk-units">' + esc(names.join(' + ')) + ' · 攻' + atk.A + ' / 守' + atk.D + '</div></div>';
    }
    html += '</div><div class="btn-row">' +
      '<button class="btn btn-danger btn-sm" data-action="resolve-attacks">结算全部战斗</button>' +
      '<button class="btn btn-ghost btn-sm" data-action="clear-attacks">清除宣言</button>' +
      '</div><div class="hint-text" style="margin-top:6px">结算前仍可对其它目标格宣言攻击；结算时自动掷骰并应用 CRT、退却与追击。</div></div>';
    return html;
  }

  function renderTokens() {
    var st = App.st, d = App.data;
    var layer = $('tokenLayer');
    if (!st) { layer.innerHTML = ''; return; }
    var groups = {};
    for (var uid in st.units) {
      var u = st.units[uid];
      if (!u.alive || !u.cell || !d.cells[u.cell]) continue;
      if (!groups[u.cell]) groups[u.cell] = [];
      groups[u.cell].push(uid);
    }
    var html = '';
    for (var cid in groups) {
      var c = d.cells[cid];
      var list = groups[cid];
      var n = list.length;
      list.sort(function (a, b) {
        var as = a === App.selectedUid ? 1 : 0;
        var bs = b === App.selectedUid ? 1 : 0;
        if (as !== bs) return as - bs;
        return a < b ? -1 : 1;
      });
      var offsets = [];
      if (n === 1) offsets = [[0, 0]];
      else if (n === 2) offsets = [[-14, -8], [14, 8]];
      else if (n === 3) offsets = [[-16, -9], [0, 0], [16, 9]];
      else {
        for (var oi = 0; oi < n; oi++) {
          var ang = (oi / n) * Math.PI * 2;
          offsets.push([Math.round(Math.cos(ang) * 17), Math.round(Math.sin(ang) * 17)]);
        }
      }
      for (var i = 0; i < n; i++) {
        var id = list[i];
        var un = st.units[id];
        var ud = d.units[id];
        var col = sideColor(un.side);
        var cls = 'token';
        if (id === App.selectedUid) cls += ' selected';
        if (un.disorder) cls += ' disorder';
        var spent = false;
        if (st.phaseType === 'move' && un.side === st.activeSide) {
          if (un.moved || un.disorder || un.noMoveTurn === st.turn || un.mpLeft <= 0) spent = true;
        }
        if (st.phaseType === 'combat' && un.side === st.activeSide && (un.attacked || un.disorder)) spent = true;
        if (spent && id !== App.selectedUid) cls += ' spent';
        var x = c.x + offsets[i][0];
        var y = c.y + offsets[i][1];
        var top = i === n - 1;
        html += '<div class="' + cls + '" data-uid="' + esc(id) + '" data-side="' + un.side + '" style="left:' + x.toFixed(1) + 'px;top:' + y.toFixed(1) + 'px;--sc:' + col + ';z-index:' + (12 + i) + '">' +
          '<img src="' + esc(ud.img) + '" alt="" draggable="false">' +
          (un.disorder ? '<span class="tok-stamp">乱</span>' : '') +
          (top && n > 1 ? '<span class="tok-count">×' + n + '</span>' : '') +
          '</div>';
      }
    }
    layer.innerHTML = html;
  }

  function renderDynamicOverlays() {
    var st = App.st, d = App.data;
    var g = document.getElementById('dynOverlay');
    if (!g || !st) return;
    var html = '';
    App.reachCache = null;
    App.reinfValidCache = null;
    if (App.gid === 'kharkov') {
      for (var cid in d.cities) {
        var owner = st.owner && st.owner[cid];
        if (owner === 'su' || owner === 'de') {
          html += '<polygon class="dyn-cell city-' + owner + '" points="' + points(cid) + '"/>';
        }
      }
    }
    if (App.selectedCell && d.cells[App.selectedCell]) {
      html += '<polygon class="dyn-cell sel-cell" points="' + points(App.selectedCell) + '"/>';
    }
    if (!st.result && isHumanTurn() && st.phaseType === 'move' && App.selectedUid) {
      var u = st.units[App.selectedUid];
      if (u && u.alive && u.side === st.activeSide && !u.disorder && !u.moved && u.mpLeft > 0 && u.noMoveTurn !== st.turn) {
        var r = E.reachable(st, App.selectedUid);
        App.reachCache = r;
        for (var rc in r) {
          if (!d.cells[rc]) continue;
          html += '<polygon class="dyn-cell reach" data-cell="' + rc + '" points="' + points(rc) + '"/>';
        }
      }
    }
    if (!st.result && isHumanTurn() && App.selectedReinf) {
      var avail = E.availableReinforcements(st);
      if (avail.indexOf(App.selectedReinf) >= 0) {
        var valid = E.validReinfCells(st, App.selectedReinf);
        App.reinfValidCache = valid;
        for (var vi = 0; vi < valid.length; vi++) {
          if (!d.cells[valid[vi]]) continue;
          html += '<polygon class="dyn-cell reinf" data-cell="' + valid[vi] + '" points="' + points(valid[vi]) + '"/>';
        }
      }
    }
    if (!st.result && isHumanTurn() && st.phaseType === 'combat' && !st.locked && App.selectedUid) {
      var su = st.units[App.selectedUid];
      if (su && su.alive && su.side === st.activeSide && !su.disorder && !su.attacked && su.cell && d.cells[su.cell]) {
        var cn = d.cells[su.cell].n;
        for (var ni = 0; ni < cn.length; ni++) {
          var ncid = cn[ni];
          if (st.attacks.some(function (a) { return a.defCell === ncid; })) continue;
          if (App.gid === 'compass' && d.cliffs && d.cliffs.indexOf(E.edgeKey(su.cell, ncid)) >= 0) continue;
          var ens2 = E.aliveAt(st, ncid).filter(function (x) { return x.side !== st.activeSide; });
          if (!ens2.length) continue;
          html += '<polygon class="dyn-cell attackable" data-cell="' + ncid + '" points="' + points(ncid) + '"/>';
        }
      }
    }
    if (st.phaseType === 'combat' && st.attacks && st.attacks.length) {
      for (var ai = 0; ai < st.attacks.length; ai++) {
        var atk = st.attacks[ai];
        if (!d.cells[atk.defCell]) continue;
        html += '<polygon class="dyn-cell attack-target" data-cell="' + atk.defCell + '" points="' + points(atk.defCell) + '"/>';
        var dc = d.cells[atk.defCell];
        for (var aj = 0; aj < atk.attackers.length; aj++) {
          var au = st.units[atk.attackers[aj]];
          if (!au || !d.cells[au.cell]) continue;
          var ac = d.cells[au.cell];
          html += '<line class="attack-line" x1="' + ac.x.toFixed(1) + '" y1="' + ac.y.toFixed(1) + '" x2="' + dc.x.toFixed(1) + '" y2="' + dc.y.toFixed(1) + '"/>';
        }
        html += '<circle class="attack-pip" cx="' + (dc.x + 26).toFixed(1) + '" cy="' + (dc.y - 34).toFixed(1) + '" r="9"/>';
      }
    }
    g.innerHTML = html;
  }

  function classifyLog(text) {
    if (/^第\d+回合 · /.test(text)) return 'log-phase';
    if (/^游戏开始/.test(text)) return 'log-start';
    if (/^战斗结算|^宣言攻击/.test(text)) return 'log-battle';
    if (/^歼灭|被清除|被消灭|无法退却|无法退却/.test(text)) return 'log-elim';
    if (/恢复秩序/.test(text)) return 'log-recover';
    if (/移动至|追击前进|退却|突破/.test(text)) return 'log-move';
    if (/【游戏结束】|游戏结束/.test(text)) return 'log-end';
    if (/舰炮轰击|混乱目标/.test(text)) return 'log-start';
    return '';
  }

  function renderLog() {
    var st = App.st;
    if (!st) return;
    if (App.lastLogGid === App.gid && App.lastLogLen === st.log.length) return;
    var list = $('logList');
    var nearBottom = true;
    if (App.lastLogGid === App.gid && App.lastLogLen >= 0) {
      nearBottom = (list.scrollHeight - list.scrollTop - list.clientHeight) < 90;
    }
    var html = '';
    if (!st.log.length) {
      html = '<div class="log-empty">战局尚未开始。<br>行动与战斗结算将记录在此。</div>';
    } else {
      for (var i = 0; i < st.log.length; i++) {
        var txt = st.log[i];
        var cls = classifyLog(txt);
        html += '<div class="log-line ' + cls + '">' + esc(txt) + '</div>';
      }
    }
    list.innerHTML = html;
    $('logCount').textContent = st.log.length + ' 条记录';
    if (nearBottom) list.scrollTop = list.scrollHeight;
    App.lastLogLen = st.log.length;
    App.lastLogGid = App.gid;
  }

  function renderPhaseBanner() {
    var st = App.st, d = App.data;
    var el = $('phaseBanner');
    if (!st || !el) return;
    var txt = '';
    if (st.result) {
      txt = '战局已结束 · 可点击“重开本局”再战，或查看左侧终局战报。';
    } else if (!isHumanTurn()) {
      if (App.mode === 'watch') {
        txt = App.paused ? 'AI 观战已暂停 · 点击顶部“单步推进”执行一个阶段，或“继续推演”。' :
          '<b>AI 自动观战</b> · 可调整速度、暂停推演或单步推进。';
      } else {
        txt = '<b>AI 对手正在推演</b> · ' + esc(sideShort(st.activeSide)) + ' · ' + esc(phaseName(st.phaseType)) + '，请稍候…';
      }
    } else if (st.phaseType === 'reinf') {
      if (App.selectedReinf) {
        var valid = App.reinfValidCache || E.validReinfCells(st, App.selectedReinf);
        txt = '援军部署：已选「<b>' + esc(unitName(App.selectedReinf)) + '</b>」，点击地图<span class="hl">金色高亮格</span>放置（可放 ' + valid.length + ' 格）。';
      } else {
        txt = '援军阶段：请在左侧选择待部署的援军。';
      }
    } else if (st.phaseType === 'move') {
      if (App.selectedUid && App.reachCache) {
        txt = '已选「<b>' + esc(unitName(App.selectedUid)) + '</b>」· 点击地图<span class="hl">青色高亮格</span>移动。';
        if (App.gid === 'alamein' && st.activeSide === 'cw' && E.canBreakthrough(st, App.selectedUid)) {
          txt += ' 该单位可从西端突破出界！';
        }
      } else {
        txt = '移动阶段：点击己方单位查看可到达格，再点击目标格移动。';
        if (App.gid === 'compass' && st.turn === 1 && st.activeSide === 'br') {
          var left = 0;
          for (var uid in st.units) {
            var u = st.units[uid];
            if (u.alive && u.side === 'br' && u.cell && d.appearance.indexOf(u.cell) >= 0) left++;
          }
          if (left > 0) txt = '<b>第1回合英军</b>必须全部离开右下角出现区（剩余 ' + left + ' 个单位）。';
        } else if (App.gid === 'alamein' && st.activeSide === 'cw' && st.turn === 1) {
          txt = '移动阶段：点击己方单位查看可到达格（<b>第1回合英联邦单位移动力减半</b>）。';
        } else if (App.gid === 'dunkirk' && st.activeSide === 'al' && E.availableReinforcements(st).length) {
          txt = '盟军回合：可先在左侧部署援军，再移动单位。';
        }
      }
    } else if (st.phaseType === 'combat') {
      if (st.locked) txt = '本阶段战斗已结算并锁定，点击顶部“结束阶段 ▸”继续。';
      else if (st.attacks.length) txt = '已宣言 <b>' + st.attacks.length + '</b> 场战斗，可在左侧“结算全部战斗”，或继续点击敌军格追加宣言。';
      else txt = '攻击阶段：点击相邻敌军所在格或敌军算子，打开战斗预演并宣言攻击。';
    }
    el.innerHTML = txt;
  }

  function onLeftClick(e) {
    var el = e.target.closest('[data-action]');
    if (!el) return;
    var action = el.getAttribute('data-action');
    if (action === 'deselect') {
      App.selectedUid = null;
      App.selectedCell = null;
      refreshAfterSelection();
      return;
    }
    if (action === 'select-unit') {
      var uid = el.getAttribute('data-uid');
      if (uid && App.st.units[uid] && App.st.units[uid].alive) {
        App.selectedUid = uid;
        App.selectedCell = App.st.units[uid].cell;
        refreshAfterSelection();
      }
      return;
    }
    if (action === 'select-reinf') {
      var ruid = el.getAttribute('data-uid');
      if (!App.st || App.st.result || !isHumanTurn()) return;
      var valid = E.validReinfCells(App.st, ruid);
      App.selectedReinf = ruid;
      if (!valid.length) toast('该援军目前没有合法落点，可延迟部署', true);
      refreshAfterSelection();
      return;
    }
    if (action === 'auto-reinf') {
      if (!App.st || App.st.result || !isHumanTurn()) return;
      var avail = E.availableReinforcements(App.st);
      if (!avail.length) return;
      AI.placeReinforcements(App.st);
      App.selectedReinf = null;
      App.selectedUid = null;
      autoSelectReinfIfNeeded();
      if (App.st.result) {
        finishGame();
        return;
      }
      updateAll();
      toast('已自动部署可用援军');
      return;
    }
    if (action === 'breakthrough') {
      var buid = el.getAttribute('data-uid');
      if (!App.st || App.st.result || !isHumanTurn()) return;
      var br = E.breakthrough(App.st, buid);
      if (!br.ok) {
        toast(br.reason || '无法突破', true);
        return;
      }
      finishGame();
      return;
    }
    if (action === 'resolve-attacks') {
      resolveHumanAttacks();
      return;
    }
    if (action === 'clear-attacks') {
      if (!App.st || App.st.result) return;
      E.clearAttacks(App.st);
      App.selectedUid = null;
      updateAll();
      toast('已清除全部战斗宣言');
      return;
    }
    if (action === 'show-result') {
      showResultModal();
      return;
    }
  }

  function refreshAfterSelection() {
    renderLeft();
    renderTokens();
    renderDynamicOverlays();
    renderPhaseBanner();
  }

  function onHexSvgClick(e) {
    if (App.suppressClick) return;
    var cellEl = e.target.closest('[data-cell]');
    if (!cellEl) return;
    var cid = cellEl.getAttribute('data-cell');
    if (cid) onHexClick(cid);
  }
  function onHexSvgMove(e) {
    if (App.drag && App.drag.moved) { hideTip(); return; }
    var cellEl = e.target.closest('[data-cell]');
    if (!cellEl) { hideTip(); return; }
    var cid = cellEl.getAttribute('data-cell');
    if (!cid) return;
    showCellTip(cid, e);
  }
  function onTokenLayerClick(e) {
    if (App.suppressClick) return;
    var tok = e.target.closest('.token');
    if (!tok) return;
    e.stopPropagation();
    var uid = tok.getAttribute('data-uid');
    if (uid) onTokenClick(uid);
  }
  function onTokenLayerMove(e) {
    if (App.drag && App.drag.moved) { hideTip(); return; }
    var tok = e.target.closest('.token');
    if (!tok) { hideTip(); return; }
    var uid = tok.getAttribute('data-uid');
    if (uid) showUnitTip(uid, e);
  }

  function readyAttackersFor(defCell) {
    var st = App.st, d = App.data, side = st.activeSide;
    var res = [];
    for (var uid in st.units) {
      var u = st.units[uid];
      if (!u.alive || u.side !== side || u.disorder || u.attacked || !u.cell) continue;
      if (st.attacks && st.attacks.some(function (a) { return a.attackers.indexOf(uid) >= 0; })) continue;
      var ca = d.cells[u.cell];
      if (!ca || ca.n.indexOf(defCell) < 0) continue;
      if (App.gid === 'compass' && d.cliffs && d.cliffs.indexOf(E.edgeKey(u.cell, defCell)) >= 0) continue;
      res.push(uid);
    }
    res.sort(function (a, b) {
      var sa = d.units[a].s, sb = d.units[b].s;
      if (sb !== sa) return sb - sa;
      return a < b ? -1 : 1;
    });
    return res;
  }

  function openBattlePreview(defCell, preferred) {
    var st = App.st, d = App.data;
    if (!st || st.result || !isHumanTurn() || st.phaseType !== 'combat' || st.locked) return;
    var defs = E.aliveAt(st, defCell).filter(function (u) { return u.side !== st.activeSide; });
    if (!defs.length) return;
    if (st.attacks.some(function (a) { return a.defCell === defCell; })) {
      toast('该目标格已宣言攻击，请先结算或清除宣言');
      return;
    }
    var adj = readyAttackersFor(defCell);
    if (!adj.length) {
      toast('没有可参战的相邻己方单位（需秩序、未攻击、未被占用）', true);
      return;
    }
    var sel = [];
    if (preferred && preferred.length) {
      for (var i = 0; i < preferred.length; i++) if (adj.indexOf(preferred[i]) >= 0) sel.push(preferred[i]);
    }
    if (!sel.length) sel = adj.slice();
    App.preview = { defCell: defCell, adj: adj, sel: sel };
    renderPreviewModal();
  }

  function openHexPreviewOrSelect(cid) {
    var st = App.st, d = App.data;
    var ens = E.aliveAt(st, cid).filter(function (u) { return u.side !== st.activeSide; });
    if (ens.length && isHumanTurn() && st.phaseType === 'combat' && !st.locked) {
      if (st.attacks.some(function (a) { return a.defCell === cid; })) {
        toast('该目标格已宣言攻击，可在左侧结算或清除宣言');
        return true;
      }
      var pref = (App.selectedUid && readyAttackersFor(cid).indexOf(App.selectedUid) >= 0) ? [App.selectedUid] : null;
      var adj = readyAttackersFor(cid);
      if (!adj.length) {
        toast('目标格周围没有可参战的己方单位', true);
        return true;
      }
      openBattlePreview(cid, pref);
      return true;
    }
    return false;
  }

  function onHexClick(cid) {
    var st = App.st, d = App.data;
    if (!st || !d.cells[cid]) return;
    if (st.result) {
      App.selectedCell = cid;
      var us = E.aliveAt(st, cid);
      App.selectedUid = us.length ? us[0].uid : null;
      refreshAfterSelection();
      return;
    }
    if (isHumanTurn() && App.selectedReinf && (st.phaseType === 'reinf' || (App.gid === 'dunkirk' && st.phaseType === 'move' && st.activeSide === 'al'))) {
      var avail = E.availableReinforcements(st);
      if (avail.indexOf(App.selectedReinf) >= 0) {
        var valid = E.validReinfCells(st, App.selectedReinf);
        if (valid.indexOf(cid) >= 0) {
          doPlaceReinf(App.selectedReinf, cid);
          return;
        }
      }
    }
    if (isHumanTurn() && st.phaseType === 'move' && App.selectedUid) {
      var u = st.units[App.selectedUid];
      if (u && u.alive && u.side === st.activeSide && !u.disorder && !u.moved && u.mpLeft > 0 && u.noMoveTurn !== st.turn) {
        var r = E.reachable(st, App.selectedUid);
        if (r && r[cid]) {
          doMove(App.selectedUid, cid);
          return;
        }
      }
    }
    if (isHumanTurn() && st.phaseType === 'combat' && !st.locked) {
      if (openHexPreviewOrSelect(cid)) return;
    }
    var units = E.aliveAt(st, cid);
    App.selectedCell = cid;
    if (units.length) {
      var sorted = units.slice().sort(function (a, b) {
        var sa = a.side === st.activeSide ? 0 : 1;
        var sb = b.side === st.activeSide ? 0 : 1;
        if (sa !== sb) return sa - sb;
        return a.uid < b.uid ? -1 : 1;
      });
      var cur = App.selectedUid;
      var next = sorted[0];
      if (cur) {
        for (var i = 0; i < sorted.length; i++) {
          if (sorted[i].uid === cur) {
            next = sorted[(i + 1) % sorted.length];
            break;
          }
        }
      }
      App.selectedUid = next.uid;
    } else {
      App.selectedUid = null;
    }
    refreshAfterSelection();
  }

  function onTokenClick(uid) {
    var st = App.st, u = st.units[uid];
    if (!u || !u.alive) return;
    if (st.result) {
      App.selectedUid = uid;
      App.selectedCell = u.cell;
      refreshAfterSelection();
      return;
    }
    if (isHumanTurn() && st.phaseType === 'combat' && !st.locked && u.side !== st.activeSide) {
      if (openHexPreviewOrSelect(u.cell)) return;
    }
    App.selectedCell = u.cell;
    if (!isHumanTurn() && !st.result) {
      App.selectedUid = uid;
      refreshAfterSelection();
      return;
    }
    if (App.selectedUid === uid) {
      App.selectedUid = uid;
    } else {
      App.selectedUid = uid;
    }
    refreshAfterSelection();
  }

  function doMove(uid, dst) {
    var res = E.applyMove(App.st, uid, dst);
    if (!res.ok) {
      toast(res.reason || '无法移动', true);
      return;
    }
    App.selectedUid = null;
    App.selectedCell = dst;
    if (App.st.result) {
      finishGame();
      return;
    }
    updateAll();
  }

  function doPlaceReinf(uid, cid) {
    var res = E.placeReinforcement(App.st, uid, cid);
    if (!res.ok) {
      toast(res.reason || '无法放置援军', true);
      return;
    }
    App.selectedReinf = null;
    App.selectedUid = null;
    App.selectedCell = cid;
    autoSelectReinfIfNeeded();
    if (App.st.result) {
      finishGame();
      return;
    }
    updateAll();
  }

  function onEndPhase() {
    if (!App.st || App.st.result || !isHumanTurn()) return;
    var r = E.endPhase(App.st);
    if (!r.ok) {
      toast(r.reason || '无法结束阶段', true);
      return;
    }
    hideTip();
    if (App.modalType === 'preview' || App.modalType === 'report') closeModal();
    if (App.st.result) {
      finishGame();
      return;
    }
    onPhaseChanged();
  }

  function undoPhase() {
    if (!App.st || !isHumanTurn() || !App.phaseSnap || App.st.result) return;
    try {
      App.st = JSON.parse(App.phaseSnap);
    } catch (err) {
      toast('无法恢复阶段快照', true);
      return;
    }
    App.selectedUid = null;
    App.selectedCell = null;
    App.preview = null;
    closeModal();
    autoSelectReinfIfNeeded();
    updateAll();
    toast('已撤销本阶段内的操作');
  }

  function resolveHumanAttacks() {
    var st = App.st;
    if (!st || st.result) return;
    if (!st.attacks.length) {
      toast('没有已宣言的攻击', true);
      return;
    }
    if (st.locked) {
      toast('本阶段攻击已结算并锁定', true);
      return;
    }
    var res = E.resolveAttacks(st);
    if (!res.ok) {
      toast(res.reason || '结算失败', true);
      return;
    }
    App.selectedUid = null;
    App.selectedCell = null;
    updateAll();
    var reports = res.reports || [];
    if (reports.length) openReportModal(reports);
    if (st.result) {
      if (App.modalType === 'report') {
        App.pendingResultModal = true;
      } else {
        finishGame();
      }
    }
  }

  function crtTableHtml(activeCol) {
    var d = App.data;
    var html = '<table class="crt-table"><thead><tr><th class="die-head">掷骰</th>';
    for (var c = 0; c < d.crtCols.length; c++) {
      html += '<th class="' + (c === activeCol ? 'active-col' : '') + '">' + esc(d.crtCols[c]) + '</th>';
    }
    html += '</tr></thead><tbody>';
    for (var r = 0; r < 6; r++) {
      html += '<tr><td class="die-cell">' + (r + 1) + '</td>';
      for (var c2 = 0; c2 < d.crtCols.length; c2++) {
        var res = d.crt[r][c2];
        html += '<td class="r-' + res + (c2 === activeCol ? ' active-col' : '') + '">' + esc(res) + '</td>';
      }
      html += '</tr>';
    }
    html += '</tbody></table>';
    return html;
  }

  function findUnitForForce(uid) {
    var u = App.st.units[uid];
    var ud = App.data.units[uid];
    var col = sideColor(u.side);
    return { u: u, ud: ud, col: col };
  }

  function renderPreviewModal() {
    var pvState = App.preview;
    if (!pvState) { closeModal(); return; }
    var st = App.st, d = App.data;
    var defCell = pvState.defCell;
    var adj = pvState.adj;
    var sel = pvState.sel.filter(function (id) { return adj.indexOf(id) >= 0; });
    pvState.sel = sel;
    var pv = sel.length ? E.previewBattle(st, sel, defCell) : null;
    var dc = d.cells[defCell];
    var cname = cellCityName(defCell);
    var defs = E.aliveAt(st, defCell).filter(function (u) { return u.side !== st.activeSide; });
    var atkHtml = '';
    var atkSum = 0;
    for (var i = 0; i < adj.length; i++) {
      var uid = adj[i];
      var f = findUnitForForce(uid);
      atkSum += f.ud.s;
      var checked = sel.indexOf(uid) >= 0;
      atkHtml += '<label class="force-unit">' +
        '<input type="checkbox" class="atk-check" data-uid="' + esc(uid) + '"' + (checked ? ' checked' : '') + '>' +
        '<img style="--sc:' + f.col + '" src="' + esc(f.ud.img) + '" alt="" draggable="false">' +
        '<div class="fu-info"><div class="fu-name">' + esc(f.ud.n) + '</div><div class="fu-meta">' + esc(sideShort(f.u.side)) + ' · ' + esc(unitKindLabel(f.ud)) + '</div></div>' +
        '<div class="fu-stats"><b>' + f.ud.s + '</b> 战 · ' + f.ud.m + ' 移</div>' +
        '</label>';
    }
    var defHtml = '';
    var defSum = 0;
    for (var j = 0; j < defs.length; j++) {
      var du = defs[j];
      var df = findUnitForForce(du.uid);
      defSum += df.ud.s;
      defHtml += '<div class="force-unit def-unit">' +
        '<img style="--sc:' + df.col + '" src="' + esc(df.ud.img) + '" alt="" draggable="false">' +
        '<div class="fu-info"><div class="fu-name">' + esc(df.ud.n) + '</div><div class="fu-meta">' + esc(sideShort(du.side)) + ' · ' + esc(unitKindLabel(df.ud)) + (du.disorder ? ' · 混乱' : '') + '</div></div>' +
        '<div class="fu-stats"><b>' + df.ud.s + '</b> 战 · ' + df.ud.m + ' 移</div>' +
        '</div>';
    }
    var ratioStr = '—';
    var ratioIllegal = false;
    var ratioSub = '';
    var multTag = '';
    var A = 0, D = 0, mult = 1;
    var selected = sel.length > 0;
    if (selected) {
      if (pv && pv.ok) {
        A = pv.A; D = pv.D; mult = pv.mult;
        ratioStr = pv.ratio;
        ratioSub = '攻 ' + A + ' : 守 ' + D;
        if (mult > 1) multTag = '<span class="mult-tag">防御 ×' + mult + '</span>';
      } else if (pv) {
        A = pv.A || 0; D = pv.D || 0; mult = pv.mult || 1;
        ratioStr = pv.ratio || '—';
        ratioIllegal = true;
        ratioSub = '攻 ' + A + ' : 守 ' + D;
        if (mult > 1) multTag = '<span class="mult-tag">防御 ×' + mult + '</span>';
      }
    } else {
      ratioStr = '—';
      ratioSub = '请选择攻方单位';
    }
    var warn = '';
    if (!selected) warn = '<div class="warn-box">请至少勾选一个相邻的己方单位作为攻方。</div>';
    else if (pv && !pv.ok) warn = '<div class="warn-box">无法宣言攻击：' + esc(pv.reason || '战力比不足') + '。' + (App.gid === 'dunkirk' ? '（敦刻尔克：战力比低于 1:3 才不可攻击）' : '（战力比低于 1:2 不可攻击）') + '</div>';
    else if (pv && pv.ok && mult > 1) {
      var why = '';
      if (App.gid === 'alamein') why = (dc.t === 'hill' || dc.t === 'urban') ? '守方位于' + (TERR_NAMES[dc.t]) + '，防御×2' : '守方位于英军阵地，防御×2';
      else if (App.gid === 'dunkirk') why = (d.cities.indexOf(defCell) >= 0 || d.ports.indexOf(defCell) >= 0) ? '守方位于都市/港口，防御×2' : '攻方全部跨河攻击，防御×2';
      else if (App.gid === 'kharkov') why = (dc.t === 'forest' || dc.t === 'urban') ? '守方位于森林/都市，防御×2' : '攻方全部跨越大河攻击，防御×2';
      else if (App.gid === 'compass') why = dc.t === 'hill' ? '守方位于山地，防御×2' : '守方位于阵地，防御×2';
      warn = '<div class="info-box">地形/态势修正：' + esc(why) + '（不叠加，仅×2一次）。</div>';
    }
    var crtHtml = '';
    var oddsHtml = '';
    if (pv && pv.ok) {
      crtHtml = crtTableHtml(pv.col);
      var counts = {};
      for (var rr = 0; rr < 6; rr++) {
        var res = d.crt[rr][pv.col];
        counts[res] = (counts[res] || 0) + 1;
      }
      var parts = [];
      for (var key in counts) {
        parts.push('<span><span class="res-badge r-' + key + '">' + key + '</span> ×' + counts[key] + '</span>');
      }
      oddsHtml = '<div class="odds-line"><b>结果分布（6 面骰）：</b>' + parts.join('') + '<span style="color:#8d9484">' +
        RES_DESC.AE + '；' + RES_DESC.DE + '；' + RES_DESC.EX + '</span></div>';
    } else {
      crtHtml = crtTableHtml(-1);
    }
    var titleExtra = TERR_NAMES[dc.t] || dc.t;
    if (cname) titleExtra = cname + ' · ' + titleExtra;
    var modalHtml = '<div class="modal-backdrop">' +
      '<div class="modal wide" role="dialog">' +
      '<div class="modal-head"><div>' +
      '<span class="eyebrow">战斗预演 · BATTLE PREVIEW</span>' +
      '<h2>目标格 ' + esc(defCell) + ' <span style="font-size:14px;color:#b6aa8d;font-family:inherit;font-weight:400">' + esc(titleExtra) + '</span></h2>' +
      '<p class="sub">' + esc(sideShort(st.activeSide)) + ' 进攻 · 可勾选多个相邻己方单位联合作战，宣布后不可修改（结算前可清除全部宣言）。</p>' +
      '</div><button class="modal-close" data-close>✕</button></div>' +
      '<div class="preview-grid">' +
      '<div class="force-panel atk"><div class="force-title">攻方 · ' + esc(sideShort(st.activeSide)) + '<small>勾选参战单位</small></div>' +
      '<div class="force-list">' + atkHtml + '</div>' +
      '<div class="force-total"><span>已选 ' + sel.length + ' / ' + adj.length + ' 个单位' + (sel.length < adj.length && selected ? '（未选合计战力 ' + (atkSum - A) + '）' : '') + '</span><span>攻方战力 <b>' + (selected ? A : 0) + '</b></span></div></div>' +
      '<div class="vs-center"><div class="ratio-big' + (ratioIllegal ? ' illegal' : '') + '">' + esc(ratioStr) + '</div>' +
      '<div class="ratio-sub">' + esc(ratioSub) + '</div>' + multTag + '</div>' +
      '<div class="force-panel def"><div class="force-title">守方 · ' + esc(sideShort(defs[0] ? defs[0].side : '')) + '<small>整堆防御</small></div>' +
      '<div class="force-list">' + defHtml + '</div>' +
      '<div class="force-total"><span>守方基础战力</span><span>合计 <b>' + defSum + '</b>' + (mult > 1 ? ' × ' + mult + ' = ' + D : '') + '</span></div></div>' +
      '</div>' + warn +
      '<div class="crt-wrap">' + crtHtml + '</div>' + oddsHtml +
      '<div class="modal-actions">' +
      '<button class="btn btn-ghost" data-close>取消</button>' +
      '<button class="btn btn-gold" id="btnDeclareAttack" ' + ((!selected || !pv || !pv.ok) ? 'disabled' : '') + '>宣言攻击</button>' +
      '</div></div></div>';
    openModal(modalHtml, 'preview');
  }

  function openReportModal(reports) {
    var st = App.st;
    var html = '<div class="modal-backdrop"><div class="modal wide" role="dialog">' +
      '<div class="modal-head"><div><span class="eyebrow">战斗结算报告 · AFTER ACTION REPORT</span>' +
      '<h2>第 ' + st.turn + ' 回合 · ' + esc(sideShort(st.activeSide)) + '攻击阶段</h2>' +
      '<p class="sub">共 ' + reports.length + ' 场战斗 · 系统已自动掷骰、对照 CRT 并执行退却与追击。</p></div>' +
      '<button class="modal-close" data-close>✕</button></div>';
    for (var i = 0; i < reports.length; i++) {
      var rep = reports[i];
      if (rep.cancelled) {
        html += '<div class="report-card"><div class="report-head"><div class="report-title"><div class="rt-main">目标格 ' + esc(rep.defCell || '') + ' 战斗取消</div><div class="rt-sub">' + esc(rep.reason || '目标已失效') + '</div></div></div></div>';
        continue;
      }
      var atkNames = [], defNames = [];
      for (var j = 0; j < rep.attackers.length; j++) atkNames.push(unitName(rep.attackers[j]));
      for (var k = 0; k < rep.defenders.length; k++) defNames.push(unitName(rep.defenders[k]));
      var effHtml = '';
      for (var e = 0; e < (rep.effects || []).length; e++) {
        var t = rep.effects[e];
        var cls = /消灭|清除/.test(t) ? 'elim' : '';
        effHtml += '<div class="' + cls + '">' + esc(t) + '</div>';
      }
      for (var p = 0; p < (rep.pursuit || []).length; p++) {
        effHtml += '<div class="pursuit">' + esc(rep.pursuit[p]) + '</div>';
      }
      html += '<div class="report-card">' +
        '<div class="report-head">' +
        '<div class="die-box">' + rep.die + '</div>' +
        '<div class="report-title"><div class="rt-main">' + esc(atkNames.join(' + ')) + ' → 目标格 ' + esc(rep.defCell) + '</div>' +
        '<div class="rt-sub">守方：' + esc(defNames.join(' + ')) + ' · 攻 ' + rep.A + ' / 守 ' + rep.D + '（' + esc(rep.ratio) + '）' + (rep.mult > 1 ? ' · 防御×2' : '') + '</div></div>' +
        '<div><span class="res-badge r-' + rep.result + '">' + esc(rep.result) + '</span><div class="res-desc">' + esc(RES_DESC[rep.result] || '') + '</div></div>' +
        '</div>' +
        (effHtml ? '<div class="report-eff">' + effHtml + '</div>' : '') +
        '</div>';
    }
    html += '<div class="modal-actions"><button class="btn btn-gold" data-close>继续</button></div>' +
      '</div></div>';
    openModal(html, 'report');
  }

  function showResultModal() {
    var st = App.st, d = App.data;
    if (!st || !st.result) return;
    var fs = st.final || E.finalScore(st);
    var winner = fs.winner || st.result.winner;
    var draw = winner === 'draw';
    var title = draw ? '平手' : (sideFull(winner) + '胜利');
    var winColor = draw ? '#d8c9a4' : sideColor(winner);
    var scores = fs.scores || {};
    var scoreHtml = '';
    for (var i = 0; i < d.sideOrder.length; i++) {
      var side = d.sideOrder[i];
      var hasVal = scores[side] !== undefined;
      var val = hasVal ? scores[side] : (winner === side ? '达成' : '未达成');
      var small = hasVal ? '分' : (winner === side ? '胜利' : '');
      var isWinCard = winner === side;
      scoreHtml += '<div class="result-score-card' + (isWinCard ? ' winner-card' : '') + '" style="--sc:' + sideColor(side) + '">' +
        '<div class="rs-name"><span class="side-dot" style="background:' + sideColor(side) + '"></span>' + esc(sideFull(side)) + '</div>' +
        '<div class="rs-val">' + esc(val) + (hasVal ? '<small>分</small>' : '') + '</div></div>';
    }
    var detailText = '';
    var det = fs.detail || {};
    if (det.type === 'dunkirk') {
      detailText = '盟军总战力 ' + det.totalStrength + ' · 有补给 ' + det.supplied + ' · 断补给 ' + det.cut + ' · 歼灭盟军战力 ' + det.deadAl + ' · 德军损失战力 ' + det.deadDe;
    } else if (det.type === 'compass') {
      detailText = '英军计分据点：' + (det.brSites && det.brSites.length ? det.brSites.join('、') : '无') + '；被歼英军 ' + det.deadBr + ' 个单位 → 意军得分 ' + Math.floor(det.deadBr / 2) + '。';
    } else if (det.type === 'alamein') {
      detailText = '轴心军目标：占领 1109/1110 岭阵地、0415 阿拉曼或第04列沿海道路并在英联邦军攻击阶段结束时保持；英联邦军可守至第4回合结束或从西端边缘突破。';
    }
    if (det.type === 'kharkov') {
      var suC = det.suVp + 2 * det.suCities, deC = det.deVp + 2 * det.deCities;
      detailText = '苏军事件VP ' + det.suVp + ' + 控制都市 ' + det.suCities + '×2 = ' + suC + '；德军事件VP ' + det.deVp + ' + 控制都市 ' + det.deCities + '×2 = ' + deC + '；苏军共突入 ' + Object.keys(st.cityEnteredSu || {}).length + ' 个都市格。';
    }
    var emblem = '<svg class="result-emblem" viewBox="0 0 76 84" xmlns="http://www.w3.org/2000/svg">' +
      '<polygon points="38,4 70,22 70,58 38,76 6,58 6,22" fill="#12170f" stroke="' + winColor + '" stroke-width="3"/>' +
      '<polygon points="38,12 62,26 62,54 38,68 14,54 14,26" fill="none" stroke="' + winColor + '" stroke-opacity="0.4" stroke-width="1.5"/>' +
      '<path d="M38 20l5.2 10.6 11.7 1.7-8.5 8.2 2 11.6L38 46.6l-10.4 5.5 2-11.6-8.5-8.2 11.7-1.7z" fill="' + winColor + '" fill-opacity="0.85"/>' +
      '</svg>';
    var html = '<div class="modal-backdrop"><div class="modal result-modal" role="dialog">' +
      emblem +
      '<p class="result-sub">' + (draw ? 'DRAW · 战役落幕' : 'VICTORY · 战役落幕') + '</p>' +
      '<h2 class="result-title" style="color:' + winColor + '">' + esc(title) + '</h2>' +
      '<div class="result-reason">' + esc(st.result.reason) + '</div>' +
      '<div class="result-scores">' + scoreHtml + '</div>' +
      (detailText ? '<div class="result-detail">' + esc(detailText) + '<br>随机种子 #' + st.seed + ' · 共 ' + st.turn + ' 回合 · 战史日志 ' + st.log.length + ' 条</div>' : '') +
      '<div class="modal-actions">' +
      '<button class="btn btn-ghost" data-close>查看棋盘</button>' +
      '<button class="btn btn-gold" id="btnResultRestart">再来一局</button>' +
      '</div></div></div>';
    openModal(html, 'result');
  }

  function openRulesModal() {
    var d = App.data;
    if (!d) return;
    var victory = (d.rules && d.rules.victory) || [];
    var special = (d.rules && d.rules.special) || [];
    var vHtml = '', sHtml = '';
    for (var i = 0; i < victory.length; i++) vHtml += '<li>' + esc(victory[i]) + '</li>';
    for (var j = 0; j < special.length; j++) sHtml += '<li>' + esc(special[j]) + '</li>';
    var resLegend = '';
    for (var key in RES_DESC) {
      resLegend += '<span class="legend-item"><span class="res-badge r-' + key + '">' + key + '</span> ' + esc(RES_DESC[key]) + '</span>';
    }
    var html = '<div class="modal-backdrop"><div class="modal wide" role="dialog">' +
      '<div class="modal-head"><div><span class="eyebrow">RULEBOOK · 规则速览</span>' +
      '<h2>' + esc(d.title) + ' <span style="font-size:13px;color:#a99f88;font-family:inherit;font-weight:400">' + esc(d.en) + '</span></h2>' +
      '<p class="sub">' + esc(d.subtitle) + ' · 双方：' + esc(d.sideOrder.map(function (s) { return sideFull(s); }).join(' vs ')) + '</p></div>' +
      '<button class="modal-close" data-close>✕</button></div>' +
      '<div class="rules-section"><h3>胜利条件</h3><ol class="rules-list">' + vHtml + '</ol></div>' +
      '<div class="rules-section"><h3>特殊规则与地形</h3><ol class="rules-list">' + sHtml + '</ol></div>' +
      '<div class="rules-section"><h3>战斗结果表 CRT</h3>' + crtTableHtml(-1) +
      '<div class="odds-line" style="margin-top:9px">' + resLegend + '</div>' +
      '<div class="hint-text" style="margin-top:8px">流程：移动阶段→攻击阶段。攻击阶段先宣言后统一结算；掷 1 枚六面骰查表，自动执行结果、退却（由攻方选择方向）、混乱与追击。EX 退却/追击不执行、双方各清除最弱 1 单位。混乱在所属方攻击阶段结束时恢复。</div></div>' +
      '<div class="rules-section"><h3>操作方式</h3>' +
      '<div class="kbd-row"><span><span class="kbd">滚轮</span> 缩放地图</span><span><span class="kbd">按住拖动</span> 平移地图</span><span><span class="kbd">点击算子/六角格</span> 选择</span><span><span class="kbd">点击高亮格</span> 移动/部署援军</span><span><span class="kbd">Esc</span> 关闭弹窗</span></div>' +
      '<div class="hint-text" style="margin-top:8px">对局模式：人机对战可任选执掌方；双人轮流在同一设备操作；AI 观战由双方 AI 自动推演，可暂停、单步推进并调整速度。顶部“撤销本阶段”可回退当前己方阶段内的操作。</div></div>' +
      '<div class="modal-actions"><button class="btn btn-gold" data-close>关闭</button></div>' +
      '</div></div>';
    openModal(html, 'rules');
  }

  function openModal(html, type) {
    App.modalType = type;
    var root = $('modalRoot');
    root.innerHTML = html;
    root.classList.add('open');
  }

  function closeModal() {
    var root = $('modalRoot');
    if (!root) return;
    root.classList.remove('open');
    root.innerHTML = '';
    var wasType = App.modalType;
    App.modalType = null;
    App.preview = null;
    if (wasType === 'report' && App.pendingResultModal) {
      App.pendingResultModal = false;
      showResultModal();
    }
  }

  function onModalClick(e) {
    if (e.target.closest('[data-close]')) {
      closeModal();
      return;
    }
    if (e.target.classList.contains('modal-backdrop')) {
      if (App.modalType === 'result') return;
      closeModal();
      return;
    }
    if (e.target.id === 'btnDeclareAttack' || e.target.closest('#btnDeclareAttack')) {
      declarePreviewAttack();
      return;
    }
    if (e.target.id === 'btnResultRestart' || e.target.closest('#btnResultRestart')) {
      closeModal();
      startGame(App.gid);
      toast('已开始新一局：' + App.data.title);
      return;
    }
  }

  function onModalChange(e) {
    var chk = e.target.closest('.atk-check');
    if (!chk || !App.preview) return;
    var uid = chk.getAttribute('data-uid');
    var idx = App.preview.sel.indexOf(uid);
    if (chk.checked) {
      if (idx < 0) App.preview.sel.push(uid);
    } else {
      if (idx >= 0) App.preview.sel.splice(idx, 1);
    }
    renderPreviewModal();
  }

  function declarePreviewAttack() {
    if (!App.preview) return;
    var st = App.st;
    if (!st || st.result) return;
    var sel = App.preview.sel.filter(function (id) { return App.preview.adj.indexOf(id) >= 0; });
    if (!sel.length) {
      toast('请至少勾选一个攻方单位', true);
      return;
    }
    var defCell = App.preview.defCell;
    var pv = E.previewBattle(st, sel, defCell);
    if (!pv.ok) {
      toast(pv.reason || '无法宣言攻击', true);
      return;
    }
    var res = E.declareAttack(st, sel, defCell);
    if (!res.ok) {
      toast(res.reason || '宣言失败', true);
      return;
    }
    var atk = res.attack;
    closeModal();
    App.selectedUid = null;
    App.selectedCell = defCell;
    updateAll();
    toast('已宣言攻击：目标格 ' + defCell + '（' + atk.ratio + (atk.mult > 1 ? '，守方防御×2' : '') + '）');
  }

  function hideTip() {
    var tip = $('tooltip');
    if (tip) tip.style.display = 'none';
  }
  function placeTip(html, e) {
    var tip = $('tooltip');
    if (!tip) return;
    tip.innerHTML = html;
    tip.style.display = 'block';
    var tw = tip.offsetWidth, th = tip.offsetHeight;
    var x = e.clientX + 16, y = e.clientY + 16;
    if (x + tw > window.innerWidth - 10) x = e.clientX - tw - 14;
    if (y + th > window.innerHeight - 10) y = e.clientY - th - 14;
    if (x < 8) x = 8;
    if (y < 8) y = 8;
    tip.style.left = x + 'px';
    tip.style.top = y + 'px';
  }

  function cellFlags(cid) {
    var d = App.data, st = App.st;
    var c = d.cells[cid];
    if (!c) return [];
    var flags = [];
    var cname = cellCityName(cid);
    if (cname) flags.push(cname);
    if (App.gid === 'alamein') {
      if (cid === '1109' || cid === '1110') flags.push('英军岭阵地（防御×2）');
      else if (d.goals.indexOf(cid) >= 0) flags.push('轴心军目标格');
      if (d.forts.indexOf(cid) >= 0) flags.push('阵地');
      if (d.westEdge.indexOf(cid) >= 0) flags.push('英联邦西端突破线');
    } else if (App.gid === 'dunkirk') {
      if (d.ports.indexOf(cid) >= 0) flags.push('港口（每港容量5战力，防御×2）');
      if (d.cities.indexOf(cid) >= 0) flags.push('都市（防御×2）');
      if (d.southEdge.indexOf(cid) >= 0) flags.push('南端边缘补给出口');
      if (d.westEdge.indexOf(cid) >= 0) flags.push('西端边缘补给出口');
    } else if (App.gid === 'kharkov') {
      if (cname) flags.push('都市 · ' + (st.owner[cid] === 'su' ? '苏军控制' : '德军控制'));
      if (d.targets.orange.indexOf(cid) >= 0) flags.push('橙色铁道格（+2VP/回合）');
      if (d.targets.yellow.indexOf(cid) >= 0) flags.push('黄色支线格（+1VP/回合）');
      if (cid === '0734' || cid === '1833') flags.push('苏军骤死点');
    } else if (App.gid === 'compass') {
      if (d.vp[cid]) flags.push('VP 据点 ' + d.vp[cid] + ' 分');
      if (d.forts.indexOf(cid) >= 0) flags.push('阵地（防御×2）');
      if (d.appearance.indexOf(cid) >= 0) flags.push('英军出现区（意军不可进入）');
      if (d.brSupply.indexOf(cid) >= 0) flags.push('右侧补给出口');
      if (d.vpOwner && d.vpOwner[cid]) flags.push('最后进入：' + sideShort(d.vpOwner[cid]));
    }
    return flags;
  }

  function showCellTip(cid, e) {
    var d = App.data, st = App.st, c = d.cells[cid];
    if (!c) return;
    var html = '<div class="tt-title">' + esc(cid) + ' · ' + esc(TERR_NAMES[c.t] || c.t) + '</div>';
    var flags = cellFlags(cid);
    if (flags.length) html += '<div class="tt-line tt-gold">' + esc(flags.join(' · ')) + '</div>';
    var us = E.aliveAt(st, cid);
    for (var i = 0; i < us.length; i++) {
      var u = us[i], ud = d.units[u.uid];
      html += '<div class="tt-line"><span style="color:' + sideColor(u.side) + '">●</span> ' + esc(ud.n) + ' <b>' + ud.s + '-' + ud.m + '</b> ' + esc(sideShort(u.side)) +
        (u.disorder ? ' <span class="tt-red">混乱</span>' : '') + '</div>';
    }
    if (App.reachCache && App.reachCache[cid]) {
      html += '<div class="tt-line tt-green">可到达 · 消耗 ' + App.reachCache[cid].cost + ' MP</div>';
    }
    if (App.reinfValidCache && App.reinfValidCache.indexOf(cid) >= 0) {
      html += '<div class="tt-line tt-gold">可放置所选援军</div>';
    }
    placeTip(html, e);
  }

  function showUnitTip(uid, e) {
    var st = App.st, d = App.data;
    var u = st.units[uid], ud = d.units[uid];
    if (!u || !ud) return;
    var c = d.cells[u.cell];
    var html = '<div class="tt-title">' + esc(ud.n) + ' <span style="font-weight:400;font-size:10px;color:' + sideColor(u.side) + '">' + esc(sideFull(u.side)) + '</span></div>';
    html += '<div class="tt-line">' + esc(unitKindLabel(ud)) + ' · 战力 <b>' + ud.s + '</b> · 移动力 <b>' + ud.m + '</b></div>';
    html += '<div class="tt-line">位置 ' + esc(u.cell) + ' · ' + esc(TERR_NAMES[c && c.t] || '') + (cellCityName(u.cell) ? ' · ' + esc(cellCityName(u.cell)) : '') + '</div>';
    var status = u.disorder ? '<span class="tt-red">混乱</span>' : '<span class="tt-green">秩序</span>';
    if (u.side === st.activeSide && !st.result) {
      if (st.phaseType === 'move') {
        if (u.moved) status += ' · 已移动';
        else if (u.disorder || u.noMoveTurn === st.turn) status += ' · 本阶段不可移动';
        else status += ' · 余 ' + u.mpLeft + ' MP';
      } else if (st.phaseType === 'combat') {
        status += u.attacked ? ' · 已攻击' : ' · 可攻击';
      }
    }
    html += '<div class="tt-line">状态：' + status + '</div>';
    placeTip(html, e);
  }

  document.addEventListener('DOMContentLoaded', init);
})();