// Faster drop-in for makefun-diff 1.0.0: run(input) returns exactly the patch
// makefun-diff returns for { old, new }, computed with the same edit-script
// rule (common prefix, then common suffix, then Myers's greedy furthest-
// reaching search preferring a deletion on a tie) but with integer line ids,
// typed-array frontiers written straight into a flat trace, and patch output
// built from slices of the original texts. The trace buffer is scratch: every
// row the backtrack reads is written by the same call before it is read, so
// no answer or input-derived result carries from one case to the next.

const CONTEXT = 3;

/** Line spans of a text: starts[i]..ends[i] is line i, cut after every "\n". */
function spans(text) {
  const starts = [];
  const ends = [];
  const len = text.length;
  let pos = 0;
  while (pos < len) {
    const nl = text.indexOf('\n', pos);
    if (nl < 0) {
      starts.push(pos);
      ends.push(len);
      break;
    }
    starts.push(pos);
    ends.push(nl + 1);
    pos = nl + 1;
  }
  return { starts: Int32Array.from(starts), ends: Int32Array.from(ends), count: starts.length };
}

/**
 * Integer ids for the lines of both texts: two lines share an id exactly when
 * they are the same code units (newline or its absence included, since the
 * span carries it). A linear-probe table over span hashes; representatives
 * are compared code unit by code unit, so a hash collision never merges
 * different lines.
 */
function lineIds(oldText, oldSpans, newText, newSpans) {
  const total = oldSpans.count + newSpans.count;
  let size = 1024;
  while (size < total * 2) size <<= 1;
  const mask = size - 1;
  const table = new Int32Array(size).fill(-1);
  const repText = []; // 0 = old text, 1 = new text
  const repStart = [];
  const repLen = [];
  const repHash = [];
  let nextId = 0;

  const idsFor = (text, sp, which) => {
    const ids = new Int32Array(sp.count);
    const { starts, ends } = sp;
    for (let i = 0; i < sp.count; i++) {
      const s = starts[i];
      const e = ends[i];
      const len = e - s;
      let h = (0x811c9dc5 ^ len) | 0;
      for (let j = s; j < e; j++) {
        h ^= text.charCodeAt(j);
        h = Math.imul(h, 0x01000193);
      }
      h ^= h >>> 13;
      h = Math.imul(h, 0x5bd1e995);
      h ^= h >>> 15;
      let slot = h & mask;
      let id = table[slot];
      while (id >= 0) {
        if (repHash[id] === h && repLen[id] === len) {
          const rt = repText[id] === 0 ? oldText : newText;
          const rs = repStart[id];
          let same = true;
          for (let j = 0; j < len; j++) {
            if (rt.charCodeAt(rs + j) !== text.charCodeAt(s + j)) {
              same = false;
              break;
            }
          }
          if (same) break;
        }
        slot = (slot + 1) & mask;
        id = table[slot];
      }
      if (id < 0) {
        id = nextId++;
        table[slot] = id;
        repText.push(which);
        repStart.push(s);
        repLen.push(len);
        repHash.push(h);
      }
      ids[i] = id;
    }
    return ids;
  };

  const a = idsFor(oldText, oldSpans, 0);
  const b = idsFor(newText, newSpans, 1);
  return { a, b };
}

// Scratch trace for the Myers frontiers, grown on demand. Row d (the
// furthest points of d-edit paths, one per diagonal k = -d, -d+2, ..., d)
// sits at offset d*(d+1)/2, index j for k = -d+2j.
let trace = new Int32Array(1 << 16);

/**
 * The edit script of a into b (integer line ids) as segments
 * [kind, count, kind, count, ...] with kind 0 keep, 1 delete, 2 insert:
 * Myers's greedy search keeping, on each diagonal, the furthest point into
 * a; a deletion wins a tie against an insertion; no move past either end;
 * every run of equal lines followed as far as it goes. The script is read
 * back from the trace with the same tie rule.
 */
