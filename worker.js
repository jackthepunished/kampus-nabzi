// One more core for the calculations of the page: see pool.js
importScripts('campus-map.js', 'model.js', 'timetable.js', 'engine.js', 'pool.js');
{
  const E = createEngine(MODEL, CAMPUS_MAP), J = createJobs(MODEL, E), pause = new MessageChannel(); let stop = 0, go = null;
  pause.port1.onmessage = () => go?.();
  onmessage = ({ data }) => {
    if (data.stop) { stop = data.stop; return; } const { id } = data; let g;
    try { if (data.state) J.setState(data.state); g = J.steps(data.name, J.open(data.args)); } catch (e) { return postMessage({ id, error: String(e?.stack || e) }); }
    go = () => {                                  // a little at a time, so that a stop gets through
      if (stop === id) { go = null; return postMessage({ id, stopped: 1 }); } const t = performance.now(); let x;
      try { do x = g.next(); while (!x.done && performance.now() - t < 40); if (x.done) { go = null; postMessage({ id, z: J.pack(x.value) }); } else pause.port2.postMessage(0); } catch (e) { go = null; postMessage({ id, error: String(e?.stack || e) }); }
    };
    go();
  };
  postMessage({ up: 1 });
}
