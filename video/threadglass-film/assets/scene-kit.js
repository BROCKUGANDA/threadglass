/* THREADGLASS scene-kit runtime helpers (GSAP, deterministic seek-safe) */
(function () {
  const TG = {};
  TG.band = function (tl, prefix, opts) {
    const start = opts.start || 0;
    const dur = opts.dur || 10;
    const film = opts.film || 180;
    const prog = document.querySelector('#' + prefix + '-prog');
    if (prog) {
      tl.fromTo(prog, { width: (start / film * 100).toFixed(4) + '%' }, { width: ((start + dur) / film * 100).toFixed(4) + '%', duration: dur, ease: 'none' }, 0);
    }
    document.querySelectorAll('#' + prefix + '-caps .cap').forEach(function (el) {
      const a = parseFloat(el.dataset.in || '0');
      const b = parseFloat(el.dataset.out || '1');
      const outAt = Math.max(a + 0.18, b - 0.12);
      tl.fromTo(el, { opacity: 0, y: 7 }, { opacity: 1, y: 0, duration: 0.15, ease: 'power2.out', immediateRender: false }, a);
      tl.to(el, { opacity: 0, y: -5, duration: 0.11, ease: 'power2.in' }, outAt);
    });
  };
  TG.cam = function (tl, sel, keys) {
    const first = keys[0];
    tl.set(sel, { x: first.x, y: first.y, scale: first.s, transformOrigin: '0px 0px' }, 0);
    let prev = first;
    for (let i = 1; i < keys.length; i++) {
      const k = keys[i];
      const dur = k.dur !== undefined ? k.dur : Math.max(0.01, k.t - prev.t);
      const at = k.at !== undefined ? k.at : Math.max(0, k.t - dur);
      if (dur <= 0.002) tl.set(sel, { x: k.x, y: k.y, scale: k.s }, k.t);
      else tl.to(sel, { x: k.x, y: k.y, scale: k.s, duration: dur, ease: k.ease || 'power2.inOut' }, at);
      prev = k;
    }
  };
  TG.in = function (tl, sel, at, o) {
    o = o || {};
    tl.fromTo(sel, { opacity: 0, y: o.y !== undefined ? o.y : 14, filter: 'blur(' + (o.blur !== undefined ? o.blur : 6) + 'px)' }, { opacity: 1, y: 0, filter: 'blur(0px)', duration: o.dur || 0.34, ease: o.ease || 'power3.out', immediateRender: false }, at);
  };
  TG.out = function (tl, sel, at, o) {
    o = o || {};
    tl.to(sel, { opacity: 0, y: o.y !== undefined ? o.y : -8, filter: 'blur(5px)', duration: o.dur || 0.2, ease: 'power2.in' }, at);
  };
  TG.inX = function (tl, sel, at, o) {
    o = o || {};
    tl.fromTo(sel, { opacity: 0, x: o.x !== undefined ? o.x : -18, filter: 'blur(5px)' }, { opacity: 1, x: 0, filter: 'blur(0px)', duration: o.dur || 0.32, ease: o.ease || 'power3.out', immediateRender: false }, at);
  };
  TG.wipe = function (tl, sel, at, o) {
    o = o || {};
    tl.fromTo(sel, { clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0% 0 0)', duration: o.dur || 0.5, ease: o.ease || 'power3.inOut', immediateRender: false }, at);
  };
  TG.wipeOut = function (tl, sel, at, o) {
    o = o || {};
    tl.to(sel, { clipPath: 'inset(0 0 0 100%)', duration: o.dur || 0.24, ease: 'power2.in' }, at);
  };
  TG.growX = function (tl, sel, at, o) {
    o = o || {};
    tl.fromTo(sel, { scaleX: 0, transformOrigin: '0% 50%' }, { scaleX: 1, duration: o.dur || 0.45, ease: o.ease || 'power3.inOut', immediateRender: false }, at);
  };
  TG.blink = function (tl, sel, at, count) {
    for (let i = 0; i < (count || 1); i++) {
      tl.to(sel, { opacity: 0, duration: 0.01, ease: 'none' }, at + i * 0.22);
      tl.to(sel, { opacity: 1, duration: 0.01, ease: 'none' }, at + i * 0.22 + 0.11);
    }
  };
  window.TG = TG;
})();
