// Calculations on the other cores of the device. The page (app.js) and every worker (worker.js) load this file; it has no page code, so it also runs in Node tests.
// A job is the name of a function of the engine, or of one of the jobs below, and its arguments. The answer is the same as if the page had worked it out itself.
globalThis.createJobs = (M, E) => {
  /* ---------- what travels between page and worker ---------- */
  // Places, faculties and classes are the same objects everywhere, so only their names travel. A day is made again from its date, because it holds a function. Objects that occur twice stay one object
  const own = new Map([...M.venues.map(v => [v, { $: 'v', id: v.id }]), ...M.faculties.map(f => [f, { $: 'f', id: f.id }]), ...E.segs.map(s => [s, { $: 's', id: s.i }])]);
  const back = { v: new Map(M.venues.map(v => [v.id, v])), f: new Map(M.faculties.map(f => [f.id, f])), s: new Map(E.segs.map(s => [s.i, s])) };
  const kind = x => Object.prototype.toString.call(x).slice(8, -1), plain = x => x === null || typeof x !== 'object' || ArrayBuffer.isView(x);
  const walk = (x, seen, one) => {               // a copy of x in which one(object) may replace an object
    if (typeof x === 'function') return undefined; if (plain(x)) return x; if (seen.has(x)) return seen.get(x); const y = one(x); if (y !== undefined) { seen.set(x, y); return y; }
    const t = kind(x); if (t === 'Array') { const l = []; seen.set(x, l); for (const v of x) l.push(walk(v, seen, one)); return l; }
    if (t === 'Map') { const m = new Map(); seen.set(x, m); for (const [a, b] of x) m.set(walk(a, seen, one), walk(b, seen, one)); return m; }
    if (t === 'Set') { const s = new Set(); seen.set(x, s); for (const a of x) s.add(walk(a, seen, one)); return s; }
    const o = {}; seen.set(x, o); for (const k in x) if (typeof x[k] !== 'function') o[k] = walk(x[k], seen, one); return o;
  };
  const HEAVY = 'F';                             // the day's foot traffic in a stand plan: big, and the other side can make it from the day
  const pack = x => { const seen = new Map(), one = q => { const n = own.get(q); if (n) return n; const sc = E.sceneOf(q); if (sc) return { $: 'd', date: q.date, sc: walk(sc, seen, one) }; if (q[HEAVY] && typeof q[HEAVY] === 'object') { const o = {}; seen.set(q, o); for (const k in q) if (k !== HEAVY && typeof q[k] !== 'function') o[k] = walk(q[k], seen, one); return o; } }; return walk(x, seen, one); };
  const open = x => { const seen = new Map(), one = q => q.$ === 'd' ? E.day(q.date, walk(q.sc, seen, one)) : q.$ ? back[q.$].get(q.id) : undefined; return walk(x, seen, one); };

  /* ---------- what the user has changed ---------- */
  const state = () => JSON.stringify([Object.fromEntries(Object.entries(M.types).map(([t, q]) => [t, q.ilgi])), M.stops.map(s => [s.id, s.lat, s.lon]), M.external, M.projects, M.iyi, M.vize.hafta, M.vize.kesin, M.odev.hafta, M.odev.kesin, M.bos]);
  const setState = text => {
    const [types, stops, external, projects, iyi, vh, vk, oh, ok, bos] = JSON.parse(text); for (const t in types) M.types[t].ilgi = types[t];
    for (const [id, lat, lon] of stops) { const s = M.stops.find(q => q.id === id); if (s.lat !== lat || s.lon !== lon) { s.lat = lat; s.lon = lon; E.setPlace(id, s); } }
    M.external = external; M.projects = projects; M.iyi = iyi; M.vize.hafta = vh; M.vize.kesin = vk; M.odev.hafta = oh; M.odev.kesin = ok; E.tellHours(bos); E.resetFlow();
  };

  /* ---------- jobs that are more than one function of the engine ---------- */
  const last = g => { let z; for (z of g); return z; };
  // The options of the own date tab whose numbers are shown, in a fixed order
  const shown = A => { const { x, one } = A, times = A.hours.filter(t => t.h % 1 === 0 || t.h === x.h || t.h === A.fix?.h); return { times, list: [x, A.best, A.fix, one.saat, one.salon, one.gun, ...A.days.map(d => d.r), ...times.map(t => t.r)].filter(Boolean) }; };
  const jobs = {
    // an event with the middle number of its best options
    event: (o, sc) => { const p = E.planEvent(o, sc), list = [...p.top, p.high].filter(Boolean); return { p, list, T: list.length ? E.trustOwn(o, list[0], list, sc) : [] }; },
    own: (o, mine, sc) => { const A = E.ownDate(o, mine, sc); return { A, T: A?.best ? E.trustOwn(o, A.x, shown(A).list, sc) : null }; },
    // the shared week and its trials
    week: (clubs, from, old) => { const W = E.planWeek(clubs, from, 7, {}, old); return { W, mid: last(E.trustWeek(W)) }; },
  };
  // One job in steps: yields now and then, returns the answer
  const steps = function* (name, args) { const g = (jobs[name] || E[name])(...args); if (typeof g?.next !== 'function') return g; let z = null; for (;;) { const x = g.next(); if (x.done) return z; z = x.value; yield; } };
  return { pack, open, state, setState, steps, shown };
};

