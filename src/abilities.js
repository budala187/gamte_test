/*
 * abilities.js — champion effects.
 *
 * A champion fires automatically the moment it touches a block of its own
 * region (see Board.championHasContact). There is no clicking. A champion
 * that never meets its region simply settles and stays there.
 *
 * Each ability returns:
 *   {
 *     destroy:   [indices]  the occupied blocks it actually removes
 *     footprint: [indices]  every in-bounds cell the effect covered, whether a
 *                           block was standing there or not
 *     bonus:     number     optional flat score bonus
 *   }
 *
 * The footprint is what makes the effect checkable. "Darius destroyed 6
 * blocks" tells you nothing on its own; "Darius covered 9 cells of which 6
 * held blocks, and removed 6" tells you whether the shape is right. It is
 * derived from the same pass that picks the blocks, so the two can never
 * drift apart.
 *
 * Adding a champion = an entry in config.js + one function here.
 */
(function (LOL) {
  'use strict';

  const C = LOL.CONFIG;

  /*
   * Walk a set of candidate cells once, splitting them into the shape and the
   * blocks standing in it.
   */
  function sweep(board, cells) {
    const footprint = [];
    const destroy = [];
    for (let i = 0; i < cells.length; i++) {
      const x = cells[i][0], y = cells[i][1];
      if (!board.inside(x, y)) continue;
      const index = board.idx(x, y);
      footprint.push(index);
      if (board.get(x, y)) destroy.push(index);
    }
    return { footprint: footprint, destroy: destroy };
  }

  /* Every cell on the board, as [x, y] pairs, filtered by a predicate. */
  function allCells(board, predicate) {
    const out = [];
    for (let y = 0; y < board.rows; y++) {
      for (let x = 0; x < board.cols; x++) {
        if (!predicate || predicate(x, y)) out.push([x, y]);
      }
    }
    return out;
  }

  /* The 2x2 / 3x3 patch anchored at a top-left corner. */
  function patch(ox, oy, size) {
    const cells = [];
    for (let dy = 0; dy < size; dy++) {
      for (let dx = 0; dx < size; dx++) cells.push([ox + dx, oy + dy]);
    }
    return cells;
  }

  /*
   * Pick `want` patch anchors, preferring ones that do not overlap. Two
   * shrooms landing on the same blocks would destroy fewer than two shrooms
   * should, which reads as the champion misfiring.
   */
  function spreadAnchors(anchors, want, size) {
    shuffle(anchors);
    const chosen = [];
    const taken = {};

    for (let i = 0; i < anchors.length && chosen.length < want; i++) {
      const a = anchors[i];
      let clashes = false;
      for (let dy = 0; dy < size && !clashes; dy++) {
        for (let dx = 0; dx < size; dx++) {
          if (taken[(a[0] + dx) + ',' + (a[1] + dy)]) { clashes = true; break; }
        }
      }
      if (clashes) continue;
      chosen.push(a);
      for (let dy = 0; dy < size; dy++) {
        for (let dx = 0; dx < size; dx++) taken[(a[0] + dx) + ',' + (a[1] + dy)] = true;
      }
    }

    /* Not enough room to keep them apart — overlap rather than drop a shroom. */
    for (let i = 0; i < anchors.length && chosen.length < want; i++) {
      if (chosen.indexOf(anchors[i]) === -1) chosen.push(anchors[i]);
    }
    return chosen;
  }

  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  const ABILITIES = {

    /* Darius — Noxian Guillotine: straight down. */
    column_below: function (board, x, y) {
      const cells = [];
      for (let yy = y + 1; yy < board.rows; yy++) cells.push([x, yy]);
      return sweep(board, cells);
    },

    /* Kayle — Divine Judgment: a filled circle centred on her. */
    circle: function (board, x, y) {
      const r2 = C.KAYLE_RADIUS * C.KAYLE_RADIUS;
      return sweep(board, allCells(board, function (xx, yy) {
        const dx = xx - x, dy = yy - y;
        return dx * dx + dy * dy <= r2;
      }));
    },

    /* Gwen — Snip Snip!: a cone widening downward from her. */
    cone: function (board, x, y) {
      const cells = [];
      for (let d = 1; d <= C.GWEN_CONE_DEPTH; d++) {
        const yy = y + d;
        if (yy >= board.rows) break;
        for (let dx = -d; dx <= d; dx++) cells.push([x + dx, yy]);
      }
      return sweep(board, cells);
    },

    /* Ahri — Orb of Deception: her whole row. */
    full_row: function (board, x, y) {
      const cells = [];
      for (let xx = 0; xx < board.cols; xx++) cells.push([xx, y]);
      return sweep(board, cells);
    },

    /* Sivir — Boomerang Blade: every block of her own region, board-wide.
       Region is a property of a block, so the footprint here is only the
       blocks themselves — there is no shape to miss. */
    region_nuke: function (board, x, y) {
      const self = board.get(x, y);
      if (!self) return { destroy: [], footprint: [] };
      return sweep(board, allCells(board, function (xx, yy) {
        const cell = board.get(xx, yy);
        return !!cell && cell.region === self.region;
      }));
    },

    /* Twitch — Spray and Pray: a burst at random occupied blocks. Shots are
       aimed at blocks, so they never miss. */
    random_shots: function (board, x, y) {
      const own = board.idx(x, y);
      const targets = allCells(board, function (xx, yy) {
        return !!board.get(xx, yy) && board.idx(xx, yy) !== own;
      });
      shuffle(targets);
      return sweep(board, targets.slice(0, C.TWITCH_SHOTS));
    },

    /* Kai'Sa — Icathian Rain: the 3x3 around her. */
    blast_3x3: function (board, x, y) {
      return sweep(board, patch(x - 1, y - 1, 3));
    },

    /*
     * Sejuani — Glacial Prison: a random 3x3 patch that actually holds
     * blocks. Anchored so the full 3x3 fits on the board rather than being
     * clipped at an edge, which would make edge hits quietly weaker.
     */
    random_blast: function (board, x, y) {
      const own = board.inside(x, y) ? board.idx(x, y) : undefined;
      const anchors = [];
      for (let oy = 0; oy <= board.rows - 3; oy++) {
        for (let ox = 0; ox <= board.cols - 3; ox++) {
          if (patchCount(board, ox, oy, 3, own) > 0) anchors.push([ox, oy]);
        }
      }
      if (!anchors.length) return { destroy: [], footprint: [] };

      let cells = [];
      spreadAnchors(anchors, Math.max(1, C.SEJUANI_BLASTS), 3).forEach(function (a) {
        cells = cells.concat(patch(a[0], a[1], 3));
      });
      return sweep(board, dedupe(cells));
    },

    /* Pyke — Death from Below: an X through both diagonals, full length. */
    cross_x: function (board, x, y) {
      const cells = [];
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (d) {
        let xx = x + d[0], yy = y + d[1];
        while (board.inside(xx, yy)) {
          cells.push([xx, yy]);
          xx += d[0];
          yy += d[1];
        }
      });
      return sweep(board, cells);
    },

    /*
     * Teemo — Noxious Trap: shrooms land on 2x2 patches that hold blocks.
     * Picking anywhere at random meant most shrooms exploded over empty air
     * and did nothing, which read as the champion being broken.
     */
    shrooms: function (board, x, y) {
      const own = board.inside(x, y) ? board.idx(x, y) : undefined;
      const anchors = [];
      for (let oy = 0; oy <= board.rows - 2; oy++) {
        for (let ox = 0; ox <= board.cols - 2; ox++) {
          if (patchCount(board, ox, oy, 2, own) >= C.TEEMO_MIN_BLOCKS) anchors.push([ox, oy]);
        }
      }
      if (!anchors.length) return { destroy: [], footprint: [] };

      let cells = [];
      spreadAnchors(anchors, C.TEEMO_SHROOMS, 2).forEach(function (a) {
        cells = cells.concat(patch(a[0], a[1], 2));
      });
      return sweep(board, dedupe(cells));
    },

    /* Qiyana — Supreme Display of Talent: the whole border of the playfield.
       Not a ring around her: the outermost column on each side and the top and
       bottom row, wherever she happens to be standing. */
    board_edge: function (board) {
      return sweep(board, allCells(board, function (xx, yy) {
        return xx === 0 || xx === board.cols - 1 ||
               yy === 0 || yy === board.rows - 1;
      }));
    },

    /* Aurelion Sol — Falling Star: the board, plus a large flat bonus. */
    supernova: function (board) {
      const out = sweep(board, allCells(board));
      out.bonus = C.AURELION_BONUS;
      return out;
    },

    /*
     * Caitlyn — Ace in the Hole: destroys every champion block on the board
     * and sets off each of their abilities.
     *
     * The other champions' effects are all evaluated against the board as it
     * stands right now, before anything is removed. Resolving them one at a
     * time instead would let the first blast delete the champions queued
     * behind it, so most of the chain would silently do nothing.
     */
    detonate_champions: function (board, x, y) {
      const own = board.idx(x, y);
      const hits = {};
      const covered = {};
      const fired = [];
      let bonus = 0;

      board.champions().forEach(function (c) {
        const index = board.idx(c.x, c.y);
        hits[index] = true;               // the champion block itself goes
        covered[index] = true;
        if (index === own) return;        // Caitlyn does not re-trigger herself

        const champ = LOL.CHAMPIONS[c.key];
        const fn = champ && ABILITIES[champ.ability];
        if (!fn || champ.ability === 'detonate_champions') return;

        const result = fn(board, c.x, c.y) || {};
        (result.destroy || []).forEach(function (i) { hits[i] = true; });
        (result.footprint || []).forEach(function (i) { covered[i] = true; });
        bonus += result.bonus || 0;
        fired.push(champ.name);
      });

      return {
        destroy: Object.keys(hits).map(Number),
        footprint: Object.keys(covered).map(Number),
        bonus: bonus,
        chained: fired
      };
    }
  };

  /*
   * How many blocks stand in the square patch anchored at (ox, oy),
   * NOT counting `exclude`.
   *
   * The champion's own cell has to be excluded when judging whether a patch is
   * worth landing on. Counting it made a patch containing nothing but the
   * champion look occupied, so the effect could pick it and then destroy
   * nothing but itself — exactly the "destroys nothing" case this is meant to
   * rule out.
   */
  function patchCount(board, ox, oy, size, exclude) {
    let n = 0;
    for (let dy = 0; dy < size; dy++) {
      for (let dx = 0; dx < size; dx++) {
        const x = ox + dx, y = oy + dy;
        if (!board.inside(x, y)) continue;
        if (exclude !== undefined && board.idx(x, y) === exclude) continue;
        if (board.get(x, y)) n++;
      }
    }
    return n;
  }

  function dedupe(cells) {
    const seen = {};
    const out = [];
    cells.forEach(function (c) {
      const key = c[0] + ',' + c[1];
      if (!seen[key]) { seen[key] = true; out.push(c); }
    });
    return out;
  }

  /*
   * Fire the champion sitting at (x, y). Returns null if there isn't one, or
   * { champ, destroy, footprint, bonus, chained } describing what happened.
   */
  function trigger(board, x, y) {
    const cell = board.get(x, y);
    if (!cell || !cell.champ) return null;

    const champ = LOL.CHAMPIONS[cell.champ];
    const fn = champ && ABILITIES[champ.ability];
    if (!fn) return null;

    const result = fn(board, x, y) || {};
    const destroy = result.destroy || [];
    const footprint = (result.footprint || []).slice();
    const own = board.idx(x, y);

    /* The champion always spends itself, whichever shape it drew. */
    if (destroy.indexOf(own) === -1) destroy.push(own);
    if (footprint.indexOf(own) === -1) footprint.push(own);

    return {
      champ: champ,
      key: cell.champ,
      at: { x: x, y: y },
      destroy: destroy,
      footprint: footprint,
      bonus: result.bonus || 0,
      chained: result.chained || []
    };
  }

  LOL.Abilities = { table: ABILITIES, trigger: trigger };

})(window.LOL);
