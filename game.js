/* Townies. The server picks the towns, keeps the time and works out the score.
   This file only draws the game and passes on where the pin went. */
(function () {
'use strict';
var SECS = 15, W = 600, H = 769, RED = '#d6242f';
var V = document.getElementById('v'), SAY = document.getElementById('say');
var CFG = window.TOWNIES_CONFIG || {};

/* ---------- map sums: pin on screen <-> latitude and longitude ---------- */
var R = Math.PI / 180, L0 = -10.75, K = W / (5.4 * R);
function my(l) { return Math.log(Math.tan(Math.PI / 4 + l * R / 2)); }
var T = my(55.47);
function xy(la, ln) { return [(ln - L0) * R * K, (T - my(la)) * K]; }
function ll(x, y) { return [(2 * Math.atan(Math.exp(T - y / K)) - Math.PI / 2) / R, L0 + x / K / R]; }

/* ---------- talking to the server ---------- */
function uuid() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
  var b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = b[6] & 15 | 64; b[8] = b[8] & 63 | 128;
  var h = [].map.call(b, function (x) { return (x + 256).toString(16).slice(1); }).join('');
  return h.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}
/* A random number that stands for this phone. No name, no email. */
var FRESH = false;                   /* true the first time this browser opens the game */
var ME = (function () {
  var id = null;
  try { id = localStorage.getItem('townies-player'); } catch (e) {}
  if (!/^[0-9a-f-]{36}$/.test(id || '')) {
    id = uuid(); FRESH = true;
    try { localStorage.setItem('townies-player', id); } catch (e) {}
  }
  return id;
})();
function wait(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }
function once(fn, body) {
  var stop = window.AbortController ? new AbortController() : null;
  var t = setTimeout(function () { if (stop) stop.abort(); }, 8000);
  return fetch(CFG.url.replace(/\/+$/, '') + '/rest/v1/rpc/' + fn, {
    method: 'POST', keepalive: true, signal: stop ? stop.signal : undefined,
    headers: { 'Content-Type': 'application/json', apikey: CFG.key },
    body: JSON.stringify(body)
  }).then(function (r) {
    if (r.status === 204) return null;
    return r.json().then(function (j) {
      if (r.ok) return j;
      var e = new Error(j && j.message || 'server');
      e.said = r.status < 500;           /* the server said no, so asking again won't help */
      throw e;
    });
  }).finally(function () { clearTimeout(t); });
}
/* Bad signal: try three times. Every call is safe to repeat. */
function ask(fn, body, n, anon) {
  n = n || 1;
  if (!anon) body.p_player = ME;
  return once(fn, body).catch(function (e) {
    if (e.said || n >= 3) throw e;
    return wait(400 * n).then(function () { return ask(fn, body, n + 1, anon); });
  });
}

/* ---------- drawing ---------- */
function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
/* SCREEN changes each time something new is shown, so a slow answer can't barge in on what came after it. */
var SCREEN = 0;
function show(h) { SCREEN++; V.style.pointerEvents = ''; V.innerHTML = h; window.scrollTo(0, 0); }
function on(id, f) { var e = document.getElementById(id); if (e) e.onclick = f; }
function say(s) { SAY.textContent = s; }
function sign(t) { return '<div class="sign"><i lang="ga">' + esc(t.irish) + '</i><b>' + esc(t.name) + '</b>' + (t.county ? '<i>Co. ' + esc(t.county) + '</i>' : '') + '</div>'; }
var ABOUT = '<a class="link" href="https://thebrandgeeks.com/townies/" target="_blank" rel="noopener"><small>Brought to you by The Brand Geeks</small></a>';
var LOGO = '<img class="mark" src="logo.svg" width="1000" height="400" alt="Townies: how far are we from town…">';
function mapSvg(inner, play) {
  return '<svg id="m" class="' + (play ? 'play' : '') + '" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Map of Ireland"><rect width="' + W + '" height="' + H + '" fill="#bcdde8"/><path d="' + window.TOWNIES_MAP + '" fill="#86bd6f" stroke="#fff" stroke-width="2.5" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>' + inner + '</svg>';
}
function pin(x, y, z) {
  return '<g transform="translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ') scale(' + 1 / (z || 1) + ')"><path d="M0 0C-5-14-16-20-16-33a16 16 0 1 1 32 0C16-20 5-14 0 0Z" fill="' + RED + '" stroke="#fff" stroke-width="2.5"/><circle cy="-33" r="5.5" fill="#fff"/></g>';
}
function dist(o) {
  if (o.status === 'left') return 'Left the page';
  if (o.status === 'late') return 'Signal too slow';
  if (o.km === null) return 'No pin';
  return o.km < 1 ? 'Bang on' : Math.round(o.km) + ' km off';
}
/* Days in a row with all seven finished. The server counts them; finishing today's game adds one. */
/* A challenge link carries the day's number and a score to beat: ?beat=5-4321. It only counts on that day. */
var BEAT = location.search.match(/[?&]beat=(\d{1,5})-(\d{1,4})\b/);
function toBeat() { return BEAT && +BEAT[1] === G.number && +BEAT[2] <= 7000 ? +BEAT[2] : null; }
function pts(n) { return n.toLocaleString('en-IE') + (n === 1 ? ' point' : ' points'); }
function challenged() {
  var b = toBeat();
  return b === null || G.finished ? '' : '<div class="nudge"><h2>You’ve been challenged</h2><p>The score to beat today is <b>' + pts(b) + '</b>. You get the same seven towns.</p></div>';
}
function verdict() {
  var b = toBeat();
  return b === null ? '' : '<p><b>' + (G.total > b ? 'You won the challenge by ' + pts(G.total - b) + '.' : G.total === b ? 'You drew the challenge.' : 'You lost the challenge by ' + pts(b - G.total) + '.') + '</b></p>';
}
function challengeText() {
  return '📍 *I got ' + G.total.toLocaleString('en-IE') + ' in Townies today. Beat that!*\n\n' + dots(G.rounds) + '\nNo. ' + G.number + ': ' + G.theme + (G.streak > 1 ? '\n🔥 ' + G.streak + '-day streak' : '') +
    '\n\nSame seven Irish towns, 15 seconds each:\n' + HERE + '?beat=' + G.number + '-' + G.total;
}
function streakLine() {
  var n = G.streak;
  return !n ? '' : '<p>' + (n > 1 ? '🔥 <b>' + n + ' days in a row.</b> Play tomorrow to make it ' + (n + 1) + '.' : '🔥 <b>Day 1 of your streak.</b> Play tomorrow to keep it going.') + '</p>';
}
function dots(rs) {
  return rs.map(function (o) { return o.km === null ? '⚫' : o.km < 15 ? '🟢' : o.km < 50 ? '🟡' : o.km < 100 ? '🟠' : '🔴'; }).join('');
}
function stuck(again) {
  show('<h2>The signal’s gone west</h2><p>Couldn’t reach the game. Give it a second and try again.</p><button id="again">Try again</button>');
  on('again', again);
}