// The page's side. on = false as soon as workers turn out to be impossible, for example when the page is opened as a file: then the page does the work itself, one job after the other, a little at a time.
// Answers are remembered, so going back to an earlier choice costs nothing. Every job has a tag; fresh(tag) = nobody waits any more for the jobs of that tag that were asked for so far
globalThis.createPool = (J, url = 'worker.js', most = Math.max(1, Math.min(globalThis.matchMedia?.('(pointer: coarse)').matches ? 2 : 4, (globalThis.navigator?.hardwareConcurrency || 2) - 1))) => {      // a worker can need 200 MB: two are enough on a phone
  const crew = [], hand = [], turns = {}, known = new Map(); let line = [], no = 0, busy = false;
  const P = { on: typeof Worker === 'function' && globalThis.location?.protocol !== 'file:', done: 0 };
  const wanted = q => q.tag === 'keep' || q.turn === (turns[q.tag] || 0), flat = (k, v) => v instanceof Map ? ['m', ...v] : v instanceof Set ? ['s', ...v] : ArrayBuffer.isView(v) ? Array.from(v) : v;
  const finish = (q, z) => { P.done++; known.set(q.key, z); if (known.size > 40) known.delete(known.keys().next().value); if (wanted(q)) q.done(z); };
  const byHand = () => {
    if (busy) return; const q = hand.shift(); if (!q) return; if (!wanted(q)) return byHand(); busy = true; const g = J.steps(q.name, q.args), end = () => { busy = false; byHand(); };
    const go = () => { if (!wanted(q)) return end(); const t = performance.now(); let x; try { do x = g.next(); while (!x.done && performance.now() - t < 25); } catch (e) { console.error(e); return end(); } if (!x.done) return setTimeout(go); finish(q, x.value); end(); }; setTimeout(go, 20);
  };
  const giveUp = () => { if (!P.on) return; P.on = false; hand.push(...[...crew.map(w => w.job).filter(Boolean), ...line].sort((a, b) => a.id - b.id)); for (const w of crew) { clearTimeout(w.late); w.port.terminate(); } crew.length = 0; line = []; byHand(); };
  const hire = () => {
    let port; try { port = new Worker(url); } catch { return giveUp(); } const w = { port, job: null, state: '', late: setTimeout(giveUp, 10000) }; crew.push(w);
    port.onerror = giveUp; port.onmessage = ({ data }) => {
      if (data.up) return clearTimeout(w.late); const q = w.job; w.job = null; if (data.error) { console.warn(data.error); hand.push(q); byHand(); } else if (!data.stopped) finish(q, J.open(data.z)); next();
    };
  };
  const next = () => {
    if (!P.on) { hand.push(...line); line = []; return byHand(); }
    while (line.length) {
      let w = crew.find(w => !w.job); if (!w) { if (crew.length >= most) return; hire(); if (!P.on) return; w = crew.at(-1); }
      const q = w.job = line.shift(); w.port.postMessage({ id: q.id, name: q.name, args: q.packed, state: q.state === w.state ? null : q.state }); w.state = q.state;
    }
  };
  // The answer of a job as a promise. It never comes if its tag has been freshened in the meantime. tag 'keep' = always wanted
  P.run = (name, args, tag = '') => new Promise(done => {
    const packed = J.pack(args), state = J.state(), key = name + state + JSON.stringify(packed, flat); if (known.has(key)) { const z = known.get(key); known.delete(key); known.set(key, z); return done(z); }
    line.push({ id: ++no, name, args, packed, state, key, tag, turn: turns[tag] || 0, done }); next();
  });
  P.fresh = (...tags) => { for (const t of tags) turns[t] = (turns[t] || 0) + 1; line = line.filter(wanted); for (const w of crew) if (w.job && !wanted(w.job)) w.port.postMessage({ stop: w.job.id }); };
  return P;
};