function editSegments(a, b) {
  const na = a.length;
  const nb = b.length;
  const targetK = na - nb;
  let x = 0;
  while (x < na && x < nb && a[x] === b[x]) x++;
  trace[0] = x;
  let foundD = x === na && x === nb ? 0 : -1;

  for (let d = 1; foundD < 0; d++) {
    const base = (d * (d + 1)) / 2;
    if (base + d + 1 > trace.length) {
      let cap = trace.length;
      while (cap < base + d + 1) cap <<= 1;
      const grown = new Int32Array(cap);
      grown.set(trace);
      trace = grown;
    }
    const pbase = ((d - 1) * d) / 2;
    // j = 0, diagonal k = -d: only an insertion can reach it. A stored -2
    // marks a diagonal no path reaches; the candidate tests below fold it
    // into a negative candidate.
    {
      const pi = trace[pbase];
      let xx = pi + d - 1 < nb ? pi : -1;
      if (xx >= 0) {
        const lim = na < nb - d ? na : nb - d;
        while (xx < lim && a[xx] === b[xx + d]) xx++;
      }
      trace[base] = xx >= 0 ? xx : -2;
    }
    let k = -d + 2;
    for (let j = 1; j < d; j++, k += 2) {
      const pd = trace[pbase + j - 1];
      const pi = trace[pbase + j];
      const xDel = pd < na ? pd + 1 : -1;
      const xIns = pi - k - 1 < nb ? pi : -1;
      let xx = xDel >= xIns ? xDel : xIns;
      if (xx >= 0) {
        const lim = na < nb + k ? na : nb + k;
        while (xx < lim && a[xx] === b[xx - k]) xx++;
      }
      trace[base + j] = xx >= 0 ? xx : -2;
    }
    // j = d, diagonal k = d: only a deletion can reach it.
    {
      const pd = trace[pbase + d - 1];
      let xx = pd < na ? pd + 1 : -1;
      if (xx >= 0) {
        const lim = na < nb + d ? na : nb + d;
        while (xx < lim && a[xx] === b[xx - d]) xx++;
      }
      trace[base + d] = xx >= 0 ? xx : -2;
    }
    // The search ends when the diagonal na - nb reaches na (hence nb too).
    const jt = (targetK + d) / 2;
    if (jt >= 0 && jt <= d && (targetK + d) % 2 === 0 && trace[base + jt] === na) foundD = d;
  }

  // Read the script back from (foundD, na - nb, na), newest segment first.
  const rev = [];
  let cx = na;
  let k = na - nb;
  for (let d = foundD; d >= 1; d--) {
    const pbase = ((d - 1) * d) / 2;
    const j = (k + d) / 2; // index of diagonal k in row d
    const pd = j >= 1 ? trace[pbase + j - 1] : -2;
    const pi = j <= d - 1 ? trace[pbase + j] : -2;
    const xDel = pd >= 0 && pd < na ? pd + 1 : -2;
    const xIns = pi >= 0 && pi - k - 1 < nb ? pi : -2;
    const byDeletion = xDel >= xIns;
    const xCand = byDeletion ? xDel : xIns;
    const snake = cx - xCand;
    if (snake > 0) rev.push(0, snake);
    if (byDeletion) {
      rev.push(1, 1);
      cx = pd;
      k -= 1;
    } else {
      rev.push(2, 1);
      cx = pi;
      k += 1;
    }
  }
  if (cx > 0) rev.push(0, cx);
  const segs = new Int32Array(rev.length);
  for (let i = 0, j = rev.length - 2; j >= 0; i += 2, j -= 2) {
    segs[i] = rev[j];
    segs[i + 1] = rev[j + 1];
  }
  return segs;
}

/** Push one covered line as the patch writes it: op, the line, "%" if bare. */
function pushLine(out, op, text, sp, i) {
  const s = sp.starts[i];
  const e = sp.ends[i];
  out.push(op, text.slice(s, e));
  if (e === s || text.charCodeAt(e - 1) !== 10) out.push('\n%\n');
}

/** makefun-diff 1.0.0's patch of input.old into input.new. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const oldText = input.old;
  const newText = input.new;
  const oldSpans = spans(oldText);
  const newSpans = spans(newText);
  const n = oldSpans.count;
  const m = newSpans.count;
  const { a, b } = lineIds(oldText, oldSpans, newText, newSpans);

  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;

  const na = n - prefix - suffix;
  const nb = m - prefix - suffix;

  // Change runs: { o, p, dels, ins } in parallel arrays.
  const cO = [];
  const cP = [];
  const cD = [];
  const cI = [];
  let deleted = 0;
  let inserted = 0;
  if (na === 0 && nb > 0) {
    cO.push(prefix);
    cP.push(prefix);
    cD.push(0);
    cI.push(nb);
    inserted = nb;
  } else if (nb === 0 && na > 0) {
    cO.push(prefix);
    cP.push(prefix);
    cD.push(na);
    cI.push(0);
    deleted = na;
  } else if (na > 0 && nb > 0) {
    const segs = editSegments(a.subarray(prefix, n - suffix), b.subarray(prefix, m - suffix));
    let o = prefix;
    let p = prefix;
    let open = -1;
    for (let i = 0; i < segs.length; i += 2) {
      const kind = segs[i];
      const count = segs[i + 1];
      if (kind === 0) {
        o += count;
        p += count;
        open = -1;
      } else {
        if (open < 0) {
          open = cO.length;
          cO.push(o);
          cP.push(p);
          cD.push(0);
          cI.push(0);
        }
        if (kind === 1) {
          cD[open] += count;
          o += count;
          deleted += count;
        } else {
          cI[open] += count;
          p += count;
          inserted += count;
        }
      }
    }
  }

  // Hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunkFirst = [];
  const hunkLast = [];
  for (let i = 0; i < cO.length; i++) {
    const lastIdx = hunkLast.length - 1;
    if (lastIdx >= 0) {
      const prev = hunkLast[lastIdx];
      if (cO[i] - (cO[prev] + cD[prev]) <= 2 * CONTEXT) {
        hunkLast[lastIdx] = i;
        continue;
      }
    }
    hunkFirst.push(i);
    hunkLast.push(i);
  }

  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunkFirst.length} deleted=${deleted} inserted=${inserted}\n`];
  for (let h = 0; h < hunkFirst.length; h++) {
    const first = hunkFirst[h];
    const last = hunkLast[h];
    const oldStart = Math.max(0, cO[first] - CONTEXT);
    const newStart = cP[first] - (cO[first] - oldStart);
    const after = Math.min(CONTEXT, n - (cO[last] + cD[last]));
    const oldEnd = cO[last] + cD[last] + after;
    const newEnd = cP[last] + cI[last] + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (let ci = first; ci <= last; ci++) {
      for (; at < cO[ci]; at++) pushLine(out, '=', oldText, oldSpans, at);
      for (let i = 0; i < cD[ci]; i++) pushLine(out, '-', oldText, oldSpans, cO[ci] + i);
      for (let i = 0; i < cI[ci]; i++) pushLine(out, '+', newText, newSpans, cP[ci] + i);
      at = cO[ci] + cD[ci];
    }
    for (; at < oldEnd; at++) pushLine(out, '=', oldText, oldSpans, at);
  }
  return out.join('');
}
