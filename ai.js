(function (root) {
  'use strict';
  var E = root.Engine || (typeof require === 'function' ? require('./engine.js') : null);
  function D(x) { return E.claimData(typeof x === 'string' ? x : x.game); }
  function aliveUnits(st, side) {
    var res = [];
    for (var uid in st.units) {
      var u = st.units[uid];
      if (u.alive && u.side === side) res.push(u);
    }
    return res;
  }
  function enemyUnits(st, side) {
    var res = [];
    var en = side === 'axis' ? 'cw' : side === 'cw' ? 'axis' : side === 'de' ? 'al' : side === 'al' ? 'de' : side === 'su' ? 'de' : side === 'it' ? 'br' : 'br';
    for (var uid in st.units) {
      var u = st.units[uid];
      if (u.alive && u.side === en) res.push(u);
    }
    return res;
  }
  function defBonus(st, side, cell) {
    var d = D(st);
    var t = d.cells[cell].t;
    if (st.game === 'alamein') {
      if (t === 'hill' || t === 'urban') return 1;
      if (d.forts && d.forts.indexOf(cell) >= 0 && side === 'cw') return 1;
      return 0;
    }
    if (st.game === 'dunkirk') return (d.cities.indexOf(cell) >= 0 || d.ports.indexOf(cell) >= 0) ? 1 : 0;
    if (st.game === 'kharkov') return (t === 'forest' || t === 'urban') ? 1 : 0;
    if (st.game === 'compass') return (t === 'hill' || (d.forts && d.forts.indexOf(cell) >= 0)) ? 1 : 0;
    return 0;
  }
  function addTarget(list, cell, w, scale) {
    if (!cell) return;
    list.push({ c: cell, w: w, s: scale || 10 });
  }
  function buildCtx(st) {
    var d = D(st.game);
    var side = st.activeSide;
    var ctx = { targets: [], zoc: E.computeZOC(st, side), enemies: enemyUnits(st, side), side: side, game: st.game, turn: st.turn };
    var T = ctx.targets, i;
    if (st.game === 'alamein') {
      for (i = 0; i < d.goals.length; i++) {
        var w = (d.goals[i] === '1109' || d.goals[i] === '1110') ? 62 : 54;
        addTarget(T, d.goals[i], w, 10);
      }
    } else if (st.game === 'dunkirk') {
      if (side === 'de') {
        for (i = 0; i < ctx.enemies.length; i++) addTarget(T, ctx.enemies[i].cell, 58, 10);
        for (i = 0; i < d.cities.length; i++) addTarget(T, d.cities[i], 30, 8);
        for (i = 0; i < d.ports.length; i++) addTarget(T, d.ports[i], 32, 8);
      } else {
        for (i = 0; i < d.southEdge.length; i++) addTarget(T, d.southEdge[i], 56, 10);
        for (i = 0; i < d.westEdge.length; i++) addTarget(T, d.westEdge[i], 56, 10);
        for (i = 0; i < d.ports.length; i++) addTarget(T, d.ports[i], 48, 10);
        for (i = 0; i < d.cities.length; i++) addTarget(T, d.cities[i], 36, 9);
      }
    } else if (st.game === 'kharkov') {
      if (side === 'su') {
        for (var cid in d.cities) {
          var w2 = (cid === '0734' || cid === '1833') ? 84 : 58;
          addTarget(T, cid, w2, 9);
        }
        for (i = 0; i < d.targets.orange.length; i++) addTarget(T, d.targets.orange[i], 45, 9);
        for (i = 0; i < d.targets.yellow.length; i++) addTarget(T, d.targets.yellow[i], 30, 9);
      } else {
        for (var cid2 in d.cities) {
          var w3 = (cid2 === '0734' || cid2 === '1833') ? 74 : 58;
          addTarget(T, cid2, w3, 9);
        }
        for (i = 0; i < ctx.enemies.length; i++) addTarget(T, ctx.enemies[i].cell, 52, 9);
      }
    } else if (st.game === 'compass') {
      if (side === 'br') {
        for (var vc in d.vp) addTarget(T, vc, d.vp[vc] >= 2 ? 72 : 54, 10);
      } else {
        for (var vc2 in d.vp) addTarget(T, vc2, 60, 9);
        for (i = 0; i < d.forts.length; i++) addTarget(T, d.forts[i], 40, 8);
        for (i = 0; i < d.hills.length; i++) addTarget(T, d.hills[i], 30, 8);
        for (i = 0; i < ctx.enemies.length; i++) addTarget(T, ctx.enemies[i].cell, 46, 8);
      }
    }
    return ctx;
  }
  function adjacentEnemyCount(st, cell, ctx) {
    var d = D(st.game);
    var c = d.cells[cell];
    if (!c) return 0;
    var cnt = 0;
    for (var i = 0; i < ctx.enemies.length; i++) {
      var ec = ctx.enemies[i].cell;
      if (c.n.indexOf(ec) >= 0) {
        if (st.game === 'compass' && d.cliffs && d.cliffs.indexOf(E.edgeKey(cell, ec)) >= 0) continue;
        cnt++;
      }
    }
    return cnt;
  }
  function scoreCell(st, u, cell, ctx) {
    var d = D(st.game);
    var side = u.side;
    var best = -1e9;
    for (var i = 0; i < ctx.targets.length; i++) {
      var t = ctx.targets[i];
      var dist = E.hexDist(d, cell, t.c);
      var v = t.w - dist * t.s;
      if (v > best) best = v;
    }
    if (best < -1e8) best = 0;
    var db = defBonus(st, side, cell);
    var occOthers = E.aliveAt(st, cell, side).filter(function (x) { return x.uid !== u.uid; }).length;
    var score = best + db * (side === 'al' || side === 'cw' ? 8 : side === 'de' || side === 'it' ? 6 : 4) - occOthers * 0.8;
    var adj = adjacentEnemyCount(st, cell, ctx);
    var z = !!ctx.zoc[cell];
    if (st.game === 'alamein') {
      if (side === 'axis') { score += adj * 2; if (z) score -= 1.5; }
      else { if (z) score -= 5; score -= adj * 1; }
    } else if (st.game === 'dunkirk') {
      if (side === 'de') { score += adj * 6; score -= z ? 0 : 0; }
      else { score -= adj * 6; if (z) score -= 10; }
    } else if (st.game === 'kharkov') {
      if (side === 'su') { score += adj * 2; if (z) score -= 1; }
      else { score += adj * 4; if (z) score -= 1; }
    } else if (st.game === 'compass') {
      if (side === 'br') {
        if (d.appearance.indexOf(cell) >= 0) score -= 100000;
        score += adj * 2;
        if (z) score -= 4;
      } else {
        if (d.appearance.indexOf(cell) >= 0) score -= 100000;
        score += adj * 3;
        if (z) score -= 1;
      }
    }
    if (st.game === 'dunkirk' && side === 'al') {
      if (d.southEdge.indexOf(cell) >= 0 || d.westEdge.indexOf(cell) >= 0) score += 6;
    }
    if (st.game === 'compass' && side === 'br' && st.turn === 1 && d.appearance.indexOf(cell) >= 0) score -= 100000;
    return score;
  }
  function placeAI(st) {
    var d = D(st.game);
    var guard = 0;
    while (guard++ < 80) {
      var avail = E.availableReinforcements(st);
      if (!avail.length) break;
      var ctx = buildCtx(st);
      var bestUid = null, bestCell = null, bestScore = -1e18;
      for (var i = 0; i < avail.length; i++) {
        var uid = avail[i];
        var cells = E.validReinfCells(st, uid);
        if (!cells.length) continue;
        var u = st.units[uid];
        for (var j = 0; j < cells.length; j++) {
          var sc = scoreCell(st, u, cells[j], ctx);
          if (st.game === 'dunkirk') {
            var nd = 99;
            for (var k = 0; k < ctx.enemies.length; k++) {
              var dd = E.hexDist(d, cells[j], ctx.enemies[k].cell);
              if (dd < nd) nd = dd;
            }
            sc += Math.min(nd, 10) * 3;
            if (ctx.zoc[cells[j]]) sc -= 20;
          }
          if (sc > bestScore) { bestScore = sc; bestUid = uid; bestCell = cells[j]; }
        }
      }
      if (!bestUid) break;
      var pr = E.placeReinforcement(st, bestUid, bestCell);
      if (!pr.ok) break;
    }
  }
  function canBreak(st, uid) {
    if (st.game !== 'alamein' || st.activeSide !== 'cw') return false;
    return E.canBreakthrough(st, uid);
  }
  function runMove(st) {
    var d = D(st.game);
    var side = st.activeSide;
    if (st.game === 'alamein' && side === 'cw') {
      var cwList = aliveUnits(st, 'cw');
      for (var q = 0; q < cwList.length; q++) {
        if (E.canBreakthrough(st, cwList[q].uid)) {
          E.breakthrough(st, cwList[q].uid);
          return;
        }
      }
    }
    var ctx = buildCtx(st);
    var list = aliveUnits(st, side);
    if (st.game === 'compass' && side === 'br' && st.turn === 1) {
      var app = {};
      for (var a = 0; a < d.appearance.length; a++) app[d.appearance[a]] = 1;
      list.sort(function (x, y) {
        var ax = app[x.cell] ? 0 : 1, ay = app[y.cell] ? 0 : 1;
        if (ax !== ay) return ax - ay;
        var mx = d.units[x.uid].m, my = d.units[y.uid].m;
        return mx - my;
      });
    } else {
      list.sort(function (x, y) {
        var mx = d.units[x.uid].m, my = d.units[y.uid].m;
        if (my !== mx) return my - mx;
        return x.uid < y.uid ? -1 : 1;
      });
    }
    for (var i = 0; i < list.length; i++) {
      if (st.result) break;
      var u = list[i];
      if (!u.alive || u.disorder || u.moved || u.mpLeft <= 0 || u.noMoveTurn === st.turn) continue;
      var r = E.reachable(st, u.uid);
      var keys = Object.keys(r);
      if (!keys.length) continue;
      var stay = scoreCell(st, u, u.cell, ctx);
      if (st.game === 'compass' && side === 'br' && st.turn === 1 && d.appearance.indexOf(u.cell) >= 0) stay = -1e9;
      var bestCell = null, bestScore = stay;
      for (var k = 0; k < keys.length; k++) {
        var cid = keys[k];
        var sc = scoreCell(st, u, cid, ctx);
        if (sc > bestScore + 0.001) { bestScore = sc; bestCell = cid; }
      }
      if (bestCell) {
        E.applyMove(st, u.uid, bestCell);
        if (st.result) break;
        if (st.game === 'alamein' && side === 'cw' && E.canBreakthrough(st, u.uid)) {
          E.breakthrough(st, u.uid);
          return;
        }
      }
    }
  }
  function evalPreview(st, pv) {
    var d = D(st.game);
    var col = pv.col;
    var total = 0;
    var atkMin = 99, defMin = 99;
    for (var i = 0; i < pv.attackers.length; i++) {
      var s = d.units[pv.attackers[i]].s;
      if (s < atkMin) atkMin = s;
    }
    for (var j = 0; j < pv.defenders.length; j++) {
      var s2 = d.units[pv.defenders[j]].s;
      if (s2 < defMin) defMin = s2;
    }
    for (var row = 0; row < 6; row++) {
      var res = d.crt[row][col];
      if (res === 'AE') total -= 12;
      else if (res === 'AR') total -= 5;
      else if (res === 'C') total += 0;
      else if (res === 'EX') total += 0.5 + (defMin - atkMin) * 1.2;
      else if (res === 'DR1') total += 3.5;
      else if (res === 'DR2') total += 5.5;
      else if (res === 'DR3') total += 7.5;
      else if (res === 'DR4') total += 9.5;
      else if (res === 'DE') total += 12;
    }
    return total / 6;
  }
  function runCombat(st) {
    var d = D(st.game);
    var side = st.activeSide;
    var guard = 0;
    while (guard++ < 60 && !st.locked && !st.result) {
      var targets = {};
      var units = aliveUnits(st, side);
      for (var i = 0; i < units.length; i++) {
        var u = units[i];
        if (u.disorder || u.attacked || !u.cell) continue;
        var c = d.cells[u.cell];
        if (!c) continue;
        for (var j = 0; j < c.n.length; j++) {
          var n = c.n[j];
          if (st.game === 'compass' && d.cliffs && d.cliffs.indexOf(E.edgeKey(u.cell, n)) >= 0) continue;
          var ens = E.aliveAt(st, n).filter(function (x) { return x.side !== side; });
          if (ens.length) targets[n] = 1;
        }
      }
      var tkeys = Object.keys(targets);
      if (!tkeys.length) break;
      var best = null;
      for (var t = 0; t < tkeys.length; t++) {
        var defCell = tkeys[t];
        var atk = [];
        for (var a = 0; a < units.length; a++) {
          var au = units[a];
          if (!au.alive || au.disorder || au.attacked || !au.cell) continue;
          var ca = d.cells[au.cell];
          if (!ca || ca.n.indexOf(defCell) < 0) continue;
          if (st.game === 'compass' && d.cliffs && d.cliffs.indexOf(E.edgeKey(au.cell, defCell)) >= 0) continue;
          atk.push(au.uid);
        }
        if (!atk.length) continue;
        var pv = E.previewBattle(st, atk, defCell);
        if (!pv.ok) continue;
        var val = evalPreview(st, pv);
        if (val > 0.35 && (!best || val > best.val)) best = { defCell: defCell, atk: atk, val: val };
      }
      if (!best) break;
      var dr = E.declareAttack(st, best.atk, best.defCell);
      if (!dr.ok) break;
    }
    if (st.attacks.length && !st.locked && !st.result) {
      E.resolveAttacks(st);
    }
  }
  function runPhase(st) {
    if (!st || st.result) return;
    if (st.phaseType === 'reinf') {
      placeAI(st);
      return;
    }
    if (st.phaseType === 'move') {
      if (st.game === 'dunkirk' && st.activeSide === 'al') placeAI(st);
      runMove(st);
      return;
    }
    if (st.phaseType === 'combat') {
      runCombat(st);
      return;
    }
  }
  var AI = { runPhase: runPhase, placeReinforcements: placeAI, runMove: runMove, runCombat: runCombat, scoreCell: scoreCell };
  root.AI = AI;
  if (typeof module !== 'undefined' && module.exports) module.exports = AI;
})(typeof window !== 'undefined' ? window : globalThis);