(function (root) {
  'use strict';
  function getData(gameId) {
    var D = root.GAME_DATA || (typeof require === 'function' ? require('./data.js') : null);
    return D.games[gameId];
  }
  function edgeKey(a, b) { return a < b ? a + '|' + b : b + '|' + a; }
  function rand(st) {
    st.seed = (Math.imul(st.seed, 1664525) + 1013904223) >>> 0;
    return st.seed / 4294967296;
  }
  function rollDie(st) { return Math.floor(rand(st) * 6) + 1; }
  function addLog(st, msg) {
    st.log.push(msg);
    if (st.log.length > 600) st.log.splice(0, st.log.length - 600);
  }
  function sideName(d, s) { return (d.sides[s] && d.sides[s].short) || s; }
  function unitName(d, uid) { return (d.units[uid] && d.units[uid].n) || uid; }
  function isCliff(d, a, b) {
    if (!d.cliffs) return false;
    return d.cliffs.indexOf(edgeKey(a, b)) >= 0;
  }
  function aliveAt(st, cell, side) {
    var arr = st.occ[cell] || [];
    var res = [];
    for (var i = 0; i < arr.length; i++) {
      var u = st.units[arr[i]];
      if (u && u.alive && (!side || u.side === side)) res.push(u);
    }
    return res;
  }
  function hasEnemyAt(st, cell, side) {
    var arr = aliveAt(st, cell);
    for (var i = 0; i < arr.length; i++) if (arr[i].side !== side) return true;
    return false;
  }
  function cellMap(d, gameId) {
    if (!d._cmap) {
      var m = {};
      for (var cid in d.cells) m[d.cells[cid].nx + ',' + d.cells[cid].ny] = cid;
      d._cmap = m;
    }
    return d._cmap;
  }
  function isSandwiched(st, cell, enemySide) {
    var d = getData(st.game);
    var c = d.cells[cell];
    if (!c) return false;
    var m = cellMap(d, st.game);
    var nb = c.n;
    for (var i = 0; i < nb.length; i++) {
      var n1 = d.cells[nb[i]];
      if (!n1) continue;
      var ox = 2 * c.nx - n1.nx;
      var oy = 2 * c.ny - n1.ny;
      var oc = m[ox + ',' + oy];
      if (!oc || oc === nb[i]) continue;
      if (nb.indexOf(oc) < 0) continue;
      if (nb[i] > oc) continue;
      var e1 = aliveAt(st, nb[i]).some(function (u) { return u.side === enemySide; });
      var e2 = aliveAt(st, oc).some(function (u) { return u.side === enemySide; });
      if (e1 && e2) return true;
    }
    return false;
  }
  function computeZOC(st, side) {
    var d = getData(st.game);
    var res = {};
    var appSet = null;
    if (st.game === 'compass') appSet = {};
    var enemySide = side === 'axis' ? 'cw' : side === 'cw' ? 'axis' : side === 'de' ? 'al' : side === 'al' ? 'de' : side === 'su' ? 'de' : side === 'it' ? 'br' : side === 'br' ? 'it' : null;
    for (var uid in st.units) {
      var u = st.units[uid];
      if (!u.alive || u.disorder || u.side === side || !u.cell) continue;
      if (st.game === 'compass' && appSet) {
        if (u.side === 'it') {
          if (d.appearance.indexOf(u.cell) >= 0) {
            for (var q = 0; q < d.appearance.length; q++) appSet[d.appearance[q]] = 1;
          }
        }
      }
      var c = d.cells[u.cell];
      if (!c) continue;
      for (var i = 0; i < c.n.length; i++) {
        var n = c.n[i];
        if (isCliff(d, u.cell, n)) continue;
        if (st.game === 'compass' && u.side === 'it' && d.appearance.indexOf(n) >= 0) continue;
        res[n] = 1;
      }
    }
    return res;
  }
  function mkUnitState(u) {
    return { uid: u.uid, side: u.side, cell: null, alive: false, disorder: false, mpLeft: 0, moved: false, attacked: false, noMoveTurn: 0 };
  }
  function putOnBoard(st, uid, cell) {
    var u = st.units[uid];
    u.alive = true; u.cell = cell; u.disorder = false; u.moved = false; u.attacked = false; u.mpLeft = 0; u.noMoveTurn = 0;
    if (!st.occ[cell]) st.occ[cell] = [];
    if (st.occ[cell].indexOf(uid) < 0) st.occ[cell].push(uid);
  }
  function removeFromBoard(st, uid) {
    var u = st.units[uid];
    if (u.cell && st.occ[u.cell]) {
      var a = st.occ[u.cell];
      var idx = a.indexOf(uid);
      if (idx >= 0) a.splice(idx, 1);
      if (a.length === 0) delete st.occ[u.cell];
    }
  }
  function phaseInfo(st) {
    var d = getData(st.game);
    var ph = d.phases[st.phaseIdx];
    return { side: ph[0], type: ph[1] };
  }
  function refreshPhaseFields(st) {
    var p = phaseInfo(st);
    st.activeSide = p.side;
    st.phaseType = p.type;
  }
  function maxMP(st, u) {
    var d = getData(st.game);
    var ud = d.units[u.uid];
    var m = ud.m;
    if (st.game === 'alamein' && u.side === 'cw' && st.turn === 1) m = Math.floor(m / 2);
    if (u.disorder) return 0;
    if (u.noMoveTurn === st.turn) return 0;
    return m;
  }
  function phaseLabel(t) { return t === 'move' ? '移动阶段' : t === 'combat' ? '攻击阶段' : t === 'reinf' ? '援军阶段' : t; }
  function beginPhase(st) {
    var d = getData(st.game);
    refreshPhaseFields(st);
    st.attacks = [];
    st.locked = false;
    st.lastReport = [];
    if (st.phaseType === 'move') {
      for (var uid in st.units) {
        var u = st.units[uid];
        if (u.alive && u.side === st.activeSide) {
          u.mpLeft = maxMP(st, u);
          u.moved = false;
          u.attacked = false;
        }
      }
      if (st.game === 'dunkirk' && st.activeSide === 'al') {
        var arr = st.dkSchedule[st.turn] || [];
        for (var i = 0; i < arr.length; i++) {
          var ru = arr[i];
          if (!st.reinfArrived[ru]) {
            st.reinfArrived[ru] = true;
            st.reinfAvailable.push(ru);
            addLog(st, '第' + st.turn + '回合：盟军援军已抵达待命（' + d.units[ru].n + '）');
          }
        }
      }
    } else if (st.phaseType === 'combat') {
      for (var uid2 in st.units) {
        var u2 = st.units[uid2];
        if (u2.alive && u2.side === st.activeSide) { u2.attacked = false; }
      }
    } else if (st.phaseType === 'reinf') {
      for (var uid3 in d.units) {
        var ud = d.units[uid3];
        if (ud.rt === st.turn && ud.side === st.activeSide && st.units[uid3] && !st.units[uid3].alive && !st.reinfArrived[uid3]) {
          st.reinfArrived[uid3] = true;
          st.reinfAvailable.push(uid3);
        }
      }
    }
  }
  function createGame(gameId, opts) {
    opts = opts || {};
    var d = getData(gameId);
    var st = {
      game: gameId, turn: 1, phaseIdx: 0, activeSide: null, phaseType: null,
      seed: (opts.seed || Math.floor(Math.random() * 1000000000) + 1) >>> 0,
      units: {}, occ: {}, eliminated: [], vp: { su: 0, de: 0 }, attacks: [], locked: false,
      result: null, log: [], lastReport: [], reinfAvailable: [], reinfArrived: {}, flags: {}
    };
    for (var uid in d.units) {
      var ud = d.units[uid];
      st.units[uid] = mkUnitState({ uid: uid, side: ud.side });
    }
    for (var i = 0; i < d.setup.length; i++) {
      putOnBoard(st, d.setup[i].u, d.setup[i].c);
    }
    if (gameId === 'dunkirk') {
      var rs = [];
      for (var uid2 in d.units) if (d.units[uid2].reinf) rs.push(uid2);
      for (var k = rs.length - 1; k > 0; k--) {
        var j = Math.floor(rand(st) * (k + 1));
        var t = rs[k]; rs[k] = rs[j]; rs[j] = t;
      }
      st.dkSchedule = { 2: [], 3: [], 4: [], 5: [] };
      var pos = 0;
      var counts = { 2: 1, 3: 2, 4: 2, 5: 2 };
      for (var turn in counts) {
        for (var c = 0; c < counts[turn]; c++) {
          if (pos < rs.length) st.dkSchedule[turn].push(rs[pos++]);
        }
      }
      st.dkSchedule[6] = rs.slice(pos);
    }
    if (gameId === 'kharkov') {
      st.owner = {};
      for (var cid in d.cities) st.owner[cid] = 'de';
      st.cityEnteredSu = {};
      st.railAward = 0;
    }
    if (gameId === 'compass') {
      st.vpOwner = {};
      var targets = [];
      var navalSet = {};
      for (var q = 0; q < d.navalTargets.length; q++) navalSet[d.navalTargets[q]] = 1;
      for (var uid3 in st.units) {
        var u3 = st.units[uid3];
        if (u3.alive && u3.side === 'it' && navalSet[u3.cell]) targets.push(u3);
      }
      targets.sort(function (a, b) {
        var sa = d.units[a.uid].s, sb = d.units[b.uid].s;
        if (sb !== sa) return sb - sa;
        return a.uid < b.uid ? -1 : 1;
      });
      var die = rollDie(st);
      var hitCount = die <= 3 ? 3 : 4;
      var hit = [];
      for (var x = 0; x < targets.length && hit.length < hitCount; x++) {
        targets[x].disorder = true;
        hit.push(targets[x].uid);
      }
      st.naval = { die: die, count: hitCount, hit: hit };
      addLog(st, '英军舰炮轰击：掷骰 ' + die + '，可使 ' + hitCount + ' 个意军单位混乱；实际命中 ' + hit.length + ' 个');
      if (hit.length) addLog(st, '混乱目标：' + hit.map(function (u) { return unitName(d, u); }).join('、'));
    }
    beginPhase(st);
    addLog(st, '游戏开始：' + d.title + '，' + sideName(d, st.activeSide) + '先手');
    addLog(st, '第' + st.turn + '回合 · ' + sideName(d, st.activeSide) + ' · ' + phaseLabel(st.phaseType));
    return st;
  }
  function stepCost(st, from, to, uid) {
    var d = getData(st.game);
    var key = edgeKey(from, to);
    if (st.game === 'compass' && isCliff(d, from, to)) return Infinity;
    if (st.game === 'kharkov' && d.railEdges && d.railEdges.indexOf(key) >= 0) return 1;
    var t = d.cells[to].t;
    var c = 1;
    if (st.game === 'alamein') {
      if (t === 'hill') c = 2;
    } else if (st.game === 'dunkirk') {
      if (t === 'forest' || t === 'swamp' || t === 'hill') c = 2;
      if (d.rivers && d.rivers[key]) c += 1;
    } else if (st.game === 'kharkov') {
      if (t === 'forest' || t === 'swamp') c = 2;
      var rv = d.rivers && d.rivers[key];
      if (rv === 'big') c += 2; else if (rv === 'small') c += 1;
    } else if (st.game === 'compass') {
      if (t === 'hill') c = 2;
    }
    return c;
  }
  function hexDist(d, a, b) {
    var ca = d.cells[a], cb = d.cells[b];
    var q1 = ca.nx, r1 = -ca.ny, q2 = cb.nx, r2 = -cb.ny;
    var dq = q1 - q2, dr = r1 - r2;
    return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
  }
  function dijkstraReach(st, uid) {
    var d = getData(st.game);
    var u = st.units[uid];
    var start = u.cell;
    var zoc = computeZOC(st, u.side);
    var startEZ = !!zoc[start];
    var appSet = null;
    if (st.game === 'compass' && u.side === 'it') { appSet = {}; for (var w = 0; w < d.appearance.length; w++) appSet[d.appearance[w]] = 1; }
    var dist = {}, prev = {}, done = {};
    dist[start] = 0;
    var pq = [{ c: start, cost: 0 }];
    function push(c, cost, from) {
      prev[c] = from;
      var i = pq.length;
      pq.push({ c: c, cost: cost });
      while (i > 0) {
        var p = (i - 1) >> 1;
        if (pq[p].cost <= pq[i].cost) break;
        var tmp = pq[p]; pq[p] = pq[i]; pq[i] = tmp; i = p;
      }
    }
    function pop() {
      if (!pq.length) return null;
      var top = pq[0], last = pq.pop();
      if (pq.length) {
        pq[0] = last;
        var i = 0;
        while (true) {
          var l = i * 2 + 1, r = l + 1, m = i;
          if (l < pq.length && pq[l].cost < pq[m].cost) m = l;
          if (r < pq.length && pq[r].cost < pq[m].cost) m = r;
          if (m === i) break;
          var tmp = pq[m]; pq[m] = pq[i]; pq[i] = tmp; i = m;
        }
      }
      return top;
    }
    while (pq.length) {
      var cur = pop();
      if (done[cur.c]) continue;
      done[cur.c] = true;
      if (cur.c !== start && zoc[cur.c]) continue;
      var cobj = d.cells[cur.c];
      if (!cobj) continue;
      for (var i = 0; i < cobj.n.length; i++) {
        var n = cobj.n[i];
        var cost = stepCost(st, cur.c, n, uid);
        if (!isFinite(cost)) continue;
        if (hasEnemyAt(st, n, u.side)) continue;
        if (appSet && appSet[n]) continue;
        if (cur.c === start && startEZ && zoc[n]) continue;
        var nc = cur.cost + cost;
        if (nc > u.mpLeft) continue;
        if (dist[n] === undefined || nc < dist[n]) {
          dist[n] = nc;
          push(n, nc, cur.c);
        }
      }
    }
    var out = {};
    for (var cid in dist) {
      if (cid === start) continue;
      if (zoc[cid] && dist[cid] > 0) {}
      var friendly = aliveAt(st, cid, u.side).length;
      if (friendly >= d.maxStack[u.side]) continue;
      var path = [];
      var x = cid;
      while (x && x !== start) { path.push(x); x = prev[x]; }
      path.reverse();
      out[cid] = { cost: dist[cid], path: path };
    }
    return out;
  }
  function reachable(st, uid) {
    var d = getData(st.game);
    var u = st.units[uid];
    if (!u || !u.alive || st.result || st.phaseType !== 'move' || u.side !== st.activeSide) return {};
    if (u.disorder || u.moved || u.mpLeft <= 0 || u.noMoveTurn === st.turn || !u.cell) return {};
    return dijkstraReach(st, uid);
  }
  function applyMove(st, uid, dst) {
    var d = getData(st.game);
    var u = st.units[uid];
    if (!u || !u.alive || st.result || st.phaseType !== 'move' || u.side !== st.activeSide) return { ok: false, reason: '当前不可移动' };
    if (u.disorder || u.moved || u.mpLeft <= 0 || u.noMoveTurn === st.turn || !u.cell) return { ok: false, reason: '该单位本阶段不能移动' };
    var r = dijkstraReach(st, uid);
    if (!r || !r[dst]) return { ok: false, reason: '该格不可到达' };
    var path = r[dst].path;
    var cost = r[dst].cost;
    var old = u.cell;
    removeFromBoard(st, uid);
    u.cell = dst;
    if (!st.occ[dst]) st.occ[dst] = [];
    st.occ[dst].push(uid);
    u.mpLeft -= cost;
    u.moved = true;
    addLog(st, sideName(d, u.side) + ' ' + unitName(d, uid) + ' 移动至 ' + dst);
    for (var i = 0; i < path.length; i++) {
      onEnterCell(st, u, path[i], 'move');
      if (st.result) break;
    }
    return { ok: true, cost: cost, path: path, from: old, to: dst };
  }
  function canBreakthrough(st, uid) {
    var d = getData(st.game);
    if (st.game !== 'alamein' || st.result || st.phaseType !== 'move' || st.activeSide !== 'cw') return false;
    var u = st.units[uid];
    if (!u || !u.alive || u.side !== 'cw' || u.disorder || !u.cell) return false;
    if (d.westEdge.indexOf(u.cell) < 0) return false;
    if (u.mpLeft < 1) return false;
    var zoc = computeZOC(st, 'cw');
    return !zoc[u.cell];
  }
  function breakthrough(st, uid) {
    if (!canBreakthrough(st, uid)) return { ok: false, reason: '不满足突破条件' };
    var d = getData(st.game);
    st.units[uid].mpLeft -= 1;
    addLog(st, '英联邦 ' + unitName(d, uid) + ' 从西端边缘突破出界！');
    setResult(st, 'cw', '英联邦单位从西端边缘突破出界，英联邦军获胜');
    return { ok: true };
  }
  function isDunkirkEndCell(d, cid) {
    return d.southEdge.indexOf(cid) >= 0 || d.westEdge.indexOf(cid) >= 0;
  }
  function validReinfCells(st, uid) {
    var d = getData(st.game);
    var u = st.units[uid];
    if (!u || u.alive) return [];
    if (st.reinfAvailable.indexOf(uid) < 0) return [];
    var enemySide = u.side === 'al' ? 'de' : u.side === 'su' ? 'de' : u.side === 'de' ? 'su' : u.side === 'it' ? 'br' : u.side === 'br' ? 'it' : (u.side === 'axis' ? 'cw' : 'axis');
    var cand = [];
    if (st.game === 'dunkirk') {
      if (st.phaseType !== 'move' || st.activeSide !== 'al' || st.turn < 2) return [];
      cand = d.southEdge.slice();
    } else if (st.game === 'kharkov') {
      if (st.phaseType !== 'reinf' || st.activeSide !== u.side) return [];
      var ud = d.units[uid];
      cand = (d.zones && d.zones[ud.rz]) ? d.zones[ud.rz].slice() : [];
    } else return [];
    var res = [];
    for (var i = 0; i < cand.length; i++) {
      var cid = cand[i];
      if (!d.cells[cid]) continue;
      if (hasEnemyAt(st, cid, u.side)) continue;
      if (aliveAt(st, cid, u.side).length >= d.maxStack[u.side]) continue;
      if (isSandwiched(st, cid, enemySide)) continue;
      res.push(cid);
    }
    return res;
  }
  function placeReinforcement(st, uid, cid) {
    var d = getData(st.game);
    var u = st.units[uid];
    var cells = validReinfCells(st, uid);
    if (cells.indexOf(cid) < 0) return { ok: false, reason: '该格不是合法的援军出现格' };
    var idx = st.reinfAvailable.indexOf(uid);
    if (idx >= 0) st.reinfAvailable.splice(idx, 1);
    putOnBoard(st, uid, cid);
    if (st.game === 'dunkirk') {
      var zoc = computeZOC(st, 'al');
      if (zoc[cid]) {
        u.mpLeft = 0; u.noMoveTurn = st.turn; u.moved = false;
        addLog(st, '盟军援军 ' + unitName(d, uid) + ' 抵达南端边缘 ' + cid + '（位于德军ZOC，本回合不能移动）');
      } else {
        u.mpLeft = Math.max(0, d.units[uid].m - 1); u.moved = false;
        addLog(st, '盟军援军 ' + unitName(d, uid) + ' 抵达南端边缘 ' + cid + '（本回合移动力-1）');
      }
    } else if (st.game === 'kharkov') {
      var enemyZoc = computeZOC(st, u.side);
      if (enemyZoc[cid]) { u.noMoveTurn = st.turn; }
      addLog(st, '苏德援军：' + unitName(d, uid) + ' 在 ' + cid + ' 出现' + (enemyZoc[cid] ? '（位于敌ZOC，本回合移动期不能移动）' : ''));
    }
    return { ok: true, cell: cid };
  }
  function availableReinforcements(st) {
    var res = [];
    for (var i = 0; i < st.reinfAvailable.length; i++) {
      var uid = st.reinfAvailable[i];
      var u = st.units[uid];
      if (!u || u.alive) continue;
      if (st.game === 'dunkirk') {
        if (st.phaseType === 'move' && st.activeSide === 'al' && st.turn >= 2) res.push(uid);
      } else if (st.game === 'kharkov') {
        if (st.phaseType === 'reinf' && u.side === st.activeSide) res.push(uid);
      }
    }
    return res;
  }
  function onEnterCell(st, u, cid, mode) {
    var d = getData(st.game);
    if (st.game === 'kharkov') {
      if (d.cities && d.cities[cid]) {
        if (st.owner[cid] !== u.side) {
          st.owner[cid] = u.side;
          addLog(st, unitName(d, u.uid) + ' 进入都市 ' + d.cities[cid] + '（' + cid + '），占领方变为' + sideName(d, u.side));
        }
        if (u.side === 'su' && !st.cityEnteredSu[cid]) {
          st.cityEnteredSu[cid] = true;
          st.vp.su += 1;
          addLog(st, '苏军首次突入都市 ' + d.cities[cid] + '，获得 1VP');
        }
        if (u.side === 'su' && (cid === '0734' || cid === '1833')) {
          if (!st.result) setResult(st, 'su', '苏军占领' + d.cities[cid] + '，达成骤死胜利');
          return;
        }
      }
      if (u.side === 'su' && st.phaseType === 'move' && st.activeSide === 'su' && !st.result) {
        var isO = d.targets.orange.indexOf(cid) >= 0;
        var isY = d.targets.yellow.indexOf(cid) >= 0;
        if (isO || isY) {
          var cur = st.railAward || 0;
          var want = isO ? 2 : 1;
          if (want > cur) {
            st.vp.su += (want - cur);
            st.railAward = want;
            addLog(st, '苏军切断' + (isO ? '橙色' : '黄色') + '铁道（' + cid + '），本回合铁道VP累计 ' + st.railAward + '（+总VP ' + (want - cur) + '）');
          }
        }
      }
    } else if (st.game === 'compass') {
      if (d.vp && d.vp[cid]) {
        st.vpOwner[cid] = u.side;
      }
    }
  }
  function sideEnemy(side) {
    if (side === 'axis') return 'cw'; if (side === 'cw') return 'axis';
    if (side === 'de') return 'al'; if (side === 'al') return 'de';
    if (side === 'su') return 'de'; if (side === 'it') return 'br'; if (side === 'br') return 'it';
    return null;
  }
  function previewBattle(st, attackers, defCell) {
    var d = getData(st.game);
    var u0 = st.units[attackers && attackers[0]];
    if (!u0) return { ok: false, reason: '没有攻方单位' };
    var side = u0.side;
    var defs = aliveAt(st, defCell).filter(function (u) { return u.side !== side; });
    if (!defs.length) return { ok: false, reason: '目标格没有敌军' };
    var atk = [];
    var seen = {};
    for (var i = 0; i < attackers.length; i++) {
      var uid = attackers[i];
      if (seen[uid]) continue;
      seen[uid] = 1;
      var u = st.units[uid];
      if (!u || !u.alive || u.side !== side || u.disorder) return { ok: false, reason: '攻方单位不可参战' };
      if (!u.cell) return { ok: false, reason: '攻方不在棋盘' };
      var ca = d.cells[u.cell], cd = d.cells[defCell];
      if (!ca || ca.n.indexOf(defCell) < 0) return { ok: false, reason: '攻方未与目标相邻' };
      if (isCliff(d, u.cell, defCell)) return { ok: false, reason: '悬崖阻断攻击' };
      atk.push(u);
    }
    if (!atk.length) return { ok: false, reason: '没有攻方单位' };
    var A = 0; for (var a = 0; a < atk.length; a++) A += d.units[atk[a].uid].s;
    var Dbase = 0; for (var b = 0; b < defs.length; b++) Dbase += d.units[defs[b].uid].s;
    var mult = 1;
    var terrain = d.cells[defCell].t;
    var allCross = atk.every(function (u) {
      var key = edgeKey(u.cell, defCell);
      if (st.game === 'dunkirk') return !!(d.rivers && d.rivers[key]);
      if (st.game === 'kharkov') return d.rivers && d.rivers[key] === 'big';
      return false;
    });
    if (st.game === 'alamein') {
      if (terrain === 'hill' || terrain === 'urban') mult = 2;
      else if (d.forts && d.forts.indexOf(defCell) >= 0 && defs[0].side === 'cw') mult = 2;
    } else if (st.game === 'dunkirk') {
      if ((d.cities && d.cities.indexOf(defCell) >= 0) || (d.ports && d.ports.indexOf(defCell) >= 0)) mult = 2;
      else if (allCross) mult = 2;
    } else if (st.game === 'kharkov') {
      if (terrain === 'forest' || terrain === 'urban') mult = 2;
      else if (allCross) mult = 2;
    } else if (st.game === 'compass') {
      if (terrain === 'hill' || (d.forts && d.forts.indexOf(defCell) >= 0)) mult = 2;
    }
    var D = Dbase * mult;
    var legal = true, col = 0;
    if (A < D) {
      if (st.game === 'dunkirk') legal = (A * 3 >= D);
      else legal = (A * 2 >= D);
      col = 0;
    } else {
      var r = Math.floor(A / D);
      if (r < 1) r = 1;
      if (r > 6) r = 6;
      col = r;
    }
    var ratio = d.crtCols[col];
    return { ok: legal, reason: legal ? '' : '战力比低于可攻击下限', attackers: attackers.slice(), defCell: defCell, defenders: defs.map(function (u) { return u.uid; }), A: A, D: D, Dbase: Dbase, mult: mult, terrain: terrain, ratio: ratio, col: col, allCross: allCross, gameSide: side };
  }
  function declareAttack(st, attackers, defCell) {
    var d = getData(st.game);
    if (st.result) return { ok: false, reason: '游戏已结束' };
    if (st.phaseType !== 'combat') return { ok: false, reason: '当前不是攻击阶段' };
    if (st.locked) return { ok: false, reason: '攻击已结算，不能再追加宣言' };
    if (!attackers || !attackers.length || !st.units[attackers[0]] || st.units[attackers[0]].side !== st.activeSide) return { ok: false, reason: '只能由当前行动方攻击' };
    for (var i = 0; i < st.attacks.length; i++) if (st.attacks[i].defCell === defCell) return { ok: false, reason: '该目标格已被宣言攻击' };
    for (var j = 0; j < attackers.length; j++) {
      var u = st.units[attackers[j]];
      if (!u || !u.alive || u.side !== st.activeSide || u.disorder) return { ok: false, reason: '存在不可参战的单位' };
      if (u.attacked) return { ok: false, reason: '单位本阶段已攻击' };
      if (u.moved) {}
    }
    var pv = previewBattle(st, attackers, defCell);
    if (!pv.ok) return pv;
    for (var k = 0; k < attackers.length; k++) st.units[attackers[k]].attacked = true;
    var atk = { attackers: attackers.slice(), defCell: defCell, col: pv.col, ratio: pv.ratio, A: pv.A, D: pv.D, mult: pv.mult, terrain: pv.terrain, defenders: pv.defenders.slice() };
    st.attacks.push(atk);
    addLog(st, sideName(d, st.activeSide) + ' 宣言攻击：' + attackers.map(function (x) { return unitName(d, x); }).join('+') + ' → ' + defCell + '（' + pv.ratio + (pv.mult > 1 ? '，防御×2' : '') + '）');
    return { ok: true, attack: atk, preview: pv };
  }
  function clearAttacks(st) {
    if (st.locked) return;
    for (var i = 0; i < st.attacks.length; i++) {
      for (var j = 0; j < st.attacks[i].attackers.length; j++) {
        var u = st.units[st.attacks[i].attackers[j]];
        if (u) u.attacked = false;
      }
    }
    st.attacks = [];
  }
  function findRetreatPath(st, uid, origin, steps, chooserSide) {
    var d = getData(st.game);
    var u = st.units[uid];
    var side = u.side;
    var zoc = computeZOC(st, side);
    var enemy = sideEnemy(side);
    var enemyUnits = [];
    for (var eid in st.units) { var eu = st.units[eid]; if (eu.alive && eu.side === enemy) enemyUnits.push(eu); }
    function stopAllowed(cell) {
      if (!d.cells[cell]) return false;
      if (hasEnemyAt(st, cell, side)) return false;
      if (zoc[cell]) return false;
      var fl = aliveAt(st, cell, side).filter(function (x) { return x.uid !== uid; }).length;
      return fl < d.maxStack[side];
    }
    function defenseScore(cell) {
      var t = d.cells[cell].t;
      var s = 0;
      if (t === 'hill' || t === 'urban' || t === 'forest') s += 10;
      if (st.game === 'dunkirk' && (d.cities.indexOf(cell) >= 0 || d.ports.indexOf(cell) >= 0)) s += 10;
      if (st.game === 'compass' && d.forts.indexOf(cell) >= 0) s += 6;
      if (st.game === 'kharkov' && d.cities && d.cities[cell]) s += 12;
      var nd = 99;
      for (var i = 0; i < enemyUnits.length; i++) {
        var dd = hexDist(d, cell, enemyUnits[i].cell);
        if (dd < nd) nd = dd;
      }
      s -= nd * 2;
      return s;
    }
    var candidates = [];
    var visited = {};
    function dfs(path, last, len, maxLen) {
      if (len >= steps) {
        if (stopAllowed(last)) {
          var occupied = aliveAt(st, last).filter(function (x) { return x.uid !== uid; }).length > 0;
          candidates.push({ path: path.slice(1), cell: last, len: len, occupied: occupied, score: defenseScore(last) });
        }
      }
      if (len >= maxLen) return;
      var c = d.cells[last];
      if (!c) return;
      var curDist = hexDist(d, origin, last);
      for (var i = 0; i < c.n.length; i++) {
        var n = c.n[i];
        if (isCliff(d, last, n)) continue;
        if (!d.cells[n]) continue;
        if (hasEnemyAt(st, n, side)) continue;
        if (zoc[n]) continue;
        var nd = hexDist(d, origin, n);
        if (nd <= curDist) continue;
        path.push(n);
        dfs(path, n, len + 1, maxLen);
        path.pop();
      }
    }
    var maxL = steps + 3;
    dfs([origin], origin, 0, maxL);
    for (var L = steps; L <= maxL; L++) {
      var exact = candidates.filter(function (x) { return x.len === L; });
      if (exact.length) {
        var empty = exact.filter(function (x) { return !x.occupied; });
        var pool = empty.length ? empty : exact;
        var wantHigh = chooserSide === side;
        pool.sort(function (a, b) {
          if (Math.abs(a.score - b.score) > 0.001) return wantHigh ? (b.score - a.score) : (a.score - b.score);
          return a.cell < b.cell ? -1 : 1;
        });
        return pool[0];
      }
    }
    return null;
  }
  function eliminateUnit(st, uid, killerSide, reason) {
    var d = getData(st.game);
    var u = st.units[uid];
    if (!u || !u.alive) return;
    var ud = d.units[uid];
    removeFromBoard(st, uid);
    u.alive = false; u.cell = null; u.disorder = false; u.mpLeft = 0;
    st.eliminated.push({ u: uid, side: u.side, s: ud.s, reason: reason || '' });
    if (st.game === 'kharkov' && killerSide && killerSide !== u.side) {
      var pts = 1;
      if (killerSide === 'su' && u.side === 'de' && ud.tank) pts = 2;
      st.vp[killerSide] = (st.vp[killerSide] || 0) + pts;
      addLog(st, '歼灭：' + unitName(d, uid) + ' 被清除（' + sideName(d, killerSide) + ' +' + pts + 'VP）');
    } else if (st.game === 'compass') {
      addLog(st, '歼灭：' + unitName(d, uid) + ' 被清除');
    } else {
      addLog(st, '歼灭：' + unitName(d, uid) + ' 被清除');
    }
  }
  function retreatUnit(st, uid, steps, chooserSide) {
    var d = getData(st.game);
    var u = st.units[uid];
    if (!u || !u.alive) return { ok: false };
    var origin = u.cell;
    var res = findRetreatPath(st, uid, origin, steps, chooserSide);
    if (!res) {
      eliminateUnit(st, uid, sideEnemy(u.side), '无法退却');
      return { ok: false, eliminated: true };
    }
    removeFromBoard(st, uid);
    u.cell = res.cell;
    if (!st.occ[res.cell]) st.occ[res.cell] = [];
    st.occ[res.cell].push(uid);
    u.disorder = true;
    addLog(st, unitName(d, uid) + ' 退却 ' + res.path.length + ' 格至 ' + res.cell + ' 并混乱');
    for (var i = 0; i < res.path.length; i++) {
      onEnterCell(st, u, res.path[i], 'retreat');
      if (st.result) break;
    }
    return { ok: true, cell: res.cell, path: res.path };
  }
  function autoPursue(st, attackers, defCell, result) {
    var d = getData(st.game);
    var active = st.activeSide;
    var cap = d.maxStack[active];
    var cand = [];
    for (var i = 0; i < attackers.length; i++) {
      var u = st.units[attackers[i]];
      if (!u || !u.alive || u.disorder) continue;
      var c = d.cells[u.cell];
      if (!c || c.n.indexOf(defCell) < 0) continue;
      if (isCliff(d, u.cell, defCell)) continue;
      cand.push(u);
    }
    var secondEligible = function (u) {
      if (st.game === 'compass') return true;
      if (st.game === 'kharkov') return !!d.units[u.uid].tank;
      return false;
    };
    cand.sort(function (a, b) {
      var ea = secondEligible(a) ? 1 : 0, eb = secondEligible(b) ? 1 : 0;
      if (eb !== ea) return eb - ea;
      var sa = d.units[a.uid].s, sb = d.units[b.uid].s;
      if (sb !== sa) return sb - sa;
      return a.uid < b.uid ? -1 : 1;
    });
    var moved = [];
    for (var j = 0; j < cand.length; j++) {
      if (st.result) break;
      var u = cand[j];
      if (aliveAt(st, defCell, active).length >= cap) break;
      if (!u.alive) continue;
      var from = u.cell;
      removeFromBoard(st, u.uid);
      u.cell = defCell;
      if (!st.occ[defCell]) st.occ[defCell] = [];
      st.occ[defCell].push(u.uid);
      onEnterCell(st, u, defCell, 'pursuit');
      addLog(st, sideName(d, active) + ' 追击前进：' + unitName(d, u.uid) + ' ' + from + '→' + defCell);
      moved.push({ u: u.uid, from: from, to: defCell });
      if (st.result) break;
      if (secondEligible(u)) {
        var zoc = computeZOC(st, active);
        if (!zoc[defCell]) {
          var c2 = d.cells[defCell];
          var best = null;
          for (var q = 0; q < c2.n.length; q++) {
            var n = c2.n[q];
            if (isCliff(d, defCell, n)) continue;
            if (hasEnemyAt(st, n, active)) continue;
            if (aliveAt(st, n, active).length >= d.maxStack[active]) continue;
            var isGoal = false;
            if (st.game === 'kharkov') {
              if (d.cities && d.cities[n]) isGoal = true;
              if (d.targets && (d.targets.orange.indexOf(n) >= 0 || d.targets.yellow.indexOf(n) >= 0)) isGoal = true;
            } else if (st.game === 'compass') {
              if (d.vp && d.vp[n]) isGoal = true;
              else if (d.forts && d.forts.indexOf(n) >= 0) isGoal = true;
              else if (d.hills && d.hills.indexOf(n) >= 0) isGoal = true;
            }
            if (isGoal && (!best || n < best)) best = n;
          }
          if (best) {
            removeFromBoard(st, u.uid);
            u.cell = best;
            if (!st.occ[best]) st.occ[best] = [];
            st.occ[best].push(u.uid);
            onEnterCell(st, u, best, 'pursuit');
            addLog(st, '战车第二格追击：' + unitName(d, u.uid) + ' ' + defCell + '→' + best);
            moved.push({ u: u.uid, from: defCell, to: best });
          }
        }
      }
    }
    return moved;
  }
  function resolveAttacks(st) {
    var d = getData(st.game);
    if (st.result) return { ok: false, reason: '游戏已结束', reports: [] };
    if (st.phaseType !== 'combat') return { ok: false, reason: '当前不是攻击阶段', reports: [] };
    if (!st.attacks.length) return { ok: false, reason: '没有已宣言的攻击', reports: [] };
    if (st.locked) return { ok: false, reason: '攻击已结算', reports: [] };
    st.locked = true;
    var reports = [];
    var list = st.attacks.slice();
    for (var bi = 0; bi < list.length; bi++) {
      if (st.result) break;
      var atk = list[bi];
      var pv = previewBattle(st, atk.attackers, atk.defCell);
      if (!pv.ok) {
        addLog(st, '战斗取消：' + pv.reason);
        reports.push({ cancelled: true, reason: pv.reason, defCell: atk.defCell });
        continue;
      }
      var col = pv.col;
      var die = rollDie(st);
      var res = d.crt[die - 1][col];
      var attackers = atk.attackers.filter(function (uid) { return st.units[uid].alive; });
      var defenders = aliveAt(st, atk.defCell).filter(function (u) { return u.side !== st.activeSide; }).map(function (u) { return u.uid; });
      var rep = {
        turn: st.turn, side: st.activeSide, attackers: atk.attackers.slice(), defCell: atk.defCell,
        defenders: defenders.slice(), ratio: atk.ratio, die: die, result: res, A: atk.A, D: atk.D, mult: atk.mult, effects: [], pursuit: []
      };
      addLog(st, '战斗结算：' + atk.attackers.map(function (x) { return unitName(d, x); }).join('+') + ' 攻击 ' + atk.defCell + '（' + atk.ratio + '），掷骰 ' + die + ' → ' + res);
      var defenderKiller = sideEnemy(st.activeSide);
      if (res === 'AE') {
        for (var i = 0; i < attackers.length; i++) {
          rep.effects.push(unitName(d, attackers[i]) + ' 被消灭');
          eliminateUnit(st, attackers[i], defenderKiller, 'AE');
        }
      } else if (res === 'AR') {
        for (var j = 0; j < attackers.length; j++) {
          var au = st.units[attackers[j]];
          if (!au || !au.alive) continue;
          var rr = retreatUnit(st, attackers[j], 1, st.activeSide);
          rep.effects.push(unitName(d, attackers[j]) + (rr.ok ? (' 退却至 ' + rr.cell) : ' 无法退却被消灭'));
          if (au.alive && rr.ok) au.disorder = true;
        }
      } else if (res === 'C') {
        rep.effects.push('接触，无效果');
      } else if (res === 'EX') {
        var atkU = attackers.map(function (x) { return st.units[x]; }).filter(function (u) { return u && u.alive; });
        var defU = defenders.map(function (x) { return st.units[x]; }).filter(function (u) { return u && u.alive; });
        atkU.sort(function (a, b) { var sa = d.units[a.uid].s, sb = d.units[b.uid].s; if (sa !== sb) return sa - sb; return a.uid < b.uid ? -1 : 1; });
        defU.sort(function (a, b) { var sa = d.units[a.uid].s, sb = d.units[b.uid].s; if (sa !== sb) return sa - sb; return a.uid < b.uid ? -1 : 1; });
        if (atkU.length) {
          var pickA = atkU[0];
          rep.effects.push('激战：攻方清除 ' + unitName(d, pickA.uid));
          eliminateUnit(st, pickA.uid, defenderKiller, 'EX');
        }
        if (defU.length && !st.result) {
          var pickD = defU[0];
          rep.effects.push('激战：守方清除 ' + unitName(d, pickD.uid));
          eliminateUnit(st, pickD.uid, st.activeSide, 'EX');
        }
      } else if (res.indexOf('DR') === 0) {
        var n = parseInt(res.slice(2), 10) || 1;
        for (var k = 0; k < defenders.length; k++) {
          var du = st.units[defenders[k]];
          if (!du || !du.alive) continue;
          var dres = retreatUnit(st, defenders[k], n, st.activeSide);
          rep.effects.push(unitName(d, defenders[k]) + (dres.ok ? (' 退却至 ' + dres.cell + ' 并混乱') : ' 无法退却被消灭'));
        }
        if (!st.result) {
          rep.pursuit = autoPursue(st, attackers, atk.defCell, res);
        }
      } else if (res === 'DE') {
        for (var l = 0; l < defenders.length; l++) {
          var dd = st.units[defenders[l]];
          if (!dd || !dd.alive) continue;
          rep.effects.push(unitName(d, defenders[l]) + ' 被消灭');
          eliminateUnit(st, defenders[l], st.activeSide, 'DE');
        }
        if (!st.result) {
          rep.pursuit = autoPursue(st, attackers, atk.defCell, res);
        }
      }
      reports.push(rep);
    }
    st.lastReport = reports;
    return { ok: true, reports: reports };
  }
  function dunkirkSupply(st) {
    var d = getData(st.game);
    var germanZoc = computeZOC(st, 'al');
    var germanCells = {};
    for (var uid in st.units) {
      var gu = st.units[uid];
      if (gu.alive && gu.side === 'de' && gu.cell) germanCells[gu.cell] = 1;
    }
    var edgeSet = {};
    var i;
    for (i = 0; i < d.southEdge.length; i++) edgeSet[d.southEdge[i]] = 1;
    for (i = 0; i < d.westEdge.length; i++) edgeSet[d.westEdge[i]] = 1;
    var portIdx = {};
    for (i = 0; i < d.ports.length; i++) portIdx[d.ports[i]] = i;
    var edgeSupplied = 0;
    var totalStrength = 0;
    var portCandidates = [];
    for (var id in st.units) {
      var u = st.units[id];
      if (!u.alive || u.side !== 'al' || !u.cell) continue;
      var str = d.units[id].s;
      totalStrength += str;
      var start = u.cell;
      var visited = {};
      var q = [start];
      visited[start] = 1;
      while (q.length) {
        var cur = q.shift();
        var c = d.cells[cur];
        if (!c) continue;
        for (var j = 0; j < c.n.length; j++) {
          var n = c.n[j];
          if (visited[n]) continue;
          if (!d.cells[n]) continue;
          if (germanCells[n]) continue;
          if (germanZoc[n]) continue;
          visited[n] = 1;
          q.push(n);
        }
      }
      var canEdge = false;
      for (var ec in visited) {
        if (edgeSet[ec] && (!germanZoc[ec] || ec === start) && !germanCells[ec]) {
          if (ec === start && germanZoc[ec]) continue;
          canEdge = true; break;
        }
      }
      if (canEdge) {
        edgeSupplied += str;
      } else {
        var reach = [];
        for (i = 0; i < d.ports.length; i++) {
          var p = d.ports[i];
          if (!visited[p]) continue;
          if (germanZoc[p]) continue;
          reach.push(i);
        }
        portCandidates.push({ uid: id, s: str, reach: reach });
      }
    }
    portCandidates.sort(function (a, b) { if (b.s !== a.s) return b.s - a.s; return a.uid < b.uid ? -1 : 1; });
    var caps = d.ports.map(function () { return 5; });
    var memo = {};
    function bestPort(idx, capsArr) {
      if (idx >= portCandidates.length) return 0;
      var key = idx + '|' + capsArr.join(',');
      if (memo[key] !== undefined) return memo[key];
      var cand = portCandidates[idx];
      var best = bestPort(idx + 1, capsArr);
      for (var r = 0; r < cand.reach.length; r++) {
        var pi = cand.reach[r];
        if (capsArr[pi] >= cand.s) {
          var nc = capsArr.slice();
          nc[pi] -= cand.s;
          var v = cand.s + bestPort(idx + 1, nc);
          if (v > best) best = v;
        }
      }
      memo[key] = best;
      return best;
    }
    var portSupplied = portCandidates.length ? bestPort(0, caps) : 0;
    var supplied = edgeSupplied + portSupplied;
    var cut = totalStrength - supplied;
    var deadAl = 0, deadDe = 0;
    for (i = 0; i < st.eliminated.length; i++) {
      if (st.eliminated[i].side === 'al') deadAl += st.eliminated[i].s;
      else if (st.eliminated[i].side === 'de') deadDe += st.eliminated[i].s;
    }
    var score = deadAl + cut - 2 * deadDe;
    return { score: score, deadAl: deadAl, deadDe: deadDe, cut: cut, supplied: supplied, totalStrength: totalStrength, edgeSupplied: edgeSupplied, portSupplied: portSupplied, portCandidates: portCandidates };
  }
  function compassSiteSupplied(st, site) {
    var d = getData(st.game);
    var itZoc = computeZOC(st, 'br');
    var brCells = {};
    var itCells = {};
    for (var uid in st.units) {
      var u = st.units[uid];
      if (!u.alive || !u.cell) continue;
      if (u.side === 'br') brCells[u.cell] = 1;
      if (u.side === 'it') itCells[u.cell] = 1;
    }
    function allowed(c) {
      if (itCells[c]) return false;
      if (itZoc[c] && !brCells[c]) return false;
      return true;
    }
    if (!d.cells[site]) return false;
    if (!allowed(site)) return false;
    var supplySet = {};
    for (var i = 0; i < d.brSupply.length; i++) supplySet[d.brSupply[i]] = 1;
    var visited = {};
    var q = [site];
    visited[site] = 1;
    while (q.length) {
      var cur = q.shift();
      if (supplySet[cur]) return true;
      var c = d.cells[cur];
      if (!c) continue;
      for (var j = 0; j < c.n.length; j++) {
        var n = c.n[j];
        if (visited[n]) continue;
        if (isCliff(d, cur, n)) continue;
        if (!d.cells[n]) continue;
        if (!allowed(n)) continue;
        visited[n] = 1;
        q.push(n);
      }
    }
    return false;
  }
  function finalScore(st) {
    var d = getData(st.game);
    if (st.game === 'dunkirk') {
      var sp = dunkirkSupply(st);
      var winner = sp.score >= 35 ? 'de' : 'al';
      return {
        winner: winner, scores: { de: sp.score, al: 0 },
        detail: { type: 'dunkirk', score: sp.score, deadAl: sp.deadAl, deadDe: sp.deadDe, cut: sp.cut, supplied: sp.supplied, totalStrength: sp.totalStrength },
        reason: '德军得分 ' + sp.score + '（歼灭盟军 ' + sp.deadAl + ' + 断补给 ' + sp.cut + ' − 2×德军损失 ' + sp.deadDe + '）' + (sp.score >= 35 ? ' ≥35，德军胜利' : ' <35，盟军胜利')
      };
    }
    if (st.game === 'kharkov') {
      var suCities = 0, deCities = 0;
      for (var cid in d.cities) {
        if (st.owner[cid] === 'su') suCities++;
        else if (st.owner[cid] === 'de') deCities++;
      }
      var su = st.vp.su + 2 * suCities;
      var de = st.vp.de + 2 * deCities;
      var winner = su > de ? 'su' : de > su ? 'de' : 'draw';
      return {
        winner: winner, scores: { su: su, de: de },
        detail: { type: 'kharkov', suVp: st.vp.su, deVp: st.vp.de, suCities: suCities, deCities: deCities },
        reason: '苏军 ' + su + 'VP（事件 ' + st.vp.su + ' + 都市 ' + suCities + '×2），德军 ' + de + 'VP（事件 ' + st.vp.de + ' + 都市 ' + deCities + '×2）' + (winner === 'draw' ? '，平手' : '，' + sideName(d, winner) + '胜利')
      };
    }
    if (st.game === 'compass') {
      var brPoints = 0;
      var owned = [];
      for (var vc in d.vp) {
        if (st.vpOwner[vc] === 'br' && compassSiteSupplied(st, vc)) {
          brPoints += d.vp[vc];
          owned.push(vc + ':' + d.vp[vc]);
        }
      }
      var deadBr = 0;
      for (var i = 0; i < st.eliminated.length; i++) if (st.eliminated[i].side === 'br') deadBr++;
      var itPoints = Math.floor(deadBr / 2);
      var winner = brPoints > itPoints ? 'br' : itPoints > brPoints ? 'it' : 'draw';
      return {
        winner: winner, scores: { br: brPoints, it: itPoints },
        detail: { type: 'compass', brSites: owned, deadBr: deadBr },
        reason: '英军据点得分 ' + brPoints + (owned.length ? '（' + owned.join('、') + '）' : '') + '，意军歼灭英军 ' + deadBr + ' 个单位得 ' + itPoints + ' 分' + (winner === 'draw' ? '，平手' : '，' + sideName(d, winner) + '胜利')
      };
    }
    if (st.game === 'alamein') {
      var w = st.result ? st.result.winner : 'cw';
      return { winner: w, scores: {}, detail: { type: 'alamein' }, reason: st.result ? st.result.reason : '英联邦军坚守成功' };
    }
    return { winner: 'draw', scores: {}, detail: {}, reason: '结束' };
  }
  function setResult(st, winner, reason, scores) {
    if (st.result) return;
    st.result = { winner: winner, reason: reason, scores: scores || {} };
    addLog(st, '【游戏结束】' + reason);
  }
  function endPhase(st) {
    var d = getData(st.game);
    if (st.result) return { ok: false, ended: true, reason: st.result.reason };
    if (st.game === 'compass' && st.phaseType === 'move' && st.activeSide === 'br' && st.turn === 1) {
      var app = {};
      for (var a = 0; a < d.appearance.length; a++) app[d.appearance[a]] = 1;
      var left = 0;
      for (var uid in st.units) {
        var u = st.units[uid];
        if (u.alive && u.side === 'br' && app[u.cell]) left++;
      }
      if (left > 0) return { ok: false, reason: '第1回合英军移动阶段结束时，仍有 ' + left + ' 个英军单位在出现区，必须全部离开' };
    }
    if (st.phaseType === 'combat' && st.attacks.length > 0 && !st.locked) {
      return { ok: false, reason: '尚有已宣言的攻击未结算，请先结算全部战斗' };
    }
    if (st.phaseType === 'combat') {
      for (var id in st.units) {
        var uu = st.units[id];
        if (uu.alive && uu.side === st.activeSide && uu.disorder) {
          uu.disorder = false;
          addLog(st, sideName(d, uu.side) + ' ' + unitName(d, id) + ' 恢复秩序');
        }
      }
      if (st.game === 'alamein' && st.activeSide === 'cw') {
        var goalSet = {};
        for (var g = 0; g < d.goals.length; g++) goalSet[d.goals[g]] = 1;
        var occupied = [];
        for (var uid2 in st.units) {
          var au = st.units[uid2];
          if (au.alive && au.side === 'axis' && goalSet[au.cell]) occupied.push(au.cell);
        }
        if (occupied.length) {
          setResult(st, 'axis', '轴心军占领目标格 ' + occupied.join('、') + '，轴心军获胜');
          return { ok: true, ended: true };
        }
        if (st.turn >= d.turns) {
          setResult(st, 'cw', '第' + d.turns + '回合结束，轴心军未达成目标，英联邦军获胜');
          return { ok: true, ended: true };
        }
      }
    }
    var phases = d.phases;
    var nextIdx = st.phaseIdx + 1;
    if (nextIdx >= phases.length) {
      if (st.turn >= d.turns) {
        var fs = finalScore(st);
        setResult(st, fs.winner, fs.reason, fs.scores);
        st.final = fs;
        return { ok: true, ended: true, final: fs };
      }
      st.turn++;
      st.phaseIdx = 0;
      if (st.game === 'kharkov') st.railAward = 0;
    } else {
      st.phaseIdx = nextIdx;
    }
    beginPhase(st);
    addLog(st, '第' + st.turn + '回合 · ' + sideName(d, st.activeSide) + ' · ' + phaseLabel(st.phaseType));
    return { ok: true };
  }
  var Engine = {
    createGame: createGame,
    reachable: reachable,
    applyMove: applyMove,
    canBreakthrough: canBreakthrough,
    breakthrough: breakthrough,
    validReinfCells: validReinfCells,
    placeReinforcement: placeReinforcement,
    availableReinforcements: availableReinforcements,
    previewBattle: previewBattle,
    declareAttack: declareAttack,
    clearAttacks: clearAttacks,
    resolveAttacks: resolveAttacks,
    endPhase: endPhase,
    finalScore: finalScore,
    computeZOC: computeZOC,
    maxMP: maxMP,
    aliveAt: aliveAt,
    edgeKey: edgeKey,
    hexDist: hexDist,
    dunkirkSupply: dunkirkSupply,
    compassSiteSupplied: compassSiteSupplied,
    rollDie: rollDie,
    claimData: function (gid) { return getData(gid); }
  };
  root.Engine = Engine;
  if (typeof module !== 'undefined' && module.exports) module.exports = Engine;
})(typeof window !== 'undefined' ? window : globalThis);