/* ---------- the game ---------- */
var G;                               /* today's game, as the server has it */
var MINE = { nickname: null, leagues: [] };
var DELETE = /[?&]delete\b/.test(location.search);
var INVITE = (location.search.match(/[?&]league=([0-9a-f]{10})\b/) || [])[1];

function home() {
  var at = SCREEN;
  V.style.pointerEvents = 'none';        /* no tapping on the old screen while the next one loads */
  Promise.all([ask('townies_today', {}),
    ask('townies_my_leagues', {}).catch(function () { return MINE; }),
    ask('townies_top_ten', {}).catch(function () { return null; }),
    ask('townies_places', {}).catch(function () { return null; })]).then(function (a) {
    if (at !== SCREEN) return;
    var g = G = a[0];
    MINE = a[1];
    if (DELETE) { forget(); return; }
    if (INVITE) { invited(); return; }
    var n = g.rounds.length, stranger = !n && !g.streak && !MINE.nickname;
    show(LOGO + challenged() + topTen(a[2]) + '<h2>No. ' + g.number + ': ' + esc(g.theme) + '</h2>' +
      (n && !g.finished ? '<p>You’ve ' + n + ' of 7 done, with ' + g.total + ' points so far.</p>'
        : '<p>Seven towns. Drop a pin on the map where you think each one is. You get ' + SECS + ' seconds, and quicker is worth more. Leave the page while the clock is running and you get zero.</p>') +
      (!g.finished && g.streak > 1 ? '<p>🔥 <b>You’re on a ' + g.streak + '-day streak.</b> Finish today’s seven to keep it.</p>' : '') +
      '<button id="a">' + (g.finished ? 'See my score: ' + g.total + '<small id="pl" hidden></small>' : n ? 'Carry on' : 'Play today’s seven') + '</button>' +
      (stranger ? '<button class="link" id="mv">Played before? Get your name and scores back</button>' : '') + leagueList() + '<a class="link" href="privacy.html">Privacy: what we keep about you, and credits</a>' + (stranger ? '' : '<button class="link" id="mv">Move to another phone or browser</button>') + ABOUT);
    on('mv', moving);
    if (a[2]) { on('tt', function () { share('tt', topTenText(a[2])); }); picture(a[2], 'ttp'); }
    on('a', g.finished ? end : ready);
    wireLeagues();
    places(a[3]);
  }, function () { if (at === SCREEN) stuck(home); });
}
/* Your place today, overall and in each league. It moves until midnight as others finish.
   A trophy goes on any league you're leading, once someone else in it has finished too. A draw at the top counts.
   The server sends nothing until you've finished today's seven. */
