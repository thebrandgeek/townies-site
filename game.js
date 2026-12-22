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
function show(h) { V.innerHTML = h; window.scrollTo(0, 0); }
function on(id, f) { var e = document.getElementById(id); if (e) e.onclick = f; }
function say(s) { SAY.textContent = s; }
function sign(t) { return '<div class="sign"><i lang="ga">' + esc(t.irish) + '</i><b>' + esc(t.name) + '</b>' + (t.county ? '<i>Co. ' + esc(t.county) + '</i>' : '') + '</div>'; }
var ABOUT = '<a class="link" href="https://thebrandgeeks.com/townies/" target="_blank" rel="noopener"><small>Brought to you by The Brand Geeks</small></a>';
var LOGO = '<img class="mark" src="logo.svg" width="1000" height="400" alt="Townies: how far are we from town…">';
function mapSvg(inner, play) {
  return '<svg id="m" class="' + (play ? 'play' : '') + '" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Map of Ireland"><rect width="' + W + '" height="' + H + '" fill="#bcdde8"/><path d="' + window.TOWNIES_MAP + '" fill="#86bd6f" stroke="#fff" stroke-width="2.5" stroke-linejoin="round"/>' + inner + '</svg>';
}
function pin(x, y) {
  return '<g transform="translate(' + x.toFixed(1) + ' ' + y.toFixed(1) + ')"><path d="M0 0C-5-14-16-20-16-33a16 16 0 1 1 32 0C16-20 5-14 0 0Z" fill="' + RED + '" stroke="#fff" stroke-width="2.5"/><circle cy="-33" r="5.5" fill="#fff"/></g>';
}
function dist(o) {
  if (o.status === 'left') return 'Left the page';
  if (o.status === 'late') return 'Signal too slow';
  if (o.km === null) return 'No pin';
  return o.km < 1 ? 'Bang on' : Math.round(o.km) + ' km off';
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
  Promise.all([ask('townies_today', {}),
    ask('townies_my_leagues', {}).catch(function () { return MINE; })]).then(function (a) {
    var g = G = a[0];
    MINE = a[1];
    if (DELETE) { forget(); return; }
    if (INVITE) { invited(); return; }
    var n = g.rounds.length;
    show(LOGO + '<h2>No. ' + g.number + ': ' + esc(g.theme) + '</h2>' +
      (n && !g.finished ? '<p>You’ve ' + n + ' of 7 done, with ' + g.total + ' points so far.</p>'
        : '<p>Seven towns. Drop a pin on the map where you think each one is. You get ' + SECS + ' seconds, and quicker is worth more. Leave the page while the clock is running and you get zero.</p>') +
      '<button id="a">' + (g.finished ? 'See my score: ' + g.total : n ? 'Carry on' : 'Play today’s seven') + '</button>' + leagueList() + '<a class="link" href="privacy.html">Privacy: what we keep about you, and credits</a>' + ABOUT);
    on('a', g.finished ? end : ready);
    wireLeagues();
  }, function () { stuck(home); });
}
function ready() {
  show('<h2>Ready?</h2><p>The clock starts as soon as you tap.</p><button id="n">Start the clock</button>');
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
  show(sign(t) + '<div class="row"><span>Town ' + t.round + ' of 7</span><b id="s"></b></div><div class="bar" id="bar"><div></div></div>' + mapSvg('<g id="pp"></g>', true) + '<button id="k" disabled>Tap the map</button>');
  say(t.name + '. ' + SECS + ' seconds.');
  var m = document.getElementById('m'), k = document.getElementById('k'), bar = document.getElementById('bar'), sc = document.getElementById('s');
  function put(e) {
    if (done) return;
    var r = m.getBoundingClientRect(), q = Math.min(r.width / W, r.height / H);
    var x = (e.clientX - r.left - (r.width - W * q) / 2) / q, y = (e.clientY - r.top - (r.height - H * q) / 2) / q;
    pos = [Math.max(0, Math.min(W, x)), Math.max(0, Math.min(H, y))];
    document.getElementById('pp').innerHTML = pin(pos[0], pos[1]);
    k.disabled = false; k.textContent = 'Lock it in';
  }
  m.onpointerdown = function (e) { down = true; try { m.setPointerCapture(e.pointerId); } catch (x) {} put(e); };
  m.onpointermove = function (e) { if (down) put(e); };
  m.onpointerup = m.onpointercancel = function () { down = false; };
  function fin(left, gone) {
    if (done) return;
    done = true;
    cancelAnimationFrame(raf); clearTimeout(timer);
    document.removeEventListener('visibilitychange', hid);
    k.disabled = true; k.textContent = 'Checking';
    var p = pos && ll(pos[0], pos[1]);
    var body = { p_day: G.day, p_round: t.round, p_lat: p ? p[0] : null, p_lng: p ? p[1] : null, p_left: left, p_gone: !!gone };
    (function send() {
      ask('townies_lock', body).then(function (o) { G.rounds.push(o); G.total += o.points; if (o.link) G.link = o.link; reveal(o); },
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
  return '📍 *Townies No. ' + G.number + ': ' + G.theme + '*\n\n' + dots(G.rounds) + '\n*' + G.total.toLocaleString('en-IE') + '* out of 7,000\n🎯 ' + line +
    '\n\nThink you know Ireland better? You get the same seven towns:\n' + (link || HERE);
}
function end() {
  var txt = message();
  show('<div class="sign"><i>No. ' + G.number + ', ' + esc(G.theme) + '</i><b class="big">' + G.total + '</b><i>out of 7,000</i></div><p id="all" hidden></p><ul>' +
    G.rounds.map(function (o) { return '<li class="row"><span>' + esc(o.name) + (o.county ? '<br><small>Co. ' + esc(o.county) + '</small>' : '') + '</span><span>' + dist(o) + ' <b>+' + o.points + '</b></span></li>'; }).join('') +
    '</ul>' + (G.link ? '<p>' + esc(G.link) + '</p>' : '') + '<button id="sh">Share my score</button>' + leagueList() + '<button class="s" id="h">Back to start</button><p>Seven new ones tomorrow.</p>' + ABOUT);
  say(G.total + ' points out of 7,000.');
  on('h', home);
  on('sh', function () { share('sh', txt); });
  wireLeagues();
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

/* ---------- leagues ---------- */
var WRONG = {
  name_length: 'That one doesn’t fit. Nicknames are 2 to 14 letters, league names 2 to 30.',
  name_letters: 'Letters, numbers, emojis and the odd dash only, please.',
  name_rude: 'Ah here. Pick another name.',
  name_taken: 'Someone in the league has that nickname already. Try another.',
  too_many: 'That’s plenty of leagues for now.',
  league_full: 'That league is full.',
  no_league: 'That league link doesn’t work. Ask for a new one.'
};
function people(n) { return n === 1 ? '1 player' : n + ' players'; }
function leagueLink(l) { return HERE + '?league=' + l.code; }
function leagueList() {
  return '<h2>Leagues</h2>' + (MINE.leagues.length ? '' : '<p>Take on the family, the club or the office. Start a league and send them the link.</p>') +
    MINE.leagues.map(function (l, i) { return '<button class="s row" data-l="' + i + '"><span>' + esc(l.name) + '</span><small>' + people(l.members) + '</small></button>'; }).join('') +
    '<button class="s" id="nl">Start a league</button>';
}
function wireLeagues() {
  [].forEach.call(document.querySelectorAll('[data-l]'), function (b) { b.onclick = function () { league(MINE.leagues[b.getAttribute('data-l')]); }; });
  on('nl', startLeague);
}
function nameBox(hint) {
  return '<label>Your nickname<input id="nick" maxlength="200" autocomplete="nickname" value="' + esc(MINE.nickname || '') + '"></label><p>' + hint + ' <a href="privacy.html" target="_blank" rel="noopener">What we keep about you</a></p><p class="bad" id="bad" role="alert" hidden></p>';
}
/* Sends a form, and puts any problem under the boxes in plain English. */
function submit(fn, body, then) {
  var b = document.getElementById('go'), bad = document.getElementById('bad'), was = b.textContent;
  b.disabled = true; bad.hidden = true;
  ask(fn, body).then(function (l) {
    MINE.nickname = body.p_nickname.trim() || MINE.nickname;
    MINE.leagues = MINE.leagues.filter(function (x) { return x.code !== l.code; }).concat(l);
    then(l);
  }, function (e) {
    b.disabled = false; b.textContent = was;
    bad.textContent = WRONG[e.message] || 'Couldn’t reach the game. Try again.'; bad.hidden = false;
  });
}
function val(id) { return document.getElementById(id).value; }
function startLeague() {
  show('<h2>Start a league</h2><form id="f"><label>League name<input id="ln" maxlength="400" autocomplete="off" placeholder="The McGillycuddys"></label>' +
    nameBox('This is what the others will see. A nickname will do, no need for your full name.') +
    '<button id="go">Start the league</button></form><button class="s" id="h">Back to start</button>');
  document.getElementById('f').onsubmit = function (e) {
    e.preventDefault();
    submit('townies_start_league', { p_nickname: val('nick'), p_name: val('ln') }, league);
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
      submit('townies_join_league', { p_nickname: val('nick'), p_code: code }, league);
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
    return '<li class="row' + (r.you ? ' you' : '') + '"><span>' + (r.place ? r.place + '. ' : '') + esc(r.nickname) + (r.you ? ' (you)' : '') + '</span><span>' + right(r) + '</span></li>';
  }).join('') + '</ul>';
}
function league(l) {
  ask('townies_league', { p_code: l.code }).then(function (t) {
    var alone = t.today.length === 1;
    show('<div class="sign"><i>' + people(t.today.length) + '</i><b>' + esc(t.name) + '</b></div>' +
      (alone ? '<p>It’s just you so far. Send the link round and get the slagging started.</p>' : '') +
      '<button class="' + (alone ? '' : 's') + '" id="in">Invite people</button>' +
      '<h2>Today</h2>' + (t.open ? '' : '<p>Finish today’s seven to see the scores.</p>') +
      rows(t.today, function (r) { return r.points !== null ? '<b>' + r.points.toLocaleString('en-IE') + '</b>' : r.played ? 'Played' : 'Not yet'; }) +
      (t.open ? '<button id="sh">Share my score with the league</button>' : '<button id="a">' + (G.rounds.length ? 'Carry on' : 'Play today’s seven') + '</button>') +
      '<h2>This week</h2>' + (t.week.length ? rows(t.week, function (r) { return '<small>' + (r.days === 1 ? '1 day' : r.days + ' days') + '</small> <b>' + r.points.toLocaleString('en-IE') + '</b>'; })
        : '<p>No scores to show yet. It starts fresh every Monday.</p>') +
      '<button class="s" id="h">Back to start</button><button class="link" id="cn">Change my nickname</button><button class="link" id="lv">Leave this league</button>');
    on('in', function () { share('in', 'I’ve started a Townies league: ' + t.name + '.\nSeven Irish towns a day, 15 seconds to pin each one. Think you know your own country?\n' + leagueLink(t)); });
    on('sh', function () { share('sh', message(leagueLink(t))); });
    on('a', ready);
    on('h', home);
    on('cn', function () { rename(l); });
    on('lv', function () {
      show('<h2>Leave ' + esc(t.name) + '?</h2><p>You’ll come off the table. Your own scores are kept, and the invite link will get you back in.</p><button id="y">Leave</button><button class="s" id="n">Stay</button>');
      on('n', function () { league(l); });
      on('y', function () { ask('townies_leave_league', { p_code: l.code }).then(home, function () { stuck(home); }); });
    });
  }, function (e) { if (e.said) home(); else stuck(function () { league(l); }); });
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
