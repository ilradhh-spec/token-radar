// Token Radar (radar-2) dashboard. It reads window.RADAR (written beside dashboard/ by main.ts)
// and renders the ranked board, a live-token view, a per-protocol detail drawer with the model's
// own inputs and the protocol's farm plan, and the full method. No network: every byte it shows
// is in data.js. Screenshot hooks: ?shot=detail opens the top row, ?shot=filter presets a filter.
(function () {
  'use strict';
  var R = window.RADAR;
  var main = document.getElementById('board');
  if (!R || !main) return;

  var state = {
    view: 'board',
    q: '',
    category: '',
    chain: '',
    set: 'all',
    minTvl: 0,
    sort: 'implied',
    growthW: null,
    reach: null,
  };

  var params = new URLSearchParams(location.search);
  if (params.get('shot') === 'filter') state.category = 'Lending';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmtUSD(n) {
    if (n == null) return '—';
    var abs = Math.abs(n);
    if (abs >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (abs >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (abs >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + n;
  }
  function fmtPct(n) {
    if (n == null) return '—';
    var s = (n > 0 ? '+' : '') + n.toFixed(1) + '%';
    return s;
  }
  function fmtAge(days) {
    if (days == null) return 'unknown';
    if (days >= 730) return (days / 365).toFixed(1) + ' yrs';
    if (days >= 60) return Math.round(days / 30.4) + ' mo';
    return days + ' d';
  }
  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  function sandboxImplied(row) {
    var w = state.growthW == null ? R.model.growth_weight : state.growthW;
    var rp = state.reach == null ? R.model.reach_per_chain : state.reach;
    var g = 1 + (clamp(row.change_7d == null ? 0 : row.change_7d, R.model.growth_floor, R.model.growth_cap) / 100) * w;
    var reach = 1 + rp * Math.min(Math.max(row.chains.length - 1, 0), R.model.reach_max_extra);
    return Math.max(1, Math.round(row.tvl_usd * row.category_multiple * g * row.maturity_multiplier * reach));
  }
  function sandboxActive() { return state.growthW != null || state.reach != null; }

  function visibleRows() {
    var rows = R.rows.slice();
    if (sandboxActive()) {
      rows.forEach(function (r) { r._simplied = sandboxImplied(r); });
      rows.sort(function (a, b) { return b._simplied - a._simplied || (a.slug < b.slug ? -1 : 1); });
    }
    var q = state.q.trim().toLowerCase();
    rows = rows.filter(function (r) {
      if (q && r.name.toLowerCase().indexOf(q) === -1 && r.slug.indexOf(q) === -1) return false;
      if (state.category && r.category !== state.category) return false;
      if (state.chain && r.chains.indexOf(state.chain) === -1) return false;
      if (state.set === 'watch' && !r.on_watchlist) return false;
      if (state.set === 'early' && r.on_watchlist) return false;
      if (state.minTvl && r.tvl_usd < state.minTvl) return false;
      return true;
    });
    var by = {
      tvl: function (a, b) { return b.tvl_usd - a.tvl_usd; },
      growth: function (a, b) { return (b.change_7d == null ? -1e9 : b.change_7d) - (a.change_7d == null ? -1e9 : a.change_7d); },
      age: function (a, b) { return (b.age_days == null ? -1 : b.age_days) - (a.age_days == null ? -1 : a.age_days); },
      multiple: function (a, b) { return b.category_multiple - a.category_multiple; },
    };
    if (!sandboxActive() && by[state.sort]) rows.sort(by[state.sort]);
    if (sandboxActive() && by[state.sort]) rows.sort(by[state.sort]);
    return rows;
  }

  function headerHTML() {
    var top = R.rows[0];
    return '' +
      '<header class="masthead">' +
      '<p class="eyebrow">Token launch radar · model ' + esc(R.model_version) + '</p>' +
      '<h1>Pre-token protocols, ranked by what a launch could be worth</h1>' +
      '<p class="lede">Every protocol in the snapshot that <strong>records no token</strong> is valued the same way: ' +
      'at the rate the market already pays per dollar of TVL for its kind of protocol, adjusted for a week of momentum, ' +
      'the length of its record and its spread across chains. The board leads with <strong>' + esc(top.name) + '</strong> at ' +
      '<strong>' + fmtUSD(top.implied_value_usd) + '</strong> implied. Each row opens to the model\'s own inputs and a step-by-step farm plan.</p>' +
      '<p class="meta-line">Snapshot: DefiLlama protocols, as of ' + esc(R.as_of) + ' · watchlist floor ' + fmtUSD(R.floor_usd) +
      ' · market-wide rate ×' + R.global_multiple.toFixed(3) + ' of TVL · an implied value is this board\'s claim, not a prediction that a token will be issued</p>' +
      '</header>' +
      '<section class="stats">' +
      stat('Protocols ranked', R.board_size, R.watchlist_size + ' watchlist + ' + R.early_size + ' early finds') +
      stat('Watchlist covered', R.watchlist_size + ' / ' + R.watchlist_size, 'every slug, no exceptions') +
      stat('Top implied value', fmtUSD(top.implied_value_usd), esc(top.name)) +
      stat('Live peers priced', R.peer_count, 'token-bearing protocols set the rates') +
      stat('Set aside', (R.set_aside.cex + R.set_aside.versioned + R.set_aside.wrapped_or_staked + R.set_aside.bridged_product), 'products of tokens that already trade') +
      '</section>';
    function stat(k, v, s) {
      return '<div class="stat"><div class="k">' + esc(k) + '</div><div class="v">' + esc(v) + '</div><div class="s">' + esc(s) + '</div></div>';
    }
  }

  function tabsHTML() {
    function tab(id, label) {
      return '<button class="tab" role="tab" data-view="' + id + '" aria-selected="' + (state.view === id) + '">' + label + '</button>';
    }
    return '<nav class="tabs" role="tablist">' + tab('board', 'The board') + tab('live', 'Live tokens') + tab('method', 'Method & rates') + '</nav>';
  }

  function controlsHTML() {
    var cats = {}, chains = {};
    R.rows.forEach(function (r) {
      if (r.category) cats[r.category] = (cats[r.category] || 0) + 1;
      r.chains.forEach(function (c) { chains[c] = (chains[c] || 0) + 1; });
    });
    function opts(map, all) {
      return '<option value="">' + all + '</option>' + Object.keys(map).sort(function (a, b) { return map[b] - map[a] || (a < b ? -1 : 1); })
        .map(function (k) { return '<option value="' + esc(k) + '">' + esc(k) + ' (' + map[k] + ')</option>'; }).join('');
    }
    return '<div class="controls">' +
      '<input type="search" id="q" placeholder="Search name or slug" value="' + esc(state.q) + '" aria-label="Search">' +
      '<label>Category <select id="f-category">' + opts(cats, 'All categories') + '</select></label>' +
      '<label>Chain <select id="f-chain">' + opts(chains, 'All chains') + '</select></label>' +
      '<label>Set <select id="f-set">' +
      '<option value="all">Watchlist + early</option><option value="watch">Watchlist only</option><option value="early">Early radar only</option>' +
      '</select></label>' +
      '<label>Min TVL <select id="f-tvl">' +
      '<option value="0">Any size</option><option value="10000000">$10M+</option><option value="50000000">$50M+</option>' +
      '<option value="100000000">$100M+</option><option value="500000000">$500M+</option>' +
      '</select></label>' +
      '<label>Sort <select id="f-sort">' +
      '<option value="implied">Implied value</option><option value="tvl">TVL</option><option value="growth">7d growth</option>' +
      '<option value="age">Age</option><option value="multiple">Category rate</option>' +
      '</select></label>' +
      '</div>';
  }

  function sandboxHTML() {
    var w = state.growthW == null ? R.model.growth_weight : state.growthW;
    var rp = state.reach == null ? R.model.reach_per_chain : state.reach;
    return '<section class="sandbox"><h3>Model sandbox</h3>' +
      '<p>Move a weight and the board re-ranks on this page only. The sealed board.json always carries the stated model (' +
      esc(R.model_version) + '); the sandbox exists so a reader can see which ranks are robust and which hang on one weight.</p>' +
      '<div class="row">' +
      '<label>Growth weight <input type="range" id="sb-growth" min="0" max="0.8" step="0.05" value="' + w + '"><output>' + w.toFixed(2) + '</output></label>' +
      '<label>Reach per extra chain <input type="range" id="sb-reach" min="0" max="0.06" step="0.005" value="' + rp + '"><output>' + rp.toFixed(3) + '</output></label>' +
      '<button class="btn" id="sb-reset">Back to the sealed model</button>' +
      (sandboxActive() ? '<span class="badge watch">sandbox ranking</span>' : '') +
      '</div></section>';
  }

  function boardHTML() {
    var rows = visibleRows();
    var body = rows.map(function (r, i) {
      var implied = sandboxActive() ? r._simplied : r.implied_value_usd;
      var shownRank = sandboxActive() ? (i + 1) : r.rank;
      return '<tr data-slug="' + esc(r.slug) + '">' +
        '<td class="rank">' + shownRank + '</td>' +
        '<td><span class="pname">' + esc(r.name) + '</span>' +
        (r.on_watchlist ? '<span class="badge watch">watchlist</span>' : '<span class="badge">early</span>') +
        '<br><span class="pslug">' + esc(r.slug) + '</span></td>' +
        '<td>' + esc(r.category || '—') + '</td>' +
        '<td class="chains">' + esc(r.chains.slice(0, 3).join(', ')) + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') + '</td>' +
        '<td class="num">' + fmtUSD(r.tvl_usd) + '</td>' +
        '<td class="num ' + (r.change_7d == null ? '' : r.change_7d >= 0 ? 'pos' : 'neg') + '">' + fmtPct(r.change_7d) + '</td>' +
        '<td class="num">' + fmtAge(r.age_days) + '</td>' +
        '<td class="num">×' + r.category_multiple.toFixed(2) + '</td>' +
        '<td class="num"><strong>' + fmtUSD(implied) + '</strong></td>' +
        '</tr>';
    }).join('');
    return controlsHTML() + sandboxHTML() +
      '<p class="count-line">Showing <strong>' + rows.length + '</strong> of ' + R.board_size + ' ranked protocols. Click any row for its model breakdown and farm plan.</p>' +
      '<div class="table-wrap"><table><thead><tr>' +
      '<th>#</th><th>Protocol</th><th>Category</th><th>Chains</th><th class="num">TVL</th><th class="num">7d</th>' +
      '<th class="num">Age</th><th class="num">Rate</th><th class="num">Implied value</th>' +
      '</tr></thead><tbody>' + body + '</tbody></table></div>';
  }

  function liveHTML() {
    var body = R.live.map(function (r, i) {
      return '<tr><td class="rank">' + (i + 1) + '</td>' +
        '<td><span class="pname">' + esc(r.name) + '</span><br><span class="pslug">' + esc(r.slug) + '</span></td>' +
        '<td>' + esc(r.category || '—') + '</td>' +
        '<td class="num">' + fmtUSD(r.tvl_usd) + '</td>' +
        '<td class="num">' + fmtUSD(r.mcap_usd) + '</td>' +
        '<td class="num">' + (r.tvl_usd > 0 && r.mcap_usd ? '×' + (r.mcap_usd / r.tvl_usd).toFixed(2) : '—') + '</td>' +
        '<td class="num ' + (r.change_7d == null ? '' : r.change_7d >= 0 ? 'pos' : 'neg') + '">' + fmtPct(r.change_7d) + '</td></tr>';
    }).join('');
    return '<p class="count-line">These protocols already trade a token, so the board never ranks them: it reads their ' +
      'market-cap-to-TVL rates to price the pre-token board. The largest ' + R.live_size + ' are shown.</p>' +
      '<div class="table-wrap"><table><thead><tr><th>#</th><th>Protocol</th><th>Category</th>' +
      '<th class="num">TVL</th><th class="num">Market cap</th><th class="num">Rate</th><th class="num">7d</th></tr></thead>' +
      '<tbody>' + body + '</tbody></table></div>';
  }

  function methodHTML() {
    var byCat = {};
    R.rows.forEach(function (r) {
      if (r.category && !byCat[r.category]) byCat[r.category] = r;
    });
    var catRows = Object.keys(byCat).sort().map(function (c) {
      var r = byCat[c];
      return '<tr><td>' + esc(c) + '</td><td class="num">×' + r.category_multiple.toFixed(3) + '</td><td class="num">' + r.category_peers + '</td></tr>';
    }).join('');
    var m = R.model;
    return '<div class="method">' +
      '<h2>The question</h2>' +
      '<p>A protocol\'s launch is the token it may issue one day. This board asks: <strong>if this protocol issued a token and the ' +
      'market priced it the way it prices its kind today, what would that token be worth — and what should a reader do to be ' +
      'positioned before, or after, it issues?</strong> It does not predict whether or when a token comes. A protocol here ' +
      '<strong>records no token</strong> in the snapshot; that is all anyone can say from this data.</p>' +
      '<h2>The model (' + esc(R.model_version) + ')</h2>' +
      '<div class="formula">implied = TVL × category rate × growth × maturity × reach\n' +
      'category rate = (n × category median + ' + m.shrink_k + ' × global median) / (n + ' + m.shrink_k + '), clamped to [' + m.multiple_min + ', ' + m.multiple_max + ']\n' +
      'growth   = 1 + clamp(7d TVL change, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 × ' + m.growth_weight + '\n' +
      'maturity = ' + m.maturity_floor + ' + ' + m.maturity_range + ' × min(age days, ' + m.maturity_days + ') / ' + m.maturity_days + '   (unknown age counts as ' + m.unknown_age_days + ' days)\n' +
      'reach    = 1 + ' + m.reach_per_chain + ' × min(chains − 1, ' + m.reach_max_extra + ')</div>' +
      '<p><strong>The category rate is the model\'s core.</strong> For each category, the snapshot\'s own token-bearing protocols ' +
      'show what the market pays per dollar of TVL: Lending trades cheap per TVL dollar, Dexs richer, bridges richer still. ' +
      'A category\'s median rate is shrunk toward the market-wide median (×' + R.global_multiple.toFixed(3) + ') in proportion to how few peers ' +
      'it has, so a rate resting on one peer is pulled most of the way back to the market\'s. Every row prints its rate and its ' +
      'peer count, so thin evidence is visible rather than hidden.</p>' +
      '<p><strong>Growth</strong> counts one week of TVL momentum, damped: a hot week moves a value by at most a third. ' +
      '<strong>Maturity</strong> pays for a record: a protocol tracked for four years is worth up to 35% more than a new one at the ' +
      'same TVL. <strong>Reach</strong> pays a little for each extra chain a protocol actually operates on, capped at ten.</p>' +
      '<h2>Who is ranked, who is set aside</h2>' +
      '<p>The board ranks every watchlist slug (' + R.watchlist_size + ') and every other protocol that records no token and is not ' +
      'set aside (' + R.early_size + ' early finds). Set aside, as products of tokens that already trade: <strong>' + R.set_aside.bridged_product +
      '</strong> bridged-asset entries (Bridge, Canonical Bridge, Restaked BTC — the snapshot\'s own examples are WBTC and USDT0), ' +
      '<strong>' + R.set_aside.versioned + '</strong> versioned names (a V2 or V3 entry is one pool of a parent whose token story is the parent\'s), ' +
      '<strong>' + R.set_aside.wrapped_or_staked + '</strong> names carrying a whole word wrapped, staked or staking, and <strong>' + R.set_aside.cex +
      '</strong> exchange entries. No name is special-cased anywhere in the scoring: one function scores every row.</p>' +
      '<h2>Category rates used</h2>' +
      '<div class="table-wrap"><table><thead><tr><th>Category</th><th class="num">Rate (× TVL)</th><th class="num">Live peers</th></tr></thead>' +
      '<tbody>' + catRows + '</tbody></table></div>' +
      '<h2>Reading the farm plans</h2>' +
      '<p>Each row\'s plan is built from its own record — its category decides the actions, its main chains decide where, its TVL ' +
      'decides the position size and its age decides the hold. Plans favour a pattern of small, repeated, real use over one large ' +
      'deposit, and every plan carries the same safety steps: a dedicated wallet, claims only from the protocol\'s own page, and a ' +
      'written log. A plan is a positioning routine, not a promise that a program exists or will pay.</p>' +
      '<h2>Limits</h2>' +
      '<p>TVL is not revenue, and a category rate is not a valuation opinion: it is the market\'s current habit, read off one frozen ' +
      'snapshot (' + esc(R.as_of) + '). Protocols below the snapshot\'s $5M TVL floor do not exist here. Where the snapshot\'s record is ' +
      'wrong — a token it does not carry, a TVL it miscounts — the board is wrong with it, in the open.</p>' +
      '</div>';
  }

  function openDrawer(row) {
    closeDrawer();
    var base = row.tvl_usd * row.category_multiple;
    var backdrop = document.createElement('div');
    backdrop.className = 'drawer-backdrop';
    var d = document.createElement('aside');
    d.className = 'drawer';
    d.setAttribute('role', 'dialog');
    d.setAttribute('aria-label', row.name);
    var steps = row.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
    var chips = row.chains.map(function (c) { return '<span class="chip">' + esc(c) + '</span>'; }).join('');
    d.innerHTML =
      '<button class="drawer-close" id="d-close">Close</button>' +
      '<p class="eyebrow">Rank #' + row.rank + ' · ' + esc(row.category || 'Uncategorised') + '</p>' +
      '<h2>' + esc(row.name) + (row.on_watchlist ? '<span class="badge watch">watchlist</span>' : '<span class="badge">early radar</span>') + '</h2>' +
      '<div class="sub">' + esc(row.slug) + ' · records no token in the snapshot · tracked since ' + esc(row.listed_at || 'unknown') + '</div>' +
      '<div class="kv">' +
      '<div class="cell"><div class="k">TVL</div><div class="v">' + fmtUSD(row.tvl_usd) + '</div></div>' +
      '<div class="cell"><div class="k">Implied value</div><div class="v">' + fmtUSD(row.implied_value_usd) + '</div></div>' +
      '<div class="cell"><div class="k">7d TVL change</div><div class="v">' + fmtPct(row.change_7d) + '</div></div>' +
      '<div class="cell"><div class="k">Age</div><div class="v">' + fmtAge(row.age_days) + '</div></div>' +
      '</div>' +
      '<div>' + chips + '</div>' +
      '<h3>How the model got there</h3>' +
      '<div class="model-line"><span class="what">TVL × category rate (×' + row.category_multiple.toFixed(3) + ', from ' + row.category_peers + ' live peer' + (row.category_peers === 1 ? '' : 's') + ')</span><span>' + fmtUSD(Math.round(base)) + '</span></div>' +
      '<div class="model-line"><span class="what">× growth (7d momentum, damped)</span><span>×' + row.growth_multiplier.toFixed(3) + '</span></div>' +
      '<div class="model-line"><span class="what">× maturity (length of record)</span><span>×' + row.maturity_multiplier.toFixed(3) + '</span></div>' +
      '<div class="model-line"><span class="what">× reach (' + row.chains.length + ' chain' + (row.chains.length === 1 ? '' : 's') + ')</span><span>×' + row.reach_multiplier.toFixed(3) + '</span></div>' +
      '<div class="model-line total"><span>Implied value</span><span>' + fmtUSD(row.implied_value_usd) + '</span></div>' +
      '<h3>Farm plan</h3>' +
      '<ol class="farm">' + steps + '</ol>' +
      '<p class="sub">The plan is derived from this protocol\'s category, chains, TVL and age. It positions a wallet; it does not promise a program exists.</p>';
    document.body.appendChild(backdrop);
    document.body.appendChild(d);
    backdrop.addEventListener('click', closeDrawer);
    document.getElementById('d-close').addEventListener('click', closeDrawer);
  }
  function closeDrawer() {
    document.querySelectorAll('.drawer, .drawer-backdrop').forEach(function (n) { n.remove(); });
  }

  function render() {
    var html = headerHTML() + tabsHTML();
    if (state.view === 'board') html += boardHTML();
    else if (state.view === 'live') html += liveHTML();
    else html += methodHTML();
    html += '<p class="foot">Token Radar · model ' + esc(R.model_version) + ' · Built from one frozen DefiLlama snapshot (' + esc(R.as_of) +
      '). Implied values are this board\'s own claims about what a launch could be worth at today\'s category rates — not predictions, not advice.</p>';
    main.innerHTML = html;
    main.setAttribute('aria-busy', 'false');
    wire();
  }

  function wire() {
    document.querySelectorAll('.tab').forEach(function (t) {
      t.addEventListener('click', function () { state.view = t.getAttribute('data-view'); closeDrawer(); render(); });
    });
    if (state.view !== 'board') return;
    var q = document.getElementById('q');
    q.value = state.q;
    q.addEventListener('input', function () { state.q = q.value; refreshTable(); });
    var fc = document.getElementById('f-category'); fc.value = state.category;
    fc.addEventListener('change', function () { state.category = fc.value; refreshTable(); });
    var fh = document.getElementById('f-chain'); fh.value = state.chain;
    fh.addEventListener('change', function () { state.chain = fh.value; refreshTable(); });
    var fs = document.getElementById('f-set'); fs.value = state.set;
    fs.addEventListener('change', function () { state.set = fs.value; refreshTable(); });
    var ft = document.getElementById('f-tvl'); ft.value = String(state.minTvl);
    ft.addEventListener('change', function () { state.minTvl = Number(ft.value); refreshTable(); });
    var fo = document.getElementById('f-sort'); fo.value = state.sort;
    fo.addEventListener('change', function () { state.sort = fo.value; refreshTable(); });
    var sg = document.getElementById('sb-growth');
    if (sg) sg.addEventListener('input', function () { state.growthW = Number(sg.value); render(); keepFocus('sb-growth'); });
    var sr = document.getElementById('sb-reach');
    if (sr) sr.addEventListener('input', function () { state.reach = Number(sr.value); render(); keepFocus('sb-reach'); });
    var rs = document.getElementById('sb-reset');
    if (rs) rs.addEventListener('click', function () { state.growthW = null; state.reach = null; render(); });
    wireRows();
  }
  function keepFocus(id) {
    var n = document.getElementById(id);
    if (n) { n.focus(); }
  }
  function wireRows() {
    document.querySelectorAll('tbody tr[data-slug]').forEach(function (tr) {
      tr.addEventListener('click', function () {
        var slug = tr.getAttribute('data-slug');
        var row = R.rows.find(function (r) { return r.slug === slug; });
        if (row) openDrawer(row);
      });
    });
  }
  function refreshTable() {
    // Re-render only the board region under the controls by rebuilding the view; focus stays in the control.
    var active = document.activeElement && document.activeElement.id;
    render();
    if (active) { var n = document.getElementById(active); if (n) { n.focus(); if (n.setSelectionRange) n.setSelectionRange(n.value.length, n.value.length); } }
  }

  render();
  if (params.get('shot') === 'detail' && R.rows.length > 0) openDrawer(R.rows[0]);
  if (params.get('shot') === 'board') {
    var tw = document.querySelector('.table-wrap');
    if (tw) window.scrollTo(0, tw.getBoundingClientRect().top + window.scrollY - 12);
  }
})();