function place(n, of) { return of < 2 ? 'First one home today' : nth(n) + ' of ' + of.toLocaleString('en-IE'); }
function places(p) {
  if (!p) return;
  var b = document.getElementById('pl');
  if (b) { b.textContent = place(p.place, p.players) + (p.players < 2 ? '' : ' so far today'); b.hidden = false; }
  [].forEach.call(document.querySelectorAll('[data-l]'), function (e) {
    var l = p.leagues[MINE.leagues[e.getAttribute('data-l')].code];
    if (l && l.members > 1) e.lastChild.textContent = (l.place === 1 && l.played > 1 ? '🏆 ' : '') + place(l.place, l.played);
  });
}
/* Yesterday's top 10, settled at midnight. The server says who's in it, and only tells them. */
function nth(n) { var t = n % 100, u = n % 10; return n.toLocaleString('en-IE') + (t > 10 && t < 14 ? 'th' : u === 1 ? 'st' : u === 2 ? 'nd' : u === 3 ? 'rd' : 'th'); }
function topTen(t) {
  return !t ? '' : '<div class="nudge"><h2>🏆 You made the top 10!</h2><p>You came <b>' + nth(t.place) + '</b> of ' + t.players.toLocaleString('en-IE') + ' players yesterday, with ' + t.total.toLocaleString('en-IE') + ' points. Go on, tell everyone.</p>' +
    '<button id="ttp" hidden>Share the picture</button><button class="s" id="tt">Share it as a message</button></div>';
}
function topTenText(t) {
  return '🏆 *I made the top 10 in Townies*\n\n' + nth(t.place) + ' of ' + t.players.toLocaleString('en-IE') + ' players in No. ' + t.number + ': ' + t.theme + '\n' + dots(t.rounds) + '\n*' + t.total.toLocaleString('en-IE') + '* out of 7,000\n\nThink you could beat me? Seven new towns today:\n' + HERE;
}
function ready() {
  show('<h2>Ready?</h2><p>The clock starts as soon as you tap.</p><p>To be more exact, pinch or scroll to zoom, or tap + to zoom in on your pin.</p><button id="n">Start the clock</button>');
  on('n', next);
}
function next() {
  var token = uuid(), b = document.getElementById('n');
  if (b) { b.disabled = true; b.textContent = 'Finding a town'; }
  (function go() {
    ask('townies_next', { p_day: G.day, p_round: G.rounds.length + 1, p_token: token }).then(play, function (e) {
      if (e.said) home(); else stuck(go);
    });
  })();
}
function play(t) {
  var pos = null, end = performance.now() + t.seconds_left * 1000, done = false, down = false, raf;
  show(sign(t) + '<div class="row"><span>Town ' + t.round + ' of 7</span><b id="s"></b></div><div class="bar" id="bar"><div></div></div>' + '<div class="map">' + mapSvg('<g id="pp"></g>', true) +
    '<svg class="mini" id="mini" viewBox="0 0 ' + W + ' ' + H + '" aria-hidden="true" hidden><path d="' + window.TOWNIES_MAP + '" fill="#86bd6f"/><rect id="mr" fill="none" stroke="#10231b" stroke-width="16"/><circle id="mp" r="22" fill="' + RED + '"/></svg><div class="zoom"><button id="zf" class="s" hidden>Full map</button><button id="zi" class="s" aria-label="Zoom in">+</button><button id="zo" class="s" aria-label="Zoom out" disabled>−</button></div></div><button id="k" disabled>Tap the map</button>');
  say(t.name + '. ' + SECS + ' seconds.');
  var m = document.getElementById('m'), k = document.getElementById('k'), bar = document.getElementById('bar'), sc = document.getElementById('s');
  /* What part of the map is showing: z times bigger, with its top left corner at vx, vy. */
  var MAX = 4, z = 1, vx = 0, vy = 0;
  function keep(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
  /* Where on the box a finger is, from 0 to 1 each way. */
  function spot(cx, cy) {
    var r = m.getBoundingClientRect(), q = Math.min(r.width / W, r.height / H);
    return [(cx - r.left - (r.width - W * q) / 2) / q / W, (cy - r.top - (r.height - H * q) / 2) / q / H];
  }
  function under(f) { return [vx + f[0] * W / z, vy + f[1] * H / z]; }
  function draw() {
    document.getElementById('pp').innerHTML = pos ? pin(pos[0], pos[1], z) : '';
    var mp = document.getElementById('mp');
    mp.setAttribute('r', pos ? 22 : 0);
    if (pos) { mp.setAttribute('cx', pos[0]); mp.setAttribute('cy', pos[1]); }
    k.disabled = !pos; k.textContent = pos ? 'Lock it in' : 'Tap the map';
  }
  /* Zoom to nz, keeping map point p at spot f. */
  function look(nz, p, f) {
    if (done) return;
    z = keep(nz, 1, MAX);
    vx = keep(p[0] - f[0] * W / z, 0, W - W / z); vy = keep(p[1] - f[1] * H / z, 0, H - H / z);
    m.setAttribute('viewBox', vx + ' ' + vy + ' ' + W / z + ' ' + H / z);
    /* The little map in the corner shows which part you're looking at. */
    var mr = document.getElementById('mr');
    mr.setAttribute('x', vx); mr.setAttribute('y', vy); mr.setAttribute('width', W / z); mr.setAttribute('height', H / z);
    document.getElementById('mini').toggleAttribute('hidden', z === 1);
    document.getElementById('zf').hidden = document.getElementById('zo').disabled = z === 1;
    document.getElementById('zi').disabled = z === MAX;
    draw();
  }
  function put(e) {
    if (done) return;
    var p = under(spot(e.clientX, e.clientY));
    pos = [keep(p[0], 0, W), keep(p[1], 0, H)];
    draw();
  }
  /* One finger moves the pin. Two fingers zoom and slide the map, and never leave a pin behind. */
  var fingers = {}, pinch = null, before = null, landed = 0;
  function two() {
    var a = Object.keys(fingers).slice(0, 2).map(function (i) { return fingers[i]; });
    return { gap: Math.max(1, Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1])), f: spot((a[0][0] + a[1][0]) / 2, (a[0][1] + a[1][1]) / 2) };
  }
  function grip() { var t = two(); pinch = { gap: t.gap, z: z, p: under(t.f) }; }
  function count() { return Object.keys(fingers).length; }
  m.onpointerdown = function (e) {
    if (done) return;
    fingers[e.pointerId] = [e.clientX, e.clientY];
    try { m.setPointerCapture(e.pointerId); } catch (x) {}
    if (count() === 1) { before = pos; landed = performance.now(); down = true; put(e); return; }
    /* The first finger of a pinch put a pin down, so take it back. After half a second it was meant. */
    if (down && performance.now() - landed < 500) pos = before;
    down = false;
    grip(); draw();
  };
  m.onpointermove = function (e) {
    if (!fingers[e.pointerId]) return;
    fingers[e.pointerId] = [e.clientX, e.clientY];
    if (down) put(e);
    else if (pinch && count() > 1) { var t = two(); look(pinch.z * t.gap / pinch.gap, pinch.p, t.f); }
  };
  m.onpointerup = m.onpointercancel = function (e) {
    delete fingers[e.pointerId];
    if (count() > 1) grip(); else pinch = null;
    down = false;
  };
  m.addEventListener('wheel', function (e) {
    if (z === 1 && e.deltaY > 0 && !e.ctrlKey) return;      /* already the full map, so let the page scroll */
    e.preventDefault();
    var f = spot(e.clientX, e.clientY);
    look(z * Math.exp(-e.deltaY * (e.deltaMode ? 16 : 1) * (e.ctrlKey ? .01 : .0025)), under(f), f);
  }, { passive: false });
  /* Safari on a Mac has its own events for a trackpad pinch. */
  var z0 = 1;
  m.addEventListener('gesturestart', function (e) { e.preventDefault(); z0 = z; });
  m.addEventListener('gesturechange', function (e) {
    e.preventDefault();
    if (count()) return;
    var f = spot(e.clientX, e.clientY);
    look(z0 * e.scale, under(f), f);
  });
  function step(by) {
    var mid = [.5, .5], p = under(mid);
    if (by > 1 && pos && pos[0] >= vx && pos[0] <= vx + W / z && pos[1] >= vy && pos[1] <= vy + H / z) p = pos;
    look(z * by, p, mid);
  }
  on('zi', function () { step(2); });
  on('zo', function () { step(.5); });
  on('zf', function () { look(1, [0, 0], [0, 0]); });
  function fin(left, gone) {
    if (done) return;
    done = true;
    cancelAnimationFrame(raf); clearTimeout(timer);
    document.removeEventListener('visibilitychange', hid);
    k.disabled = true; k.textContent = 'Checking';
    var p = pos && ll(pos[0], pos[1]);
    var body = { p_day: G.day, p_round: t.round, p_lat: p ? p[0] : null, p_lng: p ? p[1] : null, p_left: left, p_gone: !!gone };
    (function send() {
      ask('townies_lock', body).then(function (o) { G.rounds.push(o); G.total += o.points; if (o.round === 7 && G.streak !== undefined) G.streak++; if (o.link) G.link = o.link; reveal(o); },
        function (e) { if (e.said) home(); else stuck(send); });
    })();
  }
  function hid() { if (document.hidden) fin(0, true); }
  document.addEventListener('visibilitychange', hid);
  k.onclick = function () { fin(Math.max(0, (end - performance.now()) / 1000)); };
  var timer = setTimeout(function () { fin(0); }, Math.max(0, end - performance.now()));
  (function tick() {
    var l = Math.max(0, (end - performance.now()) / 1000);
    sc.textContent = Math.ceil(l);
    bar.firstChild.style.transform = 'scaleX(' + l / SECS + ')';
    bar.className = l < 5 ? 'bar hot' : 'bar';
    if (!done) raf = requestAnimationFrame(tick);
  })();
  if (document.hidden) hid();
}
function reveal(o) {
  var c = xy(o.lat, o.lng), g = '';
  if (o.pin_lat !== null) {
    var p = xy(o.pin_lat, o.pin_lng);
    g = '<line x1="' + p[0] + '" y1="' + p[1] + '" x2="' + c[0] + '" y2="' + c[1] + '" stroke="' + RED + '" stroke-width="3" stroke-dasharray="7 6"/>' + pin(p[0], p[1]);
  }
  g += '<circle cx="' + c[0] + '" cy="' + c[1] + '" r="10" fill="#ffcf1a" stroke="#10231b" stroke-width="4"/>';
  show(sign(o) + '<div class="row"><h2>' + dist(o) + '</h2><b>+' + o.points + '</b></div>' + mapSvg(g) +
    '<button id="n">' + (o.round < 7 ? 'Next town' : 'See my score') + '</button>');
  say(dist(o) + (o.county ? ', County ' + o.county : '') + '. ' + o.points + ' points.');
  on('n', o.round < 7 ? next : end);
}
var HERE = location.origin + location.pathname;
/* The message people share. Asterisks make bold in WhatsApp. Never put a town name in here. */
function message(link) {
  var pinned = G.rounds.filter(function (o) { return o.km !== null; });
  var hit = pinned.filter(function (o) { return o.km < 15; }).length;
  var line = hit === 7 ? 'All 7 towns within 15 km' : hit ? hit + ' of 7 towns within 15 km'
    : pinned.length ? 'Closest pin: ' + Math.min.apply(null, pinned.map(function (o) { return Math.round(o.km); })) + ' km off' : 'Not one pin on the map';
  return '📍 *Townies No. ' + G.number + ': ' + G.theme + '*\n\n' + dots(G.rounds) + '\n*' + G.total.toLocaleString('en-IE') + '* out of 7,000\n🎯 ' + line + (G.streak > 1 ? '\n🔥 ' + G.streak + '-day streak' : '') +
    '\n\nThink you know Ireland better? You get the same seven towns:\n' + (link || HERE);
}
function end() {
  var txt = challengeText();
  show('<div class="sign"><i>No. ' + G.number + ', ' + esc(G.theme) + '</i><b class="big">' + G.total + '</b><i>out of 7,000</i></div><p id="all" hidden></p>' + verdict() + streakLine() +
    '<div class="nudge"><h2>Challenge someone to beat you</h2><p>Send them your score. They get the same seven towns, and it won’t give away the answers.</p><a class="btn" id="wa" target="_blank" rel="noopener" href="https://wa.me/?text=' + encodeURIComponent(txt) + '">Challenge them on WhatsApp</a><button class="s" id="sh">Send it another way</button><button class="s" id="pic" hidden>Share a picture</button></div><h2>Your seven towns</h2><ul>' +
    G.rounds.map(function (o) { return '<li class="row"><span>' + esc(o.name) + (o.county ? '<br><small>Co. ' + esc(o.county) + '</small>' : '') + '</span><span>' + dist(o) + ' <b>+' + o.points + '</b></span></li>'; }).join('') +
    '</ul>' + (G.link ? '<p>' + esc(G.link) + '</p>' : '') + leagueList(true) + '<button class="s" id="h">Back to start</button><p>Seven new ones tomorrow. The day’s top 10 is settled at midnight, so come back to see if you’re in it.</p>' + ABOUT);
  say(G.total + ' points out of 7,000.');
  on('h', home);
  on('sh', function () { share('sh', txt); });
  wireLeagues();
  picture(G, 'pic');
  var at = SCREEN;
  ask('townies_places', {}).then(function (p) { if (at === SCREEN) places(p); }, function () {});
  ask('townies_everyone', {}).then(function (e) {
    var p = document.getElementById('all');
    if (!e || !p) return;
    p.textContent = e.players < 2 ? 'You’re the first one home today.'
      : !e.beaten ? 'Nobody beaten yet. ' + e.players.toLocaleString('en-IE') + ' have finished so far.'
      : 'You beat ' + Math.round(100 * e.beaten / (e.players - 1)) + '% of the others today. ' + e.players.toLocaleString('en-IE') + ' have finished so far.';
    p.hidden = false;
  }, function () {});
}
function share(id, txt) {
  var b = document.getElementById(id);
  function copy() {
    (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(function () { b.textContent = 'Copied, paste it in the group'; }, function () {
      var a = document.createElement('textarea'); a.value = txt; a.setAttribute('aria-label', 'Copy this'); b.replaceWith(a); a.select();
    });
  }
  if (navigator.share && matchMedia('(pointer:coarse)').matches) navigator.share({ text: txt }).catch(function (e) { if (e.name !== 'AbortError') copy(); });
  else copy();
}

/* A picture for Instagram, Facebook and the like. Drawn on the phone and never sent to us.
   No town names on it, so it can't spoil the day. The middle is kept clear of where Instagram puts its buttons. */
function picture(g, id) {
  var c = document.createElement('canvas'), x = c.getContext('2d'), w = 1080, h = 1920;
  c.width = w; c.height = h;
  function text(t, y, size, weight, colour, italic) {
    var s = size;
    do { x.font = (italic ? 'italic ' : '') + weight + ' ' + s + 'px Overpass, Arial, sans-serif'; s -= 2; } while (x.measureText(t).width > 860 && s > 20);
    x.fillStyle = colour; x.textAlign = 'center'; x.fillText(t, w / 2, y);
  }
  function box(l, t, bw, bh, r) { x.beginPath(); x.moveTo(l + r, t); x.arcTo(l + bw, t, l + bw, t + bh, r); x.arcTo(l + bw, t + bh, l, t + bh, r); x.arcTo(l, t + bh, l, t, r); x.arcTo(l, t, l + bw, t, r); x.closePath(); }
  var logo = fetch('logo.svg').then(function (r) { if (!r.ok) throw new Error('logo'); return r.text(); }).then(function (t) {
    /* Some browsers won't draw an SVG that doesn't say its size. */
    return new Promise(function (ok, no) { var i = new Image(); i.onload = function () { ok(i); }; i.onerror = no; i.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(t.replace('<svg ', '<svg width="1000" height="400" ')); });
  });
  var fonts = document.fonts ? Promise.all(['800 40px Overpass', '500 40px Overpass', 'italic 500 40px Overpass'].map(function (f) { return document.fonts.load(f); })).catch(function () {}) : null;
  Promise.all([logo, fonts]).then(function (a) {
    x.fillStyle = '#bcdde8'; x.fillRect(0, 0, w, h);
    x.save(); x.translate(-60, 190); x.scale(2, 2); x.globalAlpha = .28; x.fillStyle = '#86bd6f'; x.fill(new Path2D(window.TOWNIES_MAP)); x.restore();
    x.drawImage(a[0], 100, 330, 880, 352);
    x.fillStyle = '#00603a'; box(100, 740, 880, 470, 34); x.fill();
    x.strokeStyle = '#fff'; x.lineWidth = 7; box(116, 756, 848, 438, 24); x.stroke();
    if (g.place) {
      text('I made the', 850, 58, 500, '#fff', true);
      text('TOP 10', 1035, 200, 800, '#ffcf1a');
      text(nth(g.place) + ' of ' + g.players.toLocaleString('en-IE') + ' players', 1140, 58, 800, '#fff');
    } else {
      text('No. ' + g.number + ': ' + g.theme, 850, 50, 500, '#fff', true);
      text(g.total.toLocaleString('en-IE'), 1050, 210, 800, '#fff');
      text('out of 7,000', 1140, 50, 500, '#fff', true);
    }
    g.rounds.forEach(function (o, i) {
      x.beginPath(); x.arc(w / 2 + (i - 3) * 118, 1300, 44, 0, 7);
      x.fillStyle = o.km === null ? '#10231b' : o.km < 15 ? '#1f9d4d' : o.km < 50 ? '#ffcf1a' : o.km < 100 ? '#f08a24' : RED; x.fill();
      x.lineWidth = 7; x.strokeStyle = '#fff'; x.stroke();
    });
    if (g.place) text('No. ' + g.number + ': ' + g.total.toLocaleString('en-IE') + ' points', 1435, 54, 800, '#10231b');
    else if (g.streak > 1) text('🔥 ' + g.streak + '-day streak', 1440, 60, 800, '#10231b');
    x.fillStyle = '#ffcf1a'; box(290, 1490, 500, 116, 24); x.fill();
    text('townies.ie', 1569, 64, 800, '#10231b');
    return new Promise(function (ok) { c.toBlob(ok, 'image/png'); });
  }).then(function (blob) {
    var b = document.getElementById(id);
    if (!b || !blob) return;
    var name = 'townies-' + g.number + (g.place ? '-top-10' : '') + '.png', file = null;
    try { file = new File([blob], name, { type: 'image/png' }); } catch (e) {}
    var can = file && navigator.canShare && navigator.canShare({ files: [file] }) && matchMedia('(pointer:coarse)').matches;
    if (!can) b.textContent = 'Save a picture to share';
    b.hidden = false;
    function save() {
      var l = document.createElement('a'); l.href = URL.createObjectURL(blob); l.download = name; document.body.appendChild(l); l.click(); l.remove();
      setTimeout(function () { URL.revokeObjectURL(l.href); }, 10000);
      b.textContent = 'Saved to your downloads';
    }
    /* The picture is ready before the tap, because phones only allow sharing straight after one. */
    b.onclick = function () { if (can) navigator.share({ files: [file] }).catch(function (e) { if (e.name !== 'AbortError') save(); }); else save(); };
  }).catch(function () {});
}

/* ---------- leagues ---------- */
var WRONG = {
  name_length: 'That one doesn’t fit. Nicknames are 2 to 14 letters, league names 2 to 30.',
  name_letters: 'Letters, numbers, emojis and the odd dash only, please.',
  name_rude: 'Ah here. Pick another name.',
  name_taken: 'Someone in the league has that nickname already. Is it you, from another phone or browser? If not, try another.',
  too_many: 'That’s plenty of leagues for now.',
  league_full: 'That league is full.',
  no_league: 'That league link doesn’t work. Ask for a new one.'
};
function people(n) { return n === 1 ? '1 player' : n + ' players'; }
function inviteText(t) { return 'I’ve started a Townies league: ' + t.name + '.\nSeven Irish towns a day, 15 seconds to pin each one. Think you know your own country?\n' + leagueLink(t); }
function leagueLink(l) { return HERE + '?league=' + l.code; }
/* On the results, ask anyone who hasn't started a league of their own to start one. */
function nudgeable() { return MINE.started === undefined ? !MINE.leagues.length : !MINE.started; }
function leagueList(results) {
  var none = !MINE.leagues.length, nudge = none || (results && nudgeable());
  return '<h2>Leagues</h2>' +
    MINE.leagues.map(function (l, i) { return '<button class="s row" data-l="' + i + '"><span>' + esc(l.name) + '</span><small>' + people(l.members) + '</small></button>'; }).join('') +
    (nudge ? '<div class="nudge"><h2>' + (none ? 'Play against your own crowd' : 'Now start one for your own crowd') + '</h2><ol class="steps"><li>Name your league</li><li>Send the link to the group</li><li>See who wins each day</li></ol><button id="nl"' + (results ? '' : ' class="dark"') + '>Start a league</button></div>'
      : '<button class="s" id="nl">Start ' + (MINE.started ? 'another' : 'a') + ' league</button>');
}
function wireLeagues() {
  [].forEach.call(document.querySelectorAll('[data-l]'), function (b) { b.onclick = function () { league(MINE.leagues[b.getAttribute('data-l')]); }; });
  on('nl', startLeague);
}
function nameBox(hint) {
  return '<label>Your nickname<input id="nick" maxlength="200" autocomplete="nickname" value="' + esc(MINE.nickname || '') + '"></label><p>' + hint + ' <a href="privacy.html" target="_blank" rel="noopener">What we keep about you</a></p><p class="bad" id="bad" role="alert" hidden></p><button type="button" class="s" id="me" hidden>Yes, that’s me</button>';
}
/* Sends a form, and puts any problem under the boxes in plain English. */
function submit(fn, body, then) {
  var b = document.getElementById('go'), bad = document.getElementById('bad'), was = b.textContent, me = document.getElementById('me');
  b.disabled = true; bad.hidden = me.hidden = true;
  me.onclick = moving;
  ask(fn, body).then(function (l) {
    MINE.nickname = body.p_nickname.trim() || MINE.nickname;
    MINE.leagues = MINE.leagues.filter(function (x) { return x.code !== l.code; }).concat(l);
    then(l);
  }, function (e) {
    b.disabled = false; b.textContent = was;
    bad.textContent = WRONG[e.message] || 'Couldn’t reach the game. Try again.'; bad.hidden = false;
    me.hidden = e.message !== 'name_taken';
  });
}
function val(id) { return document.getElementById(id).value; }
function startLeague() {
  show('<h2>Start a league</h2><p>Two names and you’re done. You’ll get a link to send to the group.</p><form id="f"><label>Name your league<input id="ln" maxlength="400" autocomplete="off" placeholder="The McGillycuddys"></label>' +
    nameBox('This is what the others will see. A nickname will do, no need for your full name.') +
    '<button id="go">Get my link</button></form><button class="s" id="h">Back to start</button>');
  document.getElementById('f').onsubmit = function (e) {
    e.preventDefault();
    submit('townies_start_league', { p_nickname: val('nick'), p_name: val('ln') }, function (l) { MINE.started = true; league(l, true); });
  };
  on('h', home);
}
function invited() {
  var code = INVITE;
  INVITE = null;
  try { history.replaceState(null, '', location.pathname); } catch (e) {}
  var in_it = MINE.leagues.filter(function (l) { return l.code === code; })[0];
  if (in_it) { league(in_it); return; }
  ask('townies_invite', { p_code: code }, 1, true).then(function (l) {
    show('<div class="sign logo"><i>You’ve been asked to join</i><b class="ln">' + esc(l.name) + '</b><i>' + people(l.members) + ' so far</i></div>' +
      '<p>Seven Irish towns a day. Pin them on the map, then see who in the league knows their own country.</p><form id="f">' +
      nameBox('This is what the others will see. A nickname will do, no need for your full name.') +
      '<button id="go">Join the league</button></form><button class="s" id="h">Not now</button>');
    document.getElementById('f').onsubmit = function (e) {
      e.preventDefault();
      submit('townies_join_league', { p_nickname: val('nick'), p_code: code }, function (l) { league(l, true); });
    };
    on('h', home);
  }, function (e) {
    if (!e.said) { stuck(function () { INVITE = code; home(); }); return; }
    show(LOGO + '<p>' + WRONG.no_league + '</p><button id="h">Play anyway</button>');
    on('h', home);
  });
}
function rename(l) {
  show('<h2>Change your nickname</h2><form id="f">' + nameBox(MINE.leagues.length > 1 ? 'It changes in all your leagues. Your scores stay as they are.' : 'Your scores stay as they are.') +
    '<button id="go">Save</button></form><button class="s" id="h">Back to the league</button>');
  document.getElementById('f').onsubmit = function (e) {
    e.preventDefault();
    if (!val('nick').trim()) { var bad = document.getElementById('bad'); bad.textContent = WRONG.name_length; bad.hidden = false; return; }
    /* Joining a league you're already in only updates your nickname. */
    submit('townies_join_league', { p_nickname: val('nick'), p_code: l.code }, league);
  };
  on('h', function () { league(l); });
}
function rows(list, right) {
  return '<ul>' + list.map(function (r) {
    return '<li class="row' + (r.you ? ' you' : '') + '"><span>' + (r.place ? r.place + '. ' : '') + esc(r.nickname) + (r.you ? ' (you)' : '') + (r.crown ? ' <span role="img" aria-label="Won last week">👑</span>' : '') +
      (r.streak > 1 ? ' <small class="streak" aria-label="' + r.streak + ' days in a row">🔥 ' + r.streak + '</small>' : '') + '</span><span>' + right(r) + '</span></li>';
  }).join('') + '</ul>';
}
/* fresh: they've just started or joined it. */
function league(l, fresh) {
  var at = SCREEN;
  V.style.pointerEvents = 'none';        /* no tapping on the old screen while the next one loads */
  ask('townies_league', { p_code: l.code }).then(function (t) {
    if (at !== SCREEN) return;
    var alone = t.today.length === 1;
    show('<div class="sign"><i>' + people(t.today.length) + '</i><b>' + esc(t.name) + '</b></div>' +
      (alone ? '<div class="nudge"><h2>' + (fresh ? 'Your league is ready' : 'It’s just you so far') + '</h2><p>Send the link to the group. They tap it, pick a nickname, and they’re in.</p><a class="btn" id="wa" target="_blank" rel="noopener" href="https://wa.me/?text=' + encodeURIComponent(inviteText(t)) + '">Send it on WhatsApp</a><button class="s" id="in">Send it another way</button></div>' : '') +
      (fresh ? '<p id="tip">Townies remembers you in this browser only, so open it the same way each time.</p>' : '') +
      (t.champions && t.champions.length ? '<p class="champ">👑 Last week’s winner: <b>' + t.champions.map(esc).join('</b> and <b>') + '</b></p>' : '') +
      (alone ? '' : '<button class="s" id="in">Invite people</button>') +
      '<h2>Today</h2>' + (t.open ? '' : '<p>Finish today’s seven to see the scores.</p>') +
      rows(t.today, function (r) { return r.points !== null ? '<b>' + r.points.toLocaleString('en-IE') + '</b>' : r.played ? 'Played' : 'Not yet'; }) +
      (t.open ? '<button id="sh">Share my score with the league</button>' : '<button id="a">' + (G.rounds.length ? 'Carry on' : 'Play today’s seven') + '</button>') +
      '<h2>This week</h2>' + (t.week.length ? rows(t.week, function (r) { return '<small>' + (r.days === 1 ? '1 day' : r.days + ' days') + '</small> <b>' + r.points.toLocaleString('en-IE') + '</b>'; })
        : '<p>No scores to show yet. It starts fresh every Monday.</p>') +
      '<button class="s" id="h">Back to start</button><button class="link" id="cn">Change my nickname</button><button class="link" id="lv">Leave this league</button>');
    on('in', function () { share('in', inviteText(t)); });
    on('sh', function () { share('sh', message(leagueLink(t))); });
    on('a', ready);
    on('h', home);
    on('cn', function () { rename(l); });
    on('lv', function () {
      show('<h2>Leave ' + esc(t.name) + '?</h2><p>You’ll come off the table. Your own scores are kept, and the invite link will get you back in.</p><button id="y">Leave</button><button class="s" id="n">Stay</button>');
      on('n', function () { league(l); });
      on('y', function () { ask('townies_leave_league', { p_code: l.code }).then(home, function () { stuck(home); }); });
    });
  }, function (e) { if (at !== SCREEN) return; if (e.said) home(); else stuck(function () { league(l); }); });
}
/* ---------- moving to another phone or browser ---------- */
var MOVE_WRONG = {
  bad_code: 'That code doesn’t work. They run out after 15 minutes and only work once, so get a new one where you played before.',
  same_phone: 'That code is from this browser. Type it in on the other one.',
  nothing_to_move: 'There’s nothing of yours saved in this browser. Get the code where you played before.'
};
function moving() {
  show('<h2>Move to another phone or browser</h2><p>Townies remembers you in the browser you first played in. A code brings your nickname, scores, leagues and streak to another one.</p>' +
    '<h2>1. Where you played before</h2><p>Open Townies the way you did the first time, such as from the link in WhatsApp. Then come to this page and get a code.</p><button id="gc">Get a code</button><p class="bad" id="bad1" role="alert" hidden></p>' +
    '<h2>2. Where you want to play now</h2><form id="f"><label>Your code<input id="mc" maxlength="20" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCD-2345"></label>' +
    '<p class="bad" id="bad" role="alert" hidden></p><button class="s" id="go">Use the code</button></form><button class="s" id="h">Back to start</button>');
  on('h', home);
  function oops(id, e) { var b = document.getElementById(id); if (b) { b.textContent = MOVE_WRONG[e.message] || 'Couldn’t reach the game. Try again.'; b.hidden = false; } }
  on('gc', function () {
    var b = document.getElementById('gc'); b.disabled = true;
    ask('townies_move_code', {}).then(function (c) {
      show('<h2>Your code</h2><div class="sign"><b class="big code">' + esc(c.code) + '</b><i>good for ' + c.minutes + ' minutes</i></div>' +
        '<p>On your other phone or browser, open <b>' + esc(location.host) + '</b>. Tap <b>Played before?</b> or <b>Move to another phone or browser</b>, and type this in. It works once.</p>' +
        '<p>Don’t give it to anyone else. Whoever has it can play as you.</p><button class="s" id="h">Done</button>');
      say('Your code is ' + c.code.split('').join(' '));
      on('h', home);
    }, function (e) { b.disabled = false; oops('bad1', e); });
  });
  document.getElementById('f').onsubmit = function (e) {
    e.preventDefault();
    var code = val('mc');
    if (code.replace(/[^a-z0-9]/gi, '').length !== 8) { oops('bad', { message: 'bad_code' }); return; }
    if (G.rounds.length || G.streak || MINE.nickname) replacing(code); else use(code, oops);
  };
}
/* This phone has a game of its own, so say what happens to it before going any further. */
function replacing(code) {
  show('<h2>Replace what’s here?</h2><p>' + (MINE.nickname ? 'You’re playing here as <b>' + esc(MINE.nickname) + '</b>. ' : 'You’ve already played here. ') +
    'If you carry on, the scores, nickname and leagues saved in this browser are deleted for good, and you’ll play as you do on the other one.</p><p class="bad" id="bad" role="alert" hidden></p>' +
    '<button id="y" class="no">Replace them</button><button class="s" id="n">Keep what’s here</button>');
  on('n', home);
  on('y', function () { document.getElementById('y').disabled = true; use(code, function (id, e) { moving(); setTimeout(function () { var b = document.getElementById('bad'); b.textContent = MOVE_WRONG[e.message] || 'Couldn’t reach the game. Try again.'; b.hidden = false; }); }); });
}
function use(code, oops) {
  var b = document.getElementById('go'); if (b) b.disabled = true;
  ask('townies_move_in', { p_code: code }).then(function (m) {
    ME = m.player;
    try { localStorage.setItem('townies-player', ME); } catch (e) {}
    say('You’re all moved over.');
    home();
  }, function (e) { if (b) b.disabled = false; oops('bad', e); });
}

/* Reached from the privacy page. */
function forget() {
  DELETE = false;
  try { history.replaceState(null, '', location.pathname); } catch (e) {}
  show('<h2>Delete everything about you?</h2><p>Your scores, nickname and leagues will be gone for good. We can’t get them back.</p><button id="y" class="no">Delete it all</button><button class="s" id="n">Keep it</button>');
  on('n', home);
  on('y', function () {
    ask('townies_forget_me', {}).then(function () {
      try { localStorage.removeItem('townies-player'); } catch (e) {}
      ME = uuid();
      show('<h2>All gone</h2><p>We’ve deleted your scores, your nickname and your place in any leagues.</p><button class="s" id="h">Back to start</button>');
      on('h', function () { location.replace(location.pathname); });
    }, function () { stuck(forget); });
  });
}

/* People coming from the old github.io address bring their number with them, so they keep their
   scores and leagues. It never replaces a number that already has something of its own. */
function arrive() {
  var old = (location.hash.match(/^#p=([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/) || [])[1];
  if (!old) { home(); return; }
  try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
  function take() { ME = old; try { localStorage.setItem('townies-player', old); } catch (e) {} home(); }
  if (FRESH) { take(); return; }
  if (old === ME) { home(); return; }
  Promise.all([ask('townies_today', {}), ask('townies_my_leagues', {})]).then(function (a) {
    if (a[0].rounds.length || a[1].nickname) home(); else take();
  }, home);
}

if (CFG.url && CFG.key) arrive();
else show(LOGO + '<h2>Not plugged in yet</h2><p>The game needs its two Supabase values in config.js. The steps are in the README.</p>');
})();
