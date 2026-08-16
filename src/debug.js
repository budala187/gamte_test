/*
 * debug.js — a running commentary in the browser console.
 *
 * Off by default. Turn it on any of these ways:
 *
 *   add ?debug to the url            http://localhost:8000/?debug
 *   LOL.Debug.enable()               from the console, sticks across reloads
 *   LOL.Debug.disable()
 *
 * The point is checking champions: every ability logs the shape it covered,
 * how much of that shape held blocks, and how many it actually removed. If a
 * champion looks broken, those three numbers say whether the shape is wrong
 * or whether it simply landed on empty board.
 *
 *   ABILITY  Darius (4,3) Noxian Guillotine
 *     shape      16 cells   covered by the effect
 *     occupied    6 cells   blocks standing in it
 *     destroyed   7 cells   6 in shape + the champion itself
 *     ok
 */
(function (LOL) {
  'use strict';

  const KEY = 'lot.debug';

  function query() {
    try {
      return /(^|[?&])debug(=1|=true)?($|&)/.test(window.location.search);
    } catch (err) {
      return false;
    }
  }

  function stored() {
    try { return window.localStorage.getItem(KEY) === '1'; } catch (err) { return false; }
  }

  let on = query() || stored();

  function enable() {
    on = true;
    try { window.localStorage.setItem(KEY, '1'); } catch (err) {}
    console.log('%c[debug] on', 'color:#7fd4c1');
    return true;
  }

  function disable() {
    on = false;
    try { window.localStorage.removeItem(KEY); } catch (err) {}
    console.log('%c[debug] off', 'color:#8492a8');
    return false;
  }

  function enabled() { return on; }

  const GOLD = 'color:#e0b64c';
  const DIM = 'color:#8492a8';
  const BAD = 'color:#d1554f;font-weight:bold';
  const OK = 'color:#7fd4c1';

  function coords(indices, cols) {
    return indices.map(function (i) {
      return '(' + (i % cols) + ',' + Math.floor(i / cols) + ')';
    });
  }

  /*
   * One ability firing. `result` is what Abilities.trigger returned, captured
   * BEFORE the board is modified — the counts mean nothing afterwards.
   */
  function ability(result, board, context) {
    if (!on || !result) return;
    const cols = board.cols;

    const footprint = result.footprint || [];
    const destroy = result.destroy || [];
    const own = board.idx(result.at.x, result.at.y);

    /* How much of the shape held a block, excluding the champion's own cell
       so the numbers line up with what you can see on the board. */
    let occupied = 0;
    footprint.forEach(function (i) {
      if (i === own) return;
      const x = i % cols, y = Math.floor(i / cols);
      if (board.get(x, y)) occupied++;
    });

    const removedOthers = destroy.filter(function (i) { return i !== own; }).length;
    const mismatch = removedOthers !== occupied;

    /* The collapsed header carries the verdict, so a scroll through the log
       reads at a glance and only a suspect line needs expanding. */
    const verdict = mismatch ? 'MISMATCH' : (occupied === 0 ? 'hit nothing' : 'ok');
    console.groupCollapsed(
      '%cABILITY%c %s %c(%d,%d) %s%c — shape %d, occupied %d, destroyed %d %c%s',
      GOLD, 'color:inherit;font-weight:bold', result.champ.name,
      DIM, result.at.x, result.at.y, result.champ.abilityName,
      'color:inherit', footprint.length, occupied, destroy.length,
      mismatch ? BAD : (occupied === 0 ? BAD : OK), verdict);

    console.log('%cshape     %c%d cells%c  covered by the effect',
      DIM, 'color:inherit', footprint.length, DIM);
    console.log('%coccupied  %c%d cells%c  blocks standing in it',
      DIM, 'color:inherit', occupied, DIM);
    console.log('%cdestroyed %c%d cells%c  %d in shape + the champion itself',
      DIM, 'color:inherit', destroy.length, DIM, removedOthers);

    if (mismatch) {
      console.log('%cMISMATCH — %d blocks stood in the shape but %d were removed',
        BAD, occupied, removedOthers);
    } else if (occupied === 0) {
      console.log('%cthe shape landed on empty board — nothing to destroy', BAD);
    } else {
      console.log('%cok', OK);
    }

    if (result.chained && result.chained.length) {
      console.log('%cchained   %c%s', DIM, 'color:inherit', result.chained.join(', '));
    }
    if (result.bonus) {
      console.log('%cbonus     %c%d points', DIM, 'color:inherit', result.bonus);
    }
    if (context && context.gold !== undefined) {
      console.log('%cgold      %c+%d', DIM, 'color:inherit', context.gold);
    }

    console.log('%cshape cells   %c%s', DIM, 'color:inherit',
      coords(footprint, cols).join(' '));
    console.log('%cdestroyed     %c%s', DIM, 'color:inherit',
      coords(destroy, cols).join(' '));
    console.groupEnd();
  }

  /* A batch of rows clearing. */
  function rows(cleared, info) {
    if (!on) return;
    const pure = cleared.filter(function (r) { return r.region; });
    console.log('%cROWS%c %d cleared (%s)%c  %s%s',
      GOLD, 'color:inherit', cleared.length,
      cleared.map(function (r) { return 'y' + r.y + (r.region ? ':' + r.region : ''); }).join(' '),
      DIM,
      pure.length ? pure.length + ' pure ' : 'none pure ',
      info ? '· +' + info.score + ' pts · +' + info.gold + ' gold · chain ' + info.chain : '');
  }

  function lock(piece, board) {
    if (!on) return;
    const champ = piece.cells[0] && piece.cells[0][0] && piece.cells[0][0].champ;
    let region = null;
    piece.cells.forEach(function (row) {
      row.forEach(function (c) { if (c && !region) region = c.region; });
    });
    console.log('%cLOCK%c %s %s at (%d,%d)%c  board holds %d blocks',
      DIM, 'color:inherit',
      champ ? 'champion ' + LOL.CHAMPIONS[champ].name : piece.kind,
      region ? '[' + region + ']' : '',
      piece.x, piece.y, DIM,
      board.grid.filter(Boolean).length);
  }

  function champIdle(board) {
    if (!on) return;
    const idle = board.champions().filter(function (c) {
      return !board.championHasContact(c.x, c.y);
    });
    if (!idle.length) return;
    console.log('%cWAITING%c %s', DIM, 'color:inherit',
      idle.map(function (c) {
        return LOL.CHAMPIONS[c.key].name + '(' + c.x + ',' + c.y + ') needs ' +
               LOL.CHAMPIONS[c.key].region;
      }).join(', '));
  }

  function level(from, to, regions) {
    if (!on) return;
    console.log('%cLEVEL%c %d -> %d%c  regions in play: %s',
      GOLD, 'color:inherit', from, to, DIM, regions.join(', '));
  }

  function gameOver(state) {
    if (!on) return;
    console.log('%cGAME OVER%c score %d · level %d · %d rows (%d pure) · %d gold',
      BAD, 'color:inherit', state.score, state.level,
      state.rowsCleared, state.pureRows, state.gold);
  }

  /*
   * Fire a champion on demand, for testing a single ability without waiting
   * for one to spawn:  LOL.Debug.cast('teemo')
   */
  function cast(championKey, x, y) {
    const game = LOL.game;
    if (!game || !game.state) { console.warn('[debug] no game running'); return null; }
    const champ = LOL.CHAMPIONS[championKey];
    if (!champ) {
      console.warn('[debug] unknown champion. try one of: ' + LOL.CHAMPION_KEYS.join(', '));
      return null;
    }
    const board = game.state.board;
    const px = x === undefined ? Math.floor(board.cols / 2) : x;
    const py = y === undefined ? Math.floor(board.rows / 2) : y;

    board.set(px, py, { region: champ.region, champ: championKey });
    const result = LOL.Abilities.trigger(board, px, py);
    const wasOn = on;
    on = true;
    ability(result, board, null);
    on = wasOn;
    return result;
  }

  LOL.Debug = {
    enable: enable,
    disable: disable,
    enabled: enabled,
    ability: ability,
    rows: rows,
    lock: lock,
    champIdle: champIdle,
    level: level,
    gameOver: gameOver,
    cast: cast
  };

  if (on) {
    console.log('%c[debug] on — LOL.Debug.disable() to stop, LOL.Debug.cast(\'teemo\') to test one',
      'color:#7fd4c1');
  }

})(window.LOL);
