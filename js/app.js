/*
 * Interface do aplicativo.
 * - Aberto como página no Claude: os dados ficam num banco compartilhado (capacidade `db`),
 *   então todas as pessoas com acesso veem e alteram a mesma despensa, ao vivo.
 * - Aberto direto no navegador (ex.: GitHub Pages): os dados ficam no próprio navegador.
 */
(function () {
  'use strict';

  const C = window.Core;
  const STORAGE_KEY = 'minha-despensa-v1';
  const BUILTIN = window.DefaultRecipes.build(C);

  const DEFAULT_SETTINGS = { basics: ['Sal', 'Água', 'Pimenta-do-reino'], soonDays: 3 };

  // ---------------------------------------------------------------------------
  // Estado
  // ---------------------------------------------------------------------------
  function emptyState() {
    return { version: 1, items: [], customRecipes: [], hiddenRecipes: [], shopping: [], history: [], settings: { ...DEFAULT_SETTINGS } };
  }

  function loadLocal() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return emptyState();
      const s = JSON.parse(raw);
      return { ...emptyState(), ...s, settings: { ...DEFAULT_SETTINGS, ...(s.settings || {}) } };
    } catch (e) {
      return emptyState();
    }
  }

  let state = emptyState();
  // 'loading' → aguardando o banco; 'cloud' → banco compartilhado; 'local' → só neste navegador
  const store = { mode: 'loading', db: null, myId: null, readOnly: false, stale: false, sample: null, downloads: null, user: null };

  // Coleções do banco ↔ listas do estado. Cada item vira um documento próprio, para que duas
  // pessoas mexendo ao mesmo tempo não apaguem as alterações uma da outra.
  const COLLECTIONS = { items: 'items', customRecipes: 'recipes', shopping: 'shopping', history: 'history' };
  const SORTERS = {
    items: (a, b) => (a.addedAt || '') < (b.addedAt || '') ? -1 : 1,
    customRecipes: (a, b) => (a.name || '').localeCompare(b.name || '', 'pt-BR'),
    shopping: (a, b) => (a.createdAt || '') < (b.createdAt || '') ? -1 : 1,
    history: (a, b) => (a.date || '') < (b.date || '') ? 1 : -1,
  };
  const synced = { items: new Map(), customRecipes: new Map(), shopping: new Map(), history: new Map(), settings: '' };
  const settingsDoc = () => JSON.stringify({ ...state.settings, hiddenRecipes: state.hiddenRecipes });

  // Fila de escrita: uma gravação por vez, na ordem em que aconteceram.
  let writeChain = Promise.resolve();
  function enqueue(fn) {
    writeChain = writeChain.then(fn).catch((e) => {
      if (e && e.code === 'invalid_argument') {
        store.readOnly = true;
        toast('Você só tem permissão para ver esta despensa.');
        render();
      } else if (e && e.code === 'quota_exceeded') toast('O banco de dados está cheio. Apague itens antigos do histórico.');
      else toast('Não foi possível salvar agora. Tente de novo em instantes.');
    });
  }

  function syncCloud() {
    for (const [key, coll] of Object.entries(COLLECTIONS)) {
      const current = new Map(state[key].map((o) => [o.id, o]));
      for (const [id, obj] of current) {
        const json = JSON.stringify(obj);
        if (synced[key].get(id) !== json) {
          synced[key].set(id, json);
          const body = JSON.parse(json);
          enqueue(() => store.db.doc(`${coll}/${id}`).set(body));
        }
      }
      for (const id of [...synced[key].keys()]) {
        if (!current.has(id)) {
          synced[key].delete(id);
          enqueue(() => store.db.doc(`${coll}/${id}`).delete());
        }
      }
    }
    const s = settingsDoc();
    if (s !== synced.settings) {
      synced.settings = s;
      const body = JSON.parse(s);
      enqueue(() => store.db.doc('settings/main').set(body));
    }
  }

  function save() {
    if (store.mode === 'cloud') return syncCloud();
    if (store.mode !== 'local') return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      toast('Não foi possível salvar neste navegador. Faça um backup em "Mais".');
    }
  }

  function startCloud(db) {
    store.mode = 'cloud';
    store.db = db;
    const pending = new Set([...Object.keys(COLLECTIONS), 'settings']);
    const loaded = (key, snapMeta) => {
      if (snapMeta && snapMeta.fromCache) return;
      pending.delete(key);
      if (!pending.size) { clearTimeout(timer); store.stale = false; }
    };
    const timer = setTimeout(() => { store.stale = true; scheduleRender(); }, 10000);
    for (const [key, coll] of Object.entries(COLLECTIONS)) {
      db.collection(coll).onSnapshot(
        (snap) => {
          const list = snap.docs.map((d) => ({ ...JSON.parse(JSON.stringify(d.data())), id: d.id }));
          state[key] = list.sort(SORTERS[key]);
          synced[key] = new Map(list.map((o) => [o.id, JSON.stringify(o)]));
          loaded(key, snap.metadata);
          scheduleRender();
        },
        () => { store.stale = true; scheduleRender(); },
      );
    }
    db.doc('settings/main').onSnapshot(
      (snap) => {
        const d = snap.exists ? snap.data() : {};
        state.settings = { ...DEFAULT_SETTINGS, basics: d.basics || DEFAULT_SETTINGS.basics, soonDays: d.soonDays || DEFAULT_SETTINGS.soonDays };
        state.hiddenRecipes = Array.isArray(d.hiddenRecipes) ? [...d.hiddenRecipes] : [];
        synced.settings = snap.exists ? settingsDoc() : synced.settings;
        loaded('settings', snap.metadata);
        scheduleRender();
      },
      () => { store.stale = true; scheduleRender(); },
    );
  }

  function startLocal() {
    store.mode = 'local';
    state = loadLocal();
    render();
  }

  async function boot() {
    render();
    if (!window.claude || typeof window.claude.use !== 'function') return startLocal();
    const [db, user, sample, downloads] = await Promise.all(
      ['db', 'user', 'sample', 'downloads'].map((n) => window.claude.use(n).catch(() => null)),
    );
    store.user = user;
    store.sample = sample;
    store.downloads = downloads;
    if (!db) return startLocal();
    if (user) {
      store.myId = await user.id();
      if ((await user.can('data.write')) === false) store.readOnly = true;
    }
    startCloud(db);
    render();
  }

  // Várias atualizações do banco chegando juntas viram uma só renderização.
  let renderQueued = false;
  function scheduleRender() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(() => { renderQueued = false; render(); });
  }

  const ui = {
    tab: (location.hash || '#inicio').slice(1),
    stock: { q: '', loc: 'todos', sort: 'validade' },
    recipes: { q: '', filter: 'pode', category: 'todas' },
  };

  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const today = () => C.todayISO();
  const nowISO = () => new Date().toISOString();

  function allRecipes() {
    const hidden = new Set(state.hiddenRecipes);
    return BUILTIN.filter((r) => !hidden.has(r.id)).concat(state.customRecipes);
  }
  const findRecipe = (id) => BUILTIN.find((r) => r.id === id) || state.customRecipes.find((r) => r.id === id);

  function addHistory(type, text) {
    state.history.unshift({ id: uid(), date: nowISO(), type, text, ...(store.myId ? { by: store.myId } : {}) });
    state.history = state.history.slice(0, 300);
  }

  function addToShopping(name, qty = 0, unit = 'un', forRecipe = '') {
    const key = C.itemKey(name);
    const existing = state.shopping.find((s) => !s.done && C.itemKey(s.name) === key);
    if (existing) return false;
    state.shopping.push({ id: uid(), name, qty, unit, done: false, createdAt: nowISO(), ...(forRecipe ? { forRecipe } : {}) });
    return true;
  }

  // Adiciona ao estoque, somando a um lote idêntico (mesmo produto, unidade, validade e local).
  function addItem(data) {
    const key = C.itemKey(data.name);
    const same = state.items.find(
      (i) => C.itemKey(i.name) === key && i.unit === data.unit && (i.expiry || '') === (data.expiry || '') && i.location === data.location,
    );
    if (same) same.quantity = C.round(same.quantity + data.quantity);
    else state.items.push({ id: uid(), addedAt: nowISO(), ...data });
  }

  // ---------------------------------------------------------------------------
  // Utilidades de interface
  // ---------------------------------------------------------------------------
  const $ = (sel, el = document) => el.querySelector(sel);
  const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
  }

  function formatDate(iso) {
    if (!iso) return '';
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
  }

  const unitOptions = (selected, units = C.STOCK_UNITS) =>
    units.map((u) => `<option value="${u}" ${u === selected ? 'selected' : ''}>${esc(C.UNITS[u].label)}</option>`).join('');

  const locationOptions = (selected) =>
    Object.entries(C.LOCATIONS).map(([k, v]) => `<option value="${k}" ${k === selected ? 'selected' : ''}>${v}</option>`).join('');

  // Ícones (traço simples, herdam a cor do texto)
  const ICONS = {
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
    box: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5"/><path d="M12 13v8"/>',
    chef: '<path d="M6 13.9A4 4 0 0 1 7.2 6.1a5 5 0 0 1 9.6 0A4 4 0 0 1 18 13.9V20H6z"/><path d="M6 17h12"/>',
    cart: '<circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2 3h3l2.6 12.4a1 1 0 0 0 1 .8h9.7a1 1 0 0 0 1-.8L21 7H6"/>',
    sliders: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6.5 6.5 0 0 1 3.5 6"/>',
    alert: '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17h.01"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    check: '<path d="m5 12 5 5 9-10"/>',
    pencil: '<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
    minus: '<path d="M5 12h14"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="3.5" cy="6" r=".6"/><circle cx="3.5" cy="12" r=".6"/><circle cx="3.5" cy="18" r=".6"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
    history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>',
    sparkle: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
    share: '<circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="m8.2 10.8 7.6-4.4M8.2 13.2l7.6 4.4"/>',
    arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  };
  const icon = (name, cls = 'i') =>
    `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;

  // Emoji de cada alimento, escolhido pelas palavras do nome (as mais específicas primeiro).
  const FOOD_EMOJI = [
    [['escova dente', 'creme dental', 'pasta dente', 'fio dental', 'enxaguante bucal'], '🪥'],
    [['shampoo', 'xampu', 'condicionador', 'sabonete liquido', 'hidratante', 'protetor solar', 'desodorante', 'perfume'], '🧴'],
    [['sabonete'], '🧼'], [['absorvente', 'algodao', 'cotonete', 'fralda', 'lenco umedecido'], '🩹'],
    [['barbeador', 'lamina', 'gilete', 'aparelho barbear'], '🪒'],
    [['agua sanitaria', 'alvejante', 'desinfetante', 'amaciante', 'limpador', 'multiuso', 'alcool', 'lustra movel'], '🧴'],
    [['detergente', 'sabao', 'lava louca', 'lava roupa'], '🧼'],
    [['esponja', 'pano', 'flanela', 'vassoura', 'rodo'], '🧽'],
    [['saco lixo', 'luva'], '🧤'], [['papel higienico', 'papel toalha', 'guardanapo'], '🧻'],
    [['condensado', 'creme leite', 'extrato', 'molho'], '🥫'],
    [['leite coco', 'coco'], '🥥'], [['iogurte', 'requeijao'], '🥣'], [['manteiga', 'margarina'], '🧈'],
    [['ovo'], '🥚'], [['leite'], '🥛'], [['queijo', 'mussarela', 'parmesao'], '🧀'],
    [['tomate'], '🍅'], [['cenoura'], '🥕'], [['cebola'], '🧅'], [['alho'], '🧄'],
    [['batata', 'mandioca', 'aipim', 'inhame'], '🥔'], [['banana'], '🍌'], [['maca'], '🍎'], [['limao'], '🍋'],
    [['laranja', 'tangerina', 'mexerica'], '🍊'], [['uva'], '🍇'], [['morango'], '🍓'], [['abacaxi'], '🍍'],
    [['melancia'], '🍉'], [['manga', 'maracuja', 'mamao'], '🥭'], [['abacate'], '🥑'], [['pera'], '🍐'],
    [['alface', 'couve', 'rucula', 'espinafre', 'repolho'], '🥬'], [['brocolis', 'couve flor'], '🥦'],
    [['pimentao'], '🫑'], [['pepino', 'abobrinha', 'chuchu'], '🥒'], [['milho', 'flocao', 'cuscuz', 'fuba'], '🌽'],
    [['ervilha', 'vagem'], '🫛'], [['champignon', 'cogumelo'], '🍄'], [['berinjela'], '🍆'],
    [['arroz'], '🍚'], [['feijao', 'lentilha', 'grao bico'], '🫘'], [['macarrao', 'espaguete', 'penne', 'lasanha', 'talharim'], '🍝'],
    [['farinha', 'trigo', 'aveia', 'polvilho', 'tapioca', 'goma'], '🌾'], [['pao', 'torrada'], '🍞'],
    [['frango', 'peito', 'coxa', 'sobrecoxa', 'asa'], '🍗'], [['carne', 'bife', 'patinho', 'acem', 'alcatra', 'musculo', 'costela'], '🥩'],
    [['bacon', 'presunto', 'peito peru'], '🥓'], [['linguica', 'calabresa', 'salsicha'], '🌭'],
    [['peixe', 'tilapia', 'salmao', 'atum', 'sardinha', 'bacalhau'], '🐟'], [['camarao'], '🦐'],
    [['chocolate', 'achocolatado', 'cacau', 'granulado'], '🍫'], [['acucar', 'adocante'], '🍬'], [['mel'], '🍯'],
    [['sal'], '🧂'], [['oleo', 'azeite'], '🫒'], [['cafe', 'filtro', 'capsula'], '☕'], [['cha'], '🍵'], [['fermento'], '🧁'],
    [['biscoito', 'bolacha'], '🍪'], [['suco'], '🧃'], [['refrigerante'], '🥤'], [['agua'], '💧'],
    [['vinho'], '🍷'], [['cerveja'], '🍺'], [['sorvete'], '🍨'], [['pimenta'], '🌶️'],
    [['cheiro verde', 'salsa', 'cebolinha', 'manjericao', 'alecrim', 'louro', 'oregano', 'coentro'], '🌿'],
    [['ketchup', 'mostarda', 'maionese', 'shoyu', 'vinagre'], '🥫'],
  ].map(([keys, emoji]) => [keys.map((k) => C.tokens(k)), emoji]);

  function foodEmoji(name) {
    const tk = C.tokens(name);
    const set = new Set(tk);
    for (const [keys, emoji] of FOOD_EMOJI) {
      if (keys.some((k) => k.every((t) => set.has(t)))) return emoji;
    }
    return '🛒';
  }

  const RECIPE_EMOJI_BY_CATEGORY = { 'Doce': '🍰', 'Sopa': '🍲', 'Salada': '🥗', 'Café da manhã': '☕', 'Lanche': '🥪', 'Molho': '🍅', 'Rápida': '🍳' };
  const recipeEmoji = (r) => r.emoji || RECIPE_EMOJI_BY_CATEGORY[r.category] || '🍽️';
  const catClass = (cat) => 'cat-' + (C.normalize(cat || 'outra').replace(/ /g, '-') || 'outra');

  function expiryPill(item) {
    const info = C.expiryInfo(item.expiry, today());
    const title = item.expiry ? `Validade: ${formatDate(item.expiry)}` : '';
    const ic = info.status === 'vencido' || info.status === 'urgente' ? icon('alert') : info.status === 'sem' ? '' : icon('calendar');
    return `<span class="pill ${info.status}" title="${title}">${ic}${esc(info.label)}</span>`;
  }

  const locationPill = (loc) => `<span class="pill ${loc}">${C.LOCATIONS[loc] || ''}</span>`;

  function itemRow(i, actions, showLocation = true) {
    const info = C.expiryInfo(i.expiry, today());
    return `<div class="row exp-${info.status}">
      <div class="avatar ${esc(i.location)}" aria-hidden="true">${foodEmoji(i.name)}</div>
      <div class="main"><div class="name">${esc(i.name)}</div>
        <div class="meta"><span class="qty">${esc(C.formatQty(i.quantity, i.unit))}</span>${expiryPill(i)}${showLocation ? locationPill(i.location) : ''}</div></div>
      <div class="row-actions">${actions}</div></div>`;
  }

  const emptyBox = (emoji, title, text, extra = '') =>
    `<div class="empty"><div class="emoji" aria-hidden="true">${emoji}</div><strong>${title}</strong><p>${text}</p>${extra}</div>`;

  const modal = $('#modal');
  function openModal(html, onReady) {
    $('#modal-body').innerHTML = html;
    if (!modal.open) modal.showModal();
    $('#modal-body').scrollTop = 0;
    if (onReady) onReady($('#modal-body'));
  }
  function closeModal() {
    if (modal.open) modal.close();
  }
  modal.addEventListener('click', (e) => {
    if (e.target === modal) closeModal();
  });
  // Fechar a janela (X, Esc ou clique fora) cancela uma receita da IA ainda em criação.
  modal.addEventListener('close', () => {
    if (aiCtl) { aiCtl.abort(); aiCtl = null; }
  });

  const closeBtn = () => `<button class="close-x" data-action="close-modal" aria-label="Fechar">${icon('x')}</button>`;
  const modalHead = (title, sub = '') =>
    `<div class="modal-head"><div><h2>${esc(title)}</h2>${sub ? `<p class="muted small">${sub}</p>` : ''}</div>${closeBtn()}</div>`;

  function ingredientNameSuggestions() {
    const names = new Set();
    BUILTIN.concat(state.customRecipes).forEach((r) =>
      r.ingredients.forEach((i) => (C.normalize(i.name).includes(' ou ') ? null : names.add(i.name))),
    );
    state.items.forEach((i) => names.add(i.name));
    return [...names].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }

  // ---------------------------------------------------------------------------
  // Renderização
  // ---------------------------------------------------------------------------
  function render() {
    const valid = ['inicio', 'estoque', 'receitas', 'compras', 'mais'];
    if (!valid.includes(ui.tab)) ui.tab = 'inicio';
    $$('.tab').forEach((t) => (t.dataset.tab === ui.tab ? t.setAttribute('aria-current', 'page') : t.removeAttribute('aria-current')));
    const pending = state.shopping.filter((s) => !s.done).length;
    const badge = $('#shop-count');
    badge.hidden = !pending;
    badge.textContent = pending;
    $('#today-label').textContent = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
    const fab = $('#fab');
    const fabAction = { inicio: ['new-item', 'Adicionar item'], estoque: ['new-item', 'Adicionar item'], receitas: ['new-recipe', 'Nova receita'] }[ui.tab];
    fab.hidden = !fabAction || (ui.tab === 'inicio' && !state.items.length);
    if (fabAction) {
      fab.dataset.action = fabAction[0];
      fab.setAttribute('aria-label', fabAction[1]);
    }
    const view = $('#view');
    if (store.mode === 'loading') {
      fab.hidden = true;
      view.innerHTML = `<div class="loading"><div class="spinner" aria-hidden="true"></div><p>Abrindo a despensa…</p></div>`;
      return;
    }
    // Mantém o campo em que a pessoa está digitando quando chegam mudanças de outra pessoa.
    const active = document.activeElement;
    const focusId = active && active.id && view.contains(active) ? active.id : null;
    const sel = focusId && typeof active.selectionStart === 'number' ? [active.selectionStart, active.selectionEnd] : null;
    const banner = store.readOnly
      ? `<div class="banner">${icon('alert')} Você pode ver esta despensa, mas não alterar. Peça acesso de edição a quem compartilhou.</div>`
      : store.stale
        ? `<div class="banner">${icon('alert')} Sem conexão com os dados compartilhados no momento. O que aparece pode estar desatualizado.</div>`
        : '';
    view.innerHTML = banner + { inicio: renderHome, estoque: renderStock, receitas: renderRecipes, compras: renderShopping, mais: renderMore }[ui.tab]();
    if (focusId) {
      const el = document.getElementById(focusId);
      if (el) {
        el.focus();
        if (sel) try { el.setSelectionRange(sel[0], sel[1]); } catch (e) { /* campo sem seleção */ }
      }
    }
    if (ui.tab === 'mais') fillNames();
  }

  // Mostra quem fez cada movimentação (só na versão compartilhada).
  async function fillNames() {
    const els = $$('[data-uid]');
    if (!els.length || !store.user) return;
    const ids = [...new Set(els.map((e) => e.dataset.uid))];
    const ps = await store.user.profiles(ids);
    els.forEach((e) => {
      const p = ps[e.dataset.uid];
      e.textContent = p && p.isMe ? 'você' : (p && p.name) || 'outra pessoa';
    });
  }

  function goTo(tab) {
    ui.tab = tab;
    history.replaceState(null, '', '#' + tab);
    render();
    window.scrollTo({ top: 0 });
  }

  function greeting() {
    const h = new Date().getHours();
    return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
  }

  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  // Início ----------------------------------------------------------------------
  function renderHome() {
    const t = today();
    if (!state.items.length) {
      return `<div class="stack-lg">
        <div class="card welcome">
          <div class="emojis" aria-hidden="true">🥕🧀🥚🍅</div>
          <h1>Boas-vindas à sua despensa</h1>
          <p class="muted">Cadastre o que você tem na geladeira, no freezer, na despensa, no cantinho do café e os produtos de limpeza e de higiene. O app avisa o que está vencendo,
          sugere receitas com o que já existe em casa e dá baixa no estoque quando você cozinha.</p>
          <div class="actions">
            <button class="btn primary" data-action="new-item">${icon('plus')} Cadastrar item</button>
            <button class="btn" data-action="bulk-add">${icon('list')} Adicionar vários</button>
            <button class="btn ghost" data-action="load-sample">${icon('sparkle')} Ver com dados de exemplo</button>
          </div>
        </div>
        <div class="features">
          <div class="card feature"><span class="emoji" aria-hidden="true">📅</span><div><strong>Validade sob controle</strong><span class="muted small">Alertas do que vence nos próximos dias.</span></div></div>
          <div class="card feature"><span class="emoji" aria-hidden="true">🧑‍🍳</span><div><strong>Receitas com o que tem</strong><span class="muted small">Sugestões a partir do seu estoque.</span></div></div>
          <div class="card feature"><span class="emoji" aria-hidden="true">📉</span><div><strong>Baixa automática</strong><span class="muted small">Cozinhou? O estoque se atualiza sozinho.</span></div></div>
        </div>
      </div>`;
    }
    const withInfo = state.items.map((i) => ({ ...i, info: C.expiryInfo(i.expiry, t) }));
    const expired = withInfo.filter((i) => i.info.status === 'vencido').sort(C.fefo);
    const soon = withInfo.filter((i) => i.info.days != null && i.info.days >= 0 && i.info.days <= 7).sort(C.fefo);
    const suggestions = C.suggestRecipes(allRecipes(), state.items, state.settings, t);
    const canMake = suggestions.filter((s) => s.category === 'pode');
    const top = suggestions.filter((s) => s.category !== 'outras').slice(0, 4);

    const summary = [
      `Você tem <strong>${plural(state.items.length, 'item', 'itens')}</strong> em casa`,
      soon.length ? `<strong>${plural(soon.length, 'vence', 'vencem')}</strong> esta semana` : '',
      canMake.length ? `dá para fazer <strong>${plural(canMake.length, 'receita', 'receitas')}</strong> agora` : '',
    ].filter(Boolean);
    const summaryText = summary.length > 1 ? summary.slice(0, -1).join(', ') + ' e ' + summary[summary.length - 1] + '.' : summary[0] + '.';

    return `<div class="stack-lg">
      <div class="hero">
        <span class="deco" aria-hidden="true">🍓</span>
        <h1>${greeting()}!</h1>
        <p>${summaryText}</p>
        <div class="actions">
          <button class="btn light" data-action="goto" data-tab="receitas">${icon('chef')} O que cozinhar?</button>
          ${store.sample ? `<button class="btn" data-action="ai-recipe">${icon('sparkle')} Criar receita com IA</button>` : `<button class="btn" data-action="new-item">${icon('plus')} Novo item</button>`}
        </div>
      </div>

      <div class="stats">
        <button class="card stat info" data-action="goto" data-tab="estoque"><span class="stat-ico">${icon('box')}</span><span class="num">${state.items.length}</span><span class="lbl">itens em estoque</span></button>
        <button class="card stat ${soon.length ? 'warn' : ''}" data-action="goto" data-tab="estoque"><span class="stat-ico">${icon('calendar')}</span><span class="num">${soon.length}</span><span class="lbl">vencem em 7 dias</span></button>
        <button class="card stat ${expired.length ? 'danger' : ''}" data-action="goto" data-tab="estoque"><span class="stat-ico">${icon('alert')}</span><span class="num">${expired.length}</span><span class="lbl">vencidos</span></button>
        <button class="card stat ok" data-action="goto" data-tab="receitas"><span class="stat-ico">${icon('chef')}</span><span class="num">${canMake.length}</span><span class="lbl">receitas possíveis</span></button>
      </div>

      ${soon.length ? `<section><div class="section-head"><h2><span class="emoji" aria-hidden="true">⏰</span>Use logo</h2></div>
        <div class="list">${soon.slice(0, 6).map((i) => itemRow(i, `<button class="btn sm soft" data-action="consume" data-id="${i.id}">${icon('minus')} Usar</button>`)).join('')}</div></section>` : ''}

      <section><div class="section-head"><h2><span class="emoji" aria-hidden="true">🧑‍🍳</span>Que tal cozinhar hoje?</h2>
        <button class="btn sm ghost" data-action="goto" data-tab="receitas">Ver todas ${icon('arrowRight')}</button></div>
        ${top.length ? `<div class="recipes">${top.map(recipeCard).join('')}</div>`
          : emptyBox('🍳', 'Nenhuma receita por enquanto', 'Cadastre mais itens ou crie suas próprias receitas.')}
      </section>

      ${expired.length ? `<section><div class="section-head"><h2><span class="emoji" aria-hidden="true">🗑️</span>Vencidos</h2>
        <button class="btn sm danger" data-action="discard-expired">Descartar todos</button></div>
        <p class="muted small" style="margin:-4px 0 12px">Itens vencidos não entram nas sugestões de receitas.</p>
        <div class="list">${expired.map((i) => itemRow(i, `<button class="btn sm danger" data-action="discard" data-id="${i.id}">${icon('trash')} Descartar</button>`)).join('')}</div></section>` : ''}
    </div>`;
  }

  // Estoque ---------------------------------------------------------------------
  function renderStock() {
    const f = ui.stock;
    const q = C.normalize(f.q);
    let items = state.items.filter((i) => (f.loc === 'todos' || i.location === f.loc) && (!q || C.normalize(i.name).includes(q)));
    const sorters = {
      validade: C.fefo,
      nome: (a, b) => a.name.localeCompare(b.name, 'pt-BR') || C.fefo(a, b),
      recentes: (a, b) => (a.addedAt < b.addedAt ? 1 : -1),
    };
    items = items.sort(sorters[f.sort] || C.fefo);

    const counts = { todos: state.items.length };
    Object.keys(C.LOCATIONS).forEach((k) => (counts[k] = state.items.filter((i) => i.location === k).length));
    const locEmoji = { todos: '🏠', geladeira: '🧊', despensa: '🥫', freezer: '❄️', cafe: '☕', limpeza: '🧽', higiene: '🪥' };
    const chips = [['todos', 'Tudo'], ...Object.entries(C.LOCATIONS)]
      .map(([k, v]) => `<button class="chip" data-action="stock-loc" data-loc="${k}" aria-pressed="${f.loc === k}"><span aria-hidden="true">${locEmoji[k]}</span>${v}<span class="count">${counts[k]}</span></button>`)
      .join('');

    const actions = (i) => `<button class="btn sm soft" data-action="consume" data-id="${i.id}" title="Dar baixa">${icon('minus')} Usar</button>
      <button class="btn sm ghost icon-only" data-action="edit-item" data-id="${i.id}" aria-label="Editar ${esc(i.name)}" title="Editar">${icon('pencil')}</button>`;

    return `<div class="page-head"><div><h2>Estoque</h2><p>${plural(state.items.length, 'item cadastrado', 'itens cadastrados')}</p></div>
        <div class="actions"><button class="btn" data-action="bulk-add">${icon('list')} Adicionar vários</button>
        <button class="btn primary" data-action="new-item">${icon('plus')} Item</button></div></div>
      <div class="chips">${chips}</div>
      <div class="toolbar">
        <label class="search">${icon('search')}<input type="search" id="stock-q" placeholder="Buscar item…" value="${esc(f.q)}" aria-label="Buscar item" /></label>
        <select id="stock-sort" aria-label="Ordenar">
          <option value="validade" ${f.sort === 'validade' ? 'selected' : ''}>Vence primeiro</option>
          <option value="nome" ${f.sort === 'nome' ? 'selected' : ''}>Nome (A-Z)</option>
          <option value="recentes" ${f.sort === 'recentes' ? 'selected' : ''}>Adicionados recentemente</option>
        </select>
      </div>
      ${items.length ? `<div class="list">${items.map((i) => itemRow(i, actions(i), f.loc === 'todos')).join('')}</div>`
        : state.items.length ? emptyBox('🔍', 'Nada encontrado', 'Tente outro nome ou outro local.')
        : emptyBox('🧺', 'Seu estoque está vazio', 'Comece cadastrando o que você tem em casa.', `<div class="actions" style="justify-content:center;margin-top:14px"><button class="btn primary" data-action="new-item">${icon('plus')} Cadastrar item</button></div>`)}`;
  }

  // Receitas --------------------------------------------------------------------
  function recipeCard(s) {
    const r = s.recipe;
    let status;
    if (s.canMake) status = `<span class="pill ok">${icon('check')}Tem tudo</span>`;
    else if (s.category === 'quase') status = `<span class="pill atencao">Falta ${s.lacking}</span>`;
    else status = `<span class="pill">${s.ok}/${s.required}</span>`;
    const lackingNames = s.missing.concat(s.partial).map((x) => x.ing.name + (x.status === 'parcial' ? ' (pouco)' : ''));
    const soonNames = [...new Set(s.expiringUsed.map((l) => l.name))];
    return `<button class="card recipe-card" data-action="open-recipe" data-id="${esc(r.id)}">
      <div class="cover ${catClass(r.category)}">
        <span class="emoji" aria-hidden="true">${recipeEmoji(r)}</span>
        <span class="status">${status}</span>
        <span class="cat">${esc(r.category || 'Minhas receitas')}</span>
      </div>
      <div class="recipe-body">
        <h3>${esc(r.name)}</h3>
        <div class="info">${r.time ? `<span>${icon('clock')}${r.time} min</span>` : ''}${r.servings ? `<span>${icon('users')}${plural(r.servings, 'porção', 'porções')}</span>` : ''}</div>
        ${soonNames.length ? `<span class="uses-soon">⏰ Aproveita ${esc(soonNames.join(', '))}</span>` : ''}
        <div class="progress ${s.canMake ? '' : 'partial'}" aria-hidden="true"><span style="width:${Math.round(s.ratio * 100)}%"></span></div>
        ${lackingNames.length ? `<p class="lacking">Falta: <b>${esc(lackingNames.join(', '))}</b></p>` : `<p class="lacking ok-text">Você tem todos os ingredientes</p>`}
      </div>
    </button>`;
  }

  function renderRecipes() {
    const f = ui.recipes;
    const all = C.suggestRecipes(allRecipes(), state.items, state.settings, today());
    const q = C.normalize(f.q);
    const cats = [...new Set(allRecipes().map((r) => r.category || 'Minhas receitas'))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const byQuery = all.filter(
      (s) =>
        (f.category === 'todas' || (s.recipe.category || 'Minhas receitas') === f.category) &&
        (!q || C.normalize(s.recipe.name).includes(q) || s.recipe.ingredients.some((i) => C.normalize(i.name).includes(q))),
    );
    const n = {
      pode: byQuery.filter((s) => s.category === 'pode').length,
      quase: byQuery.filter((s) => s.category === 'quase').length,
      vencendo: byQuery.filter((s) => s.expiringUsed.length && s.category !== 'outras').length,
      todas: byQuery.length,
    };
    const list = byQuery.filter((s) =>
      f.filter === 'todas' ? true : f.filter === 'vencendo' ? s.expiringUsed.length && s.category !== 'outras' : s.category === f.filter,
    );
    const chip = (k, emoji, label) =>
      `<button class="chip" data-action="recipe-filter" data-filter="${k}" aria-pressed="${f.filter === k}"><span aria-hidden="true">${emoji}</span>${label}<span class="count">${n[k]}</span></button>`;
    return `<div class="page-head"><div><h2>Receitas</h2><p>Sugestões a partir do que você tem em casa</p></div>
        <div class="actions">${store.sample ? `<button class="btn primary" data-action="ai-recipe">${icon('sparkle')} Criar com IA</button>` : ''}
        <button class="btn ${store.sample ? '' : 'primary'}" data-action="new-recipe">${icon('plus')} Nova receita</button></div></div>
      <div class="chips">${chip('pode', '✅', 'Posso fazer agora')}${chip('quase', '🛒', 'Falta pouco')}${chip('vencendo', '⏰', 'Aproveitar o que vence')}${chip('todas', '📖', 'Todas')}</div>
      <div class="toolbar">
        <label class="search">${icon('search')}<input type="search" id="recipe-q" placeholder="Buscar receita ou ingrediente…" value="${esc(f.q)}" aria-label="Buscar receita" /></label>
        <select id="recipe-cat" aria-label="Categoria"><option value="todas">Todas as categorias</option>
          ${cats.map((c) => `<option ${c === f.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
      </div>
      ${list.length ? `<div class="recipes">${list.map(recipeCard).join('')}</div>`
        : f.filter === 'pode' ? emptyBox('🥄', 'Nenhuma receita completa ainda', 'Veja as receitas em “Falta pouco” — talvez falte só um item.')
        : emptyBox('📖', 'Nenhuma receita encontrada', 'Tente outra busca ou crie sua própria receita.')}`;
  }

  // Compras ---------------------------------------------------------------------
  function renderShopping() {
    const pending = state.shopping.filter((s) => !s.done);
    const done = state.shopping.filter((s) => s.done);
    const row = (s) => `<div class="row ${s.done ? 'done' : ''}">
        <input type="checkbox" data-action="toggle-shop" data-id="${s.id}" ${s.done ? 'checked' : ''} aria-label="Comprado: ${esc(s.name)}" />
        <div class="avatar" aria-hidden="true">${foodEmoji(s.name)}</div>
        <div class="main"><div class="name">${esc(s.name)}</div>${s.qty || s.forRecipe ? `<div class="meta">${s.qty ? `<span class="qty">${esc(C.formatQty(s.qty, s.unit))}</span>` : ''}${s.forRecipe ? `<span class="pill">para ${esc(s.forRecipe)}</span>` : ''}</div>` : ''}</div>
        <div class="row-actions">
          <button class="btn sm soft" data-action="shop-to-stock" data-id="${s.id}" title="Guardar no estoque" aria-label="Guardar ${esc(s.name)} no estoque">${icon('box')}<span class="btn-label"> Guardar</span></button>
          <button class="btn sm ghost icon-only danger" data-action="del-shop" data-id="${s.id}" aria-label="Remover ${esc(s.name)}" title="Remover">${icon('x')}</button>
        </div></div>`;
    return `<div class="page-head"><div><h2>Lista de compras</h2><p>${pending.length ? plural(pending.length, 'item para comprar', 'itens para comprar') : 'Tudo em dia'}</p></div>
        <div class="actions">${pending.length ? `<button class="btn" data-action="copy-shop">${icon('share')} Compartilhar</button>` : ''}
        ${done.length ? `<button class="btn ghost" data-action="clear-shop">Limpar comprados</button>` : ''}</div></div>
      <form class="card market" id="shop-form">
        <label for="shop-input" class="market-title">O que você quer comprar no mercado?</label>
        <div class="toolbar" style="margin:0">
          <label class="search">${icon('plus')}<input type="text" id="shop-input" placeholder="Ex.: 2 kg de arroz, café, 1 dúzia de ovos" aria-label="Novo item da lista" list="ing-names" autocomplete="off" /></label>
          <button class="btn primary" type="submit">Adicionar</button>
        </div>
        <span class="hint">Dá para colocar vários de uma vez, separados por vírgula.</span>
        ${(() => {
          const sugg = unlockSuggestions();
          return sugg.length ? `<div class="quick"><span class="hint">Sugestões para liberar mais receitas:</span>
            <div class="chips" style="margin:0">${sugg.map((x) => `<button type="button" class="chip" data-action="quick-shop" data-name="${esc(x.name)}"><span aria-hidden="true">${foodEmoji(x.name)}</span>${esc(x.name)}<span class="count">+${x.n}</span></button>`).join('')}</div></div>` : '';
        })()}
      </form>
      <datalist id="ing-names">${ingredientNameSuggestions().map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
      ${state.shopping.length ? `<div class="list">${pending.map(row).join('')}</div>
        ${done.length ? `<div class="group-title">Comprados</div><div class="list">${done.map(row).join('')}</div>` : ''}`
        : emptyBox('🛍️', 'Lista vazia', 'Itens que acabam ao cozinhar e ingredientes que faltam nas receitas podem vir para cá.')}
      ${done.length ? `<p class="muted small" style="margin-top:14px">Dica: toque em “Guardar” para cadastrar no estoque o que você comprou.</p>` : ''}`;
  }

  // O que falta comprar para uma receita: o que não tem e a diferença do que tem pouco.
  function shoppingNeeds(a) {
    return a.missing.concat(a.partial).map((row) => {
      let qty = row.needed;
      if (row.status === 'parcial' && row.have && !row.have.unknown) qty = Math.max(0, row.needed - row.have.total);
      const unit = row.ing.unit;
      // Arredonda para cima o que se compra por unidade (ex.: 1,4 ovo → 2 ovos).
      if (C.UNITS[unit] && C.UNITS[unit].group === 'unidade') qty = Math.ceil(qty - 1e-9);
      return { name: row.ing.name.split(/\s+ou\s+/i)[0], qty: C.round(qty, 2), unit, partial: row.status === 'parcial' };
    });
  }

  function shopNeedsHtml(a, recipeName) {
    const needs = shoppingNeeds(a);
    if (!needs.length) return '';
    store.pendingNeeds = { recipeName, needs };
    const listed = new Set(state.shopping.filter((x) => !x.done).map((x) => C.itemKey(x.name)));
    const rows = needs.map((n, i) => {
      const inList = listed.has(C.itemKey(n.name));
      return `<label class="need ${inList ? 'in-list' : ''}"><input type="checkbox" data-need="${i}" ${inList ? 'disabled' : 'checked'} />
        <span class="need-emoji" aria-hidden="true">${foodEmoji(n.name)}</span>
        <span class="need-name">${esc(n.name)}${n.partial ? ' <span class="muted small">(complementar)</span>' : ''}</span>
        <span class="need-qty">${inList ? 'já está na lista' : n.qty ? esc(C.formatQty(n.qty, n.unit)) : ''}</span></label>`;
    }).join('');
    const pendingCount = needs.filter((n) => !listed.has(C.itemKey(n.name))).length;
    return `<section class="shop-box">
      <div class="shop-box-head"><h3>🛒 Lista de compras desta receita</h3><span class="muted small">${plural(needs.length, 'item', 'itens')}</span></div>
      <div class="needs">${rows}</div>
      ${pendingCount ? `<button class="btn primary" data-action="add-needs">${icon('cart')} Adicionar à lista de compras</button>`
        : `<p class="ok-text small">${icon('check')} Tudo já está na sua lista de compras.</p>`}
    </section>`;
  }

  // Ingredientes que mais aparecem faltando nas receitas "quase prontas".
  function unlockSuggestions() {
    const listed = new Set(state.shopping.filter((x) => !x.done).map((x) => C.itemKey(x.name)));
    const count = new Map();
    C.suggestRecipes(allRecipes(), state.items, state.settings, today())
      .filter((sg) => sg.category === 'quase')
      .forEach((sg) => sg.missing.forEach((row) => {
        const name = row.ing.name.split(/\s+ou\s+/i)[0];
        const key = C.itemKey(name);
        if (listed.has(key)) return;
        const cur = count.get(key) || { name, n: 0 };
        cur.n++;
        count.set(key, cur);
      }));
    return [...count.values()].sort((a, b) => b.n - a.n).slice(0, 8);
  }

  // Mais ------------------------------------------------------------------------
  function renderMore() {
    const hist = state.history.slice(0, 40);
    const histEmoji = { receita: '🧑‍🍳', entrada: '📥', baixa: '📤', descarte: '🗑️', ajuste: '✏️' };
    const cardTitle = (ic, title) => `<div class="card-title"><span class="badge-ico">${icon(ic)}</span><h2>${title}</h2></div>`;
    return `<div class="page-head"><div><h2>Mais opções</h2><p>Preferências, backup e histórico</p></div></div>
    <div class="settings-grid">
      <section class="card stack">
        ${cardTitle('sliders', 'Preferências')}
        <form id="settings-form" class="stack">
          <label>Itens básicos que você sempre tem
            <input name="basics" value="${esc(state.settings.basics.join(', '))}" />
            <span class="hint">Não precisam estar no estoque. Separe por vírgula — ex.: Sal, Água, Óleo</span></label>
          <label>Avisar “vencendo” com quantos dias de antecedência?
            <input name="soonDays" type="number" min="1" max="30" value="${state.settings.soonDays}" /></label>
          <div><button class="btn primary" type="submit">Salvar preferências</button></div>
        </form>
      </section>

      <section class="card stack">
        ${cardTitle('download', 'Backup dos dados')}
        <p class="muted small">${store.mode === 'cloud'
          ? 'Os dados ficam salvos na nuvem e são compartilhados com quem tem acesso a esta página. Você também pode guardar uma cópia ou importar um backup da versão antiga.'
          : 'Os dados ficam salvos neste navegador. Exporte um backup para guardar ou levar para outro aparelho.'}</p>
        <div class="actions">
          <button class="btn" data-action="export">${icon('download')} Exportar backup</button>
          <label class="btn" style="display:inline-flex">Importar backup<input type="file" id="import-file" accept="application/json,.json" hidden /></label>
          <button class="btn" data-action="export-csv">Planilha (CSV)</button>
        </div>
        ${state.hiddenRecipes.length ? `<div><button class="btn sm soft" data-action="restore-recipes">Mostrar ${plural(state.hiddenRecipes.length, 'receita ocultada', 'receitas ocultadas')}</button></div>` : ''}
        <div class="actions" style="border-top:1px solid var(--border);padding-top:12px">
          <button class="btn ghost" data-action="load-sample">${icon('sparkle')} Dados de exemplo</button>
          <button class="btn ghost danger" data-action="reset">${icon('trash')} Apagar tudo</button></div>
      </section>

      <section class="card stack" style="grid-column:1/-1">
        ${cardTitle('history', 'Histórico')}
        ${hist.length ? `<div class="list">${hist.map((h) => `<div class="row"><span class="history-ico" aria-hidden="true">${histEmoji[h.type] || '•'}</span>
          <div class="main"><div style="font-weight:600">${esc(h.text)}</div><div class="muted small">${new Date(h.date).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}${h.by && store.mode === 'cloud' ? ` · por <span data-uid="${esc(h.by)}">…</span>` : ''}</div></div></div>`).join('')}</div>`
          : `<p class="muted">Nenhuma movimentação ainda.</p>`}
      </section>
    </div>`;
  }

  // ---------------------------------------------------------------------------
  // Formulários e diálogos
  // ---------------------------------------------------------------------------
  function openItemForm(item, prefill = {}, onSaved) {
    const it = item || { name: '', quantity: 1, unit: 'un', location: 'despensa', expiry: '', ...prefill };
    openModal(
      `${modalHead(item ? 'Editar item' : 'Novo item')}
      <form id="item-form">
        <div class="modal-content">
          <label>Nome<input name="name" required list="ing-names" autocomplete="off" value="${esc(it.name)}" placeholder="Ex.: Leite integral" /></label>
          <datalist id="ing-names">${ingredientNameSuggestions().map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
          <div class="grid-2">
            <label>Quantidade<input name="quantity" type="number" step="any" min="0" required value="${it.quantity}" inputmode="decimal" /></label>
            <label>Unidade<select name="unit">${unitOptions(it.unit, C.STOCK_UNITS.includes(it.unit) ? C.STOCK_UNITS : C.STOCK_UNITS.concat(it.unit))}</select></label>
          </div>
          <div class="grid-2">
            <label>Onde fica<select name="location">${locationOptions(it.location)}</select></label>
            <label>Validade<input name="expiry" type="date" value="${esc(it.expiry || '')}" /></label>
          </div>
        </div>
        <div class="modal-foot">
          ${item ? `<button type="button" class="btn danger" data-action="delete-item" data-id="${item.id}" style="margin-right:auto">Excluir</button>` : ''}
          ${!item ? `<button type="submit" class="btn" name="again" value="1">Salvar e adicionar outro</button>` : ''}
          <button type="submit" class="btn primary">Salvar</button>
        </div>
      </form>`,
      (el) => {
        const form = $('#item-form', el);
        if (!item) form.name.focus();
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          const again = e.submitter && e.submitter.name === 'again';
          const data = {
            name: form.name.value.trim(),
            quantity: parseFloat(String(form.quantity.value).replace(',', '.')) || 0,
            unit: form.unit.value,
            location: form.location.value,
            expiry: form.expiry.value,
          };
          if (!data.name) return;
          if (item) {
            Object.assign(state.items.find((i) => i.id === item.id), data);
            addHistory('ajuste', `Editou ${data.name}: ${C.formatQty(data.quantity, data.unit)}`);
          } else {
            addItem(data);
            addHistory('entrada', `Entrada: ${C.formatQty(data.quantity, data.unit)} de ${data.name}`);
          }
          if (onSaved) onSaved();
          save();
          render();
          toast(item ? 'Item atualizado' : `${data.name} adicionado`);
          if (again) {
            openItemForm(null, { location: data.location });
          } else closeModal();
        });
      },
    );
  }

  // "2 kg arroz 15/12/2026" → item
  function parseStockLine(line, t) {
    let text = line.trim();
    if (!text) return null;
    let expiry = '';
    const dm = text.match(/(?:\s|^|-|vence|val\.?|validade:?)\s*(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?\s*$/i);
    if (dm) {
      const day = +dm[1];
      const month = +dm[2];
      let year = dm[3] ? +dm[3] : +t.slice(0, 4);
      if (year < 100) year += 2000;
      let iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      if (!dm[3] && C.daysUntil(iso, t) < -60) iso = `${year + 1}${iso.slice(4)}`;
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        expiry = iso;
        text = text.slice(0, dm.index).replace(/[\s,;-]+(vence|val\.?|validade:?)?\s*$/i, '').trim();
      }
    }
    const p = C.parseIngredientLine(text);
    if (!p) return null;
    return { name: p.name, quantity: p.qty || 1, unit: p.unit, expiry };
  }

  function openBulkAdd() {
    openModal(
      `${modalHead('Adicionar vários itens', 'Um item por linha (ou separados por vírgula): quantidade, unidade, nome e, se quiser, a validade.')}
      <form id="bulk-form">
        <div class="modal-content">
          <label>Itens<textarea name="lines" rows="9" placeholder="2 kg de arroz\n1 dúzia de ovos 15/12\n3 l de leite 10/12/2026\n500 g de carne moída 05/12\n4 tomates\n1 pacote de macarrão"></textarea></label>
          <label>Onde ficam<select name="location">${locationOptions('despensa')}</select></label>
          <div id="bulk-preview" class="muted small"></div>
        </div>
        <div class="modal-foot"><button type="button" class="btn" data-action="close-modal">Cancelar</button>
          <button type="submit" class="btn primary">Adicionar</button></div>
      </form>`,
      (el) => {
        const form = $('#bulk-form', el);
        const t = today();
        const parsed = () => form.lines.value.split(/[;\n]+|,(?!\d)/).map((l) => parseStockLine(l, t)).filter(Boolean);
        const preview = () => {
          const list = parsed();
          $('#bulk-preview', el).innerHTML = list.length
            ? `<strong>${list.length} item(ns):</strong> ` +
              list.map((p) => esc(`${C.formatQty(p.quantity, p.unit)} ${p.name}${p.expiry ? ' (vence ' + formatDate(p.expiry) + ')' : ''}`)).join(' · ')
            : '';
        };
        form.lines.addEventListener('input', preview);
        form.lines.focus();
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          const list = parsed();
          if (!list.length) return toast('Escreva pelo menos um item.');
          list.forEach((p) => addItem({ ...p, location: form.location.value }));
          addHistory('entrada', `Entrada de ${list.length} itens: ${list.map((p) => p.name).join(', ')}`);
          save();
          closeModal();
          render();
          toast(`${list.length} item(ns) adicionados`);
        });
      },
    );
  }

  function openConsume(id) {
    const item = state.items.find((i) => i.id === id);
    if (!item) return;
    const step = ['un', 'duzia', 'pacote', 'lata', 'caixa', 'maco', 'cabeca', 'fatia'].includes(item.unit) ? 1 : 'any';
    const def = step === 1 ? Math.min(1, item.quantity) : item.quantity;
    openModal(
      `${modalHead('Dar baixa', `${esc(item.name)} — você tem ${esc(C.formatQty(item.quantity, item.unit))}`)}
      <form id="consume-form">
        <div class="modal-content">
          <div class="grid-2">
            <label>Quantidade usada (${esc(C.UNITS[item.unit].label)})<input name="amount" type="number" min="0" step="any" max="${item.quantity}" value="${def}" inputmode="decimal" /></label>
            <label>Motivo<select name="reason"><option value="baixa">Usei / consumi</option><option value="descarte">Estragou / descartei</option></select></label>
          </div>
          <label class="check"><input type="checkbox" name="shop" /> Adicionar à lista de compras</label>
        </div>
        <div class="modal-foot">
          <button type="button" class="btn" data-action="consume-all" data-id="${item.id}">Acabou (zerar)</button>
          <button type="submit" class="btn primary">Dar baixa</button>
        </div>
      </form>`,
      (el) => {
        const form = $('#consume-form', el);
        form.amount.select();
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          const amount = Math.min(parseFloat(String(form.amount.value).replace(',', '.')) || 0, item.quantity);
          applyConsume(item, amount, form.reason.value, form.shop.checked);
        });
      },
    );
  }

  function applyConsume(item, amount, reason, toShop) {
    if (amount <= 0) return closeModal();
    item.quantity = C.round(item.quantity - amount);
    const emptied = item.quantity <= 1e-6;
    if (emptied) state.items = state.items.filter((i) => i.id !== item.id);
    const verb = reason === 'descarte' ? 'Descartou' : 'Usou';
    addHistory(reason, `${verb} ${C.formatQty(amount, item.unit)} de ${item.name}`);
    if (toShop) addToShopping(item.name);
    save();
    closeModal();
    render();
    toast(emptied ? `${item.name} acabou e saiu do estoque` : `Baixa registrada: ${item.name}`);
  }

  function openRecipe(id) {
    const r = findRecipe(id);
    if (!r) return;
    const a = C.analyzeRecipe(r, state.items, state.settings, today());
    const mark = { ok: '✓', parcial: '!', faltando: '✕', opcional: '○', basico: '•' };
    const label = { ok: '', parcial: 'quantidade insuficiente', faltando: 'não tem em casa', opcional: 'opcional — não tem', basico: 'item básico' };
    const items = a.rows
      .map((row) => {
        const have = row.groups && row.groups.length
          ? row.groups.map((g) => g.lots.map((l) => `${C.formatQty(l.quantity, l.unit)} de ${l.name}`).join(', ')).join('; ')
          : '';
        const detail = [label[row.status], row.ing.optional && row.status !== 'opcional' ? 'opcional' : '', have ? `você tem ${have}` : '']
          .filter(Boolean).join(' · ');
        return `<li><span class="st st-${row.status}" aria-label="${row.status}">${mark[row.status]}</span>
          <div><div style="font-weight:700">${esc(C.ingredientToLine(row.ing).replace(/ \(opcional\)$/, ''))}</div>${detail ? `<div class="muted small">${esc(detail)}</div>` : ''}</div></li>`;
      })
      .join('');
    const lacking = a.missing.concat(a.partial);
    const callout = a.canMake
      ? `<div class="callout ok">${icon('check')} Você tem tudo para fazer esta receita!</div>`
      : `<div class="callout warn">${icon('cart')} Falta: ${esc(lacking.map((x) => x.ing.name).join(', '))}</div>`;
    openModal(
      `<div class="modal-cover cover ${catClass(r.category)}"><span class="emoji" aria-hidden="true">${recipeEmoji(r)}</span>
        <span class="cat">${esc(r.category || 'Minhas receitas')}</span>${closeBtn()}</div>
      <div class="recipe-title"><h2>${esc(r.name)}</h2>
        <div class="info">${r.time ? `<span>${icon('clock')}${r.time} min</span>` : ''}${r.servings ? `<span>${icon('users')}${plural(r.servings, 'porção', 'porções')}</span>` : ''}</div></div>
      <div class="modal-content">
        ${callout}
        <section class="stack"><h3>Ingredientes</h3><ul class="ing-list">${items}</ul></section>
        ${shopNeedsHtml(a, r.name)}
        ${r.steps ? `<section class="stack"><h3>Modo de preparo</h3><p class="steps">${esc(r.steps)}</p></section>` : ''}
        <div class="actions">
          ${r.builtin
            ? `<button class="btn sm ghost" data-action="copy-recipe" data-id="${esc(r.id)}">${icon('pencil')} Copiar e editar</button>
               <button class="btn sm ghost" data-action="hide-recipe" data-id="${esc(r.id)}">Ocultar receita</button>`
            : `<button class="btn sm ghost" data-action="edit-recipe" data-id="${esc(r.id)}">${icon('pencil')} Editar</button>
               <button class="btn sm ghost danger" data-action="delete-recipe" data-id="${esc(r.id)}">${icon('trash')} Excluir</button>`}
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn primary" data-action="cook" data-id="${esc(r.id)}">${icon('chef')} Fiz esta receita</button>
      </div>`,
    );
  }

  // ---------------------------------------------------------------------------
  // Receita criada pela IA (só na versão aberta no Claude)
  // ---------------------------------------------------------------------------
  const AI_CATEGORIES = ['Prato principal', 'Rápida', 'Café da manhã', 'Lanche', 'Acompanhamento', 'Sopa', 'Salada', 'Doce', 'Molho'];
  const aiPrefs = { type: 'Qualquer', servings: 2, strict: true, useSoon: true, notes: '' };
  const aiSeen = [];
  let aiCtl = null;

  function stockForPrompt() {
    const t = today();
    return C.usableItems(state.items, t)
      .sort(C.fefo)
      .slice(0, 150)
      .map((i) => {
        const e = C.expiryInfo(i.expiry, t);
        return `- ${i.name}: ${C.formatQty(i.quantity, i.unit)}${e.days != null && e.days <= 7 ? ` (${e.label})` : ''}`;
      })
      .join('\n');
  }

  function aiPrompt(p) {
    return [
      'Você cozinha comida caseira brasileira com criatividade e praticidade. Crie UMA receita caseira para uma família, em português do Brasil.',
      '',
      'ESTOQUE DISPONÍVEL EM CASA (nome: quantidade, e validade quando está perto de vencer):',
      stockForPrompt() || '- (estoque vazio)',
      '',
      `ITENS BÁSICOS QUE SEMPRE TÊM: ${state.settings.basics.join(', ') || 'nenhum'}`,
      '',
      'REGRAS:',
      p.strict
        ? '- Use SOMENTE ingredientes do estoque e os itens básicos. Não invente nada que não esteja na lista.'
        : '- Use principalmente o estoque; pode incluir no máximo 2 ingredientes que não estão na lista.',
      '- Não peça mais quantidade do que existe no estoque.',
      p.useSoon ? '- Priorize os itens que estão perto de vencer.' : '',
      p.type !== 'Qualquer' ? `- Tipo de receita: ${p.type}.` : '',
      `- Rendimento: ${p.servings} porções.`,
      p.notes ? `- Pedido da família: ${p.notes}` : '',
      aiSeen.length ? `- Seja diferente destas receitas já sugeridas: ${aiSeen.slice(-8).join('; ')}.` : '',
      '- Ao usar um item do estoque, escreva o nome dele igual ao da lista.',
      '',
      'Responda só com um objeto JSON, sem texto antes ou depois, neste formato:',
      '{"name": "Nome da receita", "emoji": "um único emoji de comida", "category": "uma destas: ' + AI_CATEGORIES.join(', ') + '",',
      ' "time": minutos (número), "servings": porções (número),',
      ' "ingredients": ["200 g de farinha de trigo", "3 ovos", "1 xícara de leite", "2 colheres de sopa de manteiga", "1 dente de alho", "Sal a gosto", "Queijo ralado (opcional)"],',
      ' "steps": "1. Primeiro passo.\\n2. Segundo passo.\\n3. ..."}',
      'Cada ingrediente no formato "quantidade unidade de nome". Unidades aceitas: g, kg, ml, l, xícara, colher de sopa, colher de chá, dente, lata, caixa, fatia, ou só o número para unidades (ex.: "3 ovos"). Use "a gosto" para temperos e "(opcional)" quando não for obrigatório.',
    ].filter((l) => l !== '').join('\n');
  }

  function recipeFromAi(o) {
    if (!o || typeof o !== 'object') return null;
    const name = String(o.name || '').trim().slice(0, 90);
    const ingredients = (Array.isArray(o.ingredients) ? o.ingredients : [])
      .slice(0, 30)
      .map((x) => C.parseIngredientLine(String(x)))
      .filter(Boolean);
    if (!name || !ingredients.length) return null;
    const num = (v, def, max) => Math.min(max, Math.max(1, Math.round(Number(v)) || def));
    return {
      id: 'ia-' + uid(),
      name,
      emoji: [...String(o.emoji || '')].slice(0, 2).join('').trim() || '✨',
      category: AI_CATEGORIES.includes(o.category) ? o.category : 'Minhas receitas',
      time: num(o.time, 30, 600),
      servings: num(o.servings, aiPrefs.servings, 50),
      ingredients,
      steps: String(o.steps || '').trim().slice(0, 5000),
      ai: true,
    };
  }

  function aiErrorText(code) {
    if (['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed'].includes(code)) {
      store.sample = null;
      return 'A criação de receitas com IA não está disponível para você nesta página.';
    }
    if (code === 'rate_limited') return 'Muitos pedidos seguidos, ou o limite de uso do Claude foi atingido. Tente de novo daqui a pouco.';
    if (code === 'session_expired') return 'Sua sessão expirou. Entre de novo no Claude e tente outra vez.';
    if (['invalid_json', 'empty_completion', 'refused'].includes(code)) return 'Não consegui montar a receita desta vez. Tente de novo ou mude o pedido.';
    return 'Algo deu errado na conexão. Tente de novo.';
  }

  function openAiForm(errorMsg = '') {
    const p = aiPrefs;
    const opts = ['Qualquer', ...AI_CATEGORIES].map((c) => `<option ${c === p.type ? 'selected' : ''}>${esc(c)}</option>`).join('');
    openModal(
      `${modalHead('✨ Criar receita com IA', 'O Claude cria uma receita com o que vocês têm em casa agora.')}
      <form id="ai-form">
        <div class="modal-content">
          ${errorMsg ? `<div class="callout warn">${icon('alert')} ${esc(errorMsg)}</div>` : ''}
          <div class="grid-2">
            <label>Que tipo de receita?<select name="type">${opts}</select></label>
            <label>Para quantas porções?
              <span class="stepper"><button type="button" data-step="-1" aria-label="Menos">−</button><input name="servings" type="number" min="1" max="50" value="${p.servings}" inputmode="numeric" /><button type="button" data-step="1" aria-label="Mais">+</button></span></label>
          </div>
          <fieldset class="choice">
            <legend>Ingredientes</legend>
            <label class="check"><input type="radio" name="strict" value="1" ${p.strict ? 'checked' : ''} /> Só com o que tenho em casa</label>
            <label class="check"><input type="radio" name="strict" value="0" ${p.strict ? '' : 'checked'} /> Pode faltar 1 ou 2 itens (vão para a lista de compras)</label>
          </fieldset>
          <label class="check"><input type="checkbox" name="useSoon" ${p.useSoon ? 'checked' : ''} /> Aproveitar o que vence logo</label>
          <label>Algum pedido? <span class="hint">(opcional)</span>
            <input name="notes" maxlength="200" value="${esc(p.notes)}" placeholder="Ex.: sem lactose, algo com frango, para o jantar" /></label>
        </div>
        <div class="modal-foot"><button type="button" class="btn" data-action="close-modal">Cancelar</button>
          <button type="submit" class="btn primary">${icon('sparkle')} Criar receita</button></div>
      </form>`,
      (el) => {
        const form = $('#ai-form', el);
        $$('[data-step]', el).forEach((b) =>
          b.addEventListener('click', () => {
            form.servings.value = Math.min(50, Math.max(1, (parseInt(form.servings.value, 10) || 2) + +b.dataset.step));
          }),
        );
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          Object.assign(aiPrefs, {
            type: form.type.value,
            servings: Math.min(50, Math.max(1, parseInt(form.servings.value, 10) || 2)),
            strict: form.strict.value === '1',
            useSoon: form.useSoon.checked,
            notes: form.notes.value.trim(),
          });
          runAi();
        });
      },
    );
  }

  async function runAi() {
    if (!store.sample) return openAiForm('A criação de receitas com IA não está disponível aqui.');
    aiCtl = new AbortController();
    const ctl = aiCtl;
    openModal(
      `${modalHead('✨ Criando sua receita')}
      <div class="modal-content"><div class="ai-thinking">
        <div class="spinner" aria-hidden="true"></div>
        <p id="ai-status">Olhando o que tem na despensa…</p>
        <p class="muted small">Isso costuma levar de 10 a 40 segundos.</p>
      </div></div>
      <div class="modal-foot"><button class="btn" data-action="ai-stop">Parar</button></div>`,
    );
    try {
      const data = await store.sample.json(aiPrompt(aiPrefs), {
        signal: ctl.signal,
        cache: false,
        onText: () => {
          const st = $('#ai-status');
          if (st) st.textContent = 'Escrevendo a receita…';
        },
      });
      if (ctl !== aiCtl) return;
      const recipe = recipeFromAi(data);
      if (!recipe) return openAiForm(aiErrorText('invalid_json'));
      aiSeen.push(recipe.name);
      showAiResult(recipe);
    } catch (e) {
      if (ctl !== aiCtl) return;
      if (e && e.code === 'cancelled') return openAiForm();
      openAiForm(aiErrorText(e && e.code));
    }
  }

  function showAiResult(r) {
    const a = C.analyzeRecipe(r, state.items, state.settings, today());
    const mark = { ok: '✓', parcial: '!', faltando: '✕', opcional: '○', basico: '•' };
    const label = { ok: 'tem em casa', parcial: 'quantidade insuficiente', faltando: 'não tem em casa', opcional: 'opcional', basico: 'item básico' };
    const lacking = a.missing.concat(a.partial);
    const items = a.rows
      .map((row) => `<li><span class="st st-${row.status}" aria-hidden="true">${mark[row.status]}</span>
        <div><div style="font-weight:700">${esc(C.ingredientToLine(row.ing).replace(/ \(opcional\)$/, ''))}</div><div class="muted small">${esc(label[row.status])}${row.ing.optional && row.status !== 'opcional' ? ' · opcional' : ''}</div></div></li>`)
      .join('');
    openModal(
      `<div class="modal-cover cover ${catClass(r.category)}"><span class="emoji" aria-hidden="true">${esc(r.emoji)}</span>
        <span class="cat">✨ Criada com IA</span>${closeBtn()}</div>
      <div class="recipe-title"><h2>${esc(r.name)}</h2>
        <div class="info"><span>${icon('clock')}${r.time} min</span><span>${icon('users')}${plural(r.servings, 'porção', 'porções')}</span><span>${esc(r.category)}</span></div></div>
      <div class="modal-content">
        ${a.canMake
          ? `<div class="callout ok">${icon('check')} Vocês têm tudo para fazer esta receita!</div>`
          : `<div class="callout warn">${icon('cart')} Falta: ${esc(lacking.map((x) => x.ing.name).join(', '))}</div>`}
        <section class="stack"><h3>Ingredientes</h3><ul class="ing-list">${items}</ul></section>
        ${shopNeedsHtml(a, r.name)}
        ${r.steps ? `<section class="stack"><h3>Modo de preparo</h3><p class="steps">${esc(r.steps)}</p></section>` : ''}
        <p class="muted small">Receita criada pela IA: confira quantidades e tempo de cozimento.</p>
      </div>
      <div class="modal-foot">
        <button class="btn ghost" data-action="ai-again">${icon('sparkle')} Outra</button>
        <button class="btn" data-action="ai-save">Salvar</button>
        <button class="btn primary" data-action="ai-cook">${icon('chef')} Fiz esta receita</button>
      </div>`,
    );
    store.aiDraft = r;
  }

  function saveAiDraft() {
    const r = store.aiDraft;
    if (!r) return null;
    if (!state.customRecipes.some((x) => x.id === r.id)) {
      state.customRecipes.push({ ...r });
      if (!aiPrefs.strict) {
        const a = C.analyzeRecipe(r, state.items, state.settings, today());
        a.missing.forEach((row) => addToShopping(row.ing.name.split(/\s+ou\s+/i)[0], row.needed, row.ing.unit));
      }
      save();
      render();
    }
    return r.id;
  }

  // Preparar receita: mostra o que será descontado e permite ajustar.
  function openCook(id) {
    const r = findRecipe(id);
    if (!r) return;
    const t = today();
    const servings = r.servings || 1;
    const allKeys = [...new Map(C.usableItems(state.items, t).sort(C.fefo).map((i) => [C.itemKey(i.name), i.name])).entries()];

    openModal(
      `${modalHead(recipeEmoji(r) + ' ' + r.name, 'Confira o que vai sair do estoque. Você pode ajustar as quantidades.')}
      <form id="cook-form">
        <div class="modal-content">
          <label>Quantas porções você fez?
            <span class="stepper"><button type="button" data-step="-1" aria-label="Menos">−</button><input name="portions" type="number" min="0.5" step="any" value="${servings}" inputmode="decimal" /><button type="button" data-step="1" aria-label="Mais">+</button></span></label>
          <div id="cook-rows"></div>
          <label class="check"><input type="checkbox" name="shop" checked /> Colocar na lista de compras o que acabar</label>
        </div>
        <div class="modal-foot"><button type="button" class="btn" data-action="close-modal">Cancelar</button>
          <button type="submit" class="btn primary">Confirmar e dar baixa</button></div>
      </form>`,
      (el) => {
        const form = $('#cook-form', el);
        let plan = [];
        const mult = () => (parseFloat(String(form.portions.value).replace(',', '.')) || servings) / servings;

        function rowHtml(p, idx) {
          const matchKeys = new Set(p.options.map((o) => o.key));
          const others = allKeys.filter(([k]) => !matchKeys.has(k));
          const opts =
            p.options.map((o) => `<option value="${esc(o.key)}" ${o.key === p.key ? 'selected' : ''}>${esc(o.name)}</option>`).join('') +
            `<option value="" ${!p.key ? 'selected' : ''}>Não descontar</option>` +
            (others.length ? `<optgroup label="Outro item do estoque">${others.map(([k, n]) => `<option value="${esc(k)}">${esc(n)}</option>`).join('')}</optgroup>` : '');
          let note = '';
          if (!p.options.length && p.status !== 'basico') note = p.ing.optional ? 'Opcional — não está no estoque.' : 'Não encontrado no estoque.';
          else if (p.key && p.manual && p.needed) note = 'Não consegui converter a unidade. Informe quanto usou.';
          else if (p.key && p.approx) note = 'Conversão aproximada — ajuste se precisar.';
          return `<div class="cook-row" data-idx="${idx}">
            <div><strong>${foodEmoji(p.ing.name)} ${esc(p.ing.name)}</strong> <span class="muted small">· receita pede ${esc(C.formatQty(p.needed, p.ing.unit))}</span></div>
            <div class="line">
              <select data-role="key" aria-label="Item do estoque para ${esc(p.ing.name)}">${opts}</select>
              <input data-role="amount" type="number" min="0" step="any" inputmode="decimal" aria-label="Quantidade" value="${p.key && p.amount != null ? p.amount : ''}" ${p.key ? '' : 'disabled'} />
              <span class="unit muted small">${p.key ? esc(C.UNITS[p.unit] ? C.UNITS[p.unit].label : p.unit) : ''}</span>
            </div>
            ${note ? `<div class="note">${esc(note)}</div>` : ''}
          </div>`;
        }

        function draw() {
          plan = C.planDeduction(r, state.items, state.settings, t, mult());
          $('#cook-rows', el).innerHTML = plan.length ? plan.map(rowHtml).join('') : '<p class="muted">Esta receita só usa itens básicos.</p>';
        }

        form.portions.addEventListener('input', draw);
        $$('[data-step]', el).forEach((b) =>
          b.addEventListener('click', () => {
            const v = (parseFloat(String(form.portions.value).replace(',', '.')) || servings) + +b.dataset.step;
            form.portions.value = Math.max(1, v);
            draw();
          }),
        );
        $('#cook-rows', el).addEventListener('change', (e) => {
          if (e.target.dataset.role !== 'key') return;
          const idx = +e.target.closest('.cook-row').dataset.idx;
          const p = plan[idx];
          p.key = e.target.value || null;
          if (p.key) {
            const s = C.suggestAmount(p.ing, mult(), p.key, state.items, t);
            Object.assign(p, s || { amount: null, unit: null, manual: true, approx: false });
          }
          if (p.key && !p.options.some((o) => o.key === p.key)) {
            p.options.push({ key: p.key, name: (allKeys.find(([k]) => k === p.key) || [])[1] });
          }
          e.target.closest('.cook-row').outerHTML = rowHtml(p, idx);
        });
        draw();

        form.addEventListener('submit', (e) => {
          e.preventDefault();
          const lines = [];
          const emptiedNames = [];
          $$('.cook-row', el).forEach((rowEl) => {
            const p = plan[+rowEl.dataset.idx];
            const key = $('[data-role="key"]', rowEl).value;
            const amount = parseFloat(String($('[data-role="amount"]', rowEl).value).replace(',', '.'));
            if (!key || !(amount > 0) || !p.unit) return;
            const res = C.deductFromStock(state.items, key, amount, p.unit, t);
            state.items = res.items;
            if (res.deducted > 0) lines.push(`${C.formatQty(res.deducted, p.unit)} de ${p.ing.name}`);
            res.emptied.forEach((l) => emptiedNames.push(l.name));
          });
          const stillHas = (name) => state.items.some((i) => C.itemKey(i.name) === C.itemKey(name));
          const finished = [...new Set(emptiedNames)].filter((n) => !stillHas(n));
          if (form.shop.checked) finished.forEach((n) => addToShopping(n));
          const portions = form.portions.value;
          addHistory('receita', `Preparou ${r.name} (${portions} porç.)${lines.length ? ': ' + lines.join(', ') : ''}`);
          save();
          closeModal();
          render();
          toast(finished.length ? `Baixa feita. Acabou: ${finished.join(', ')}` : `Bom apetite! Baixa de ${lines.length} ingrediente(s) feita.`);
        });
      },
    );
  }

  function openRecipeForm(recipe, isCopy = false) {
    const r = recipe || { name: '', category: '', time: '', servings: 4, ingredients: [], steps: '' };
    const editing = recipe && !isCopy;
    const cats = [...new Set(allRecipes().map((x) => x.category).filter(Boolean))];
    openModal(
      `${modalHead(editing ? 'Editar receita' : 'Nova receita')}
      <form id="recipe-form">
        <div class="modal-content">
          <div style="display:grid;grid-template-columns:80px 1fr;gap:12px">
            <label>Ícone<input name="emoji" maxlength="4" value="${esc(r.emoji || '🍽️')}" style="text-align:center;font-size:1.4rem;padding:4px" /></label>
            <label>Nome<input name="name" required value="${esc(isCopy ? r.name + ' (minha versão)' : r.name)}" /></label>
          </div>
          <div class="grid-3">
            <label>Categoria<input name="category" list="cat-list" value="${esc(r.category || '')}" placeholder="Ex.: Doce" /></label>
            <label>Tempo (min)<input name="time" type="number" min="0" value="${r.time || ''}" /></label>
            <label>Porções<input name="servings" type="number" min="1" value="${r.servings || 1}" /></label>
          </div>
          <datalist id="cat-list">${cats.map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
          <label>Ingredientes — um por linha
            <textarea name="ingredients" rows="8" required placeholder="2 xícaras de farinha de trigo\n3 ovos\n200 ml de leite\n1 colher de sopa de fermento\nSal a gosto\nQueijo ralado (opcional)">${esc(r.ingredients.map(C.ingredientToLine).join('\n'))}</textarea>
            <span class="muted small">Use “ou” para alternativas (manteiga ou margarina) e “(opcional)” para o que não é obrigatório.</span></label>
          <div id="ing-preview" class="muted small"></div>
          <label>Modo de preparo<textarea name="steps" rows="5">${esc(r.steps || '')}</textarea></label>
        </div>
        <div class="modal-foot"><button type="button" class="btn" data-action="close-modal">Cancelar</button>
          <button type="submit" class="btn primary">Salvar receita</button></div>
      </form>`,
      (el) => {
        const form = $('#recipe-form', el);
        const parse = () => form.ingredients.value.split('\n').map(C.parseIngredientLine).filter(Boolean);
        const preview = () => {
          const list = parse();
          $('#ing-preview', el).textContent = list.length ? 'Entendi: ' + list.map((i) => `${i.name} (${C.formatQty(i.qty, i.unit)}${i.optional ? ', opcional' : ''})`).join(' · ') : '';
        };
        form.ingredients.addEventListener('input', preview);
        preview();
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          const ingredients = parse();
          if (!ingredients.length) return toast('Adicione pelo menos um ingrediente.');
          const data = {
            name: form.name.value.trim(),
            emoji: form.emoji.value.trim() || '🍽️',
            category: form.category.value.trim() || 'Minhas receitas',
            time: parseInt(form.time.value, 10) || 0,
            servings: parseFloat(form.servings.value) || 1,
            ingredients,
            steps: form.steps.value.trim(),
          };
          let id;
          if (editing) {
            Object.assign(state.customRecipes.find((x) => x.id === recipe.id), data);
            id = recipe.id;
          } else {
            id = 'minha-' + uid();
            state.customRecipes.push({ id, ...data });
          }
          save();
          render();
          toast('Receita salva');
          openRecipe(id);
        });
      },
    );
  }

  function confirmDialog(title, text, confirmLabel, onConfirm) {
    openModal(
      `${modalHead(title)}<div class="modal-content"><p>${text}</p></div>
      <div class="modal-foot"><button class="btn" data-action="close-modal">Cancelar</button>
      <button class="btn danger solid" id="confirm-btn">${esc(confirmLabel)}</button></div>`,
      (el) => $('#confirm-btn', el).addEventListener('click', () => { onConfirm(); }),
    );
  }

  // ---------------------------------------------------------------------------
  // Backup e exemplo
  // ---------------------------------------------------------------------------
  async function download(filename, content, type) {
    // Dentro do Claude, arquivos só podem ser salvos pela capacidade `downloads`.
    if (store.downloads) {
      try {
        await store.downloads.save({ filename, data: content });
      } catch (e) {
        if (e && e.code !== 'declined') toast('Não foi possível salvar o arquivo neste aparelho.');
      }
      return;
    }
    if (window.claude) return toast('Salvar arquivos não está disponível aqui.');
    const blob = new Blob([content], { type });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  function exportCsv() {
    const head = ['Item', 'Quantidade', 'Unidade', 'Local', 'Validade'];
    const rows = state.items.slice().sort(C.fefo).map((i) => [i.name, String(i.quantity).replace('.', ','), C.UNITS[i.unit].label, C.LOCATIONS[i.location] || '', formatDate(i.expiry)]);
    const csv = [head, ...rows].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\n');
    download(`estoque-${today()}.csv`, '﻿' + csv, 'text/csv;charset=utf-8');
  }

  function sampleItems() {
    const t = today();
    const d = (n) => {
      const x = new Date(t + 'T12:00:00');
      x.setDate(x.getDate() + n);
      return C.todayISO(x);
    };
    return [
      ['Ovos', 12, 'un', 'geladeira', d(14)], ['Leite integral', 2, 'l', 'geladeira', d(5)], ['Manteiga', 200, 'g', 'geladeira', d(40)],
      ['Queijo mussarela', 300, 'g', 'geladeira', d(2)], ['Presunto', 200, 'g', 'geladeira', d(3)], ['Tomate', 6, 'un', 'geladeira', d(4)],
      ['Cenoura', 1, 'kg', 'geladeira', d(10)], ['Cebola', 5, 'un', 'despensa', d(20)], ['Alho', 2, 'cabeca', 'despensa', d(30)],
      ['Batata', 2, 'kg', 'despensa', d(12)], ['Banana', 6, 'un', 'despensa', d(1)], ['Creme de leite', 2, 'caixa', 'despensa', d(90)],
      ['Leite condensado', 1, 'lata', 'despensa', d(200)], ['Arroz', 5, 'kg', 'despensa', d(300)], ['Feijão carioca', 1, 'kg', 'despensa', d(250)],
      ['Macarrão espaguete', 500, 'g', 'despensa', d(400)], ['Farinha de trigo', 1, 'kg', 'despensa', d(120)], ['Açúcar', 1, 'kg', 'despensa', ''],
      ['Óleo de soja', 900, 'ml', 'despensa', d(180)], ['Fermento em pó', 100, 'g', 'despensa', d(150)], ['Achocolatado', 400, 'g', 'despensa', d(160)],
      ['Peito de frango', 1, 'kg', 'freezer', d(60)], ['Carne moída', 500, 'g', 'freezer', d(45)], ['Pão de forma', 1, 'pacote', 'despensa', d(-1)],
      ['Iogurte natural', 1, 'un', 'geladeira', d(-3)], ['Aveia em flocos', 250, 'g', 'despensa', d(100)],
      ['Café em pó', 500, 'g', 'cafe', d(90)], ['Chá de camomila', 1, 'caixa', 'cafe', d(300)], ['Filtro de papel', 1, 'caixa', 'cafe', ''],
      ['Detergente', 2, 'un', 'limpeza', ''], ['Água sanitária', 1, 'l', 'limpeza', d(180)], ['Esponja', 3, 'un', 'limpeza', ''],
      ['Shampoo', 1, 'un', 'higiene', d(400)], ['Sabonete', 4, 'un', 'higiene', ''], ['Creme dental', 2, 'un', 'higiene', d(500)],
    ].map(([name, quantity, unit, location, expiry]) => ({ id: uid(), addedAt: nowISO(), name, quantity, unit, location, expiry }));
  }

  // ---------------------------------------------------------------------------
  // Eventos
  // ---------------------------------------------------------------------------
  const actions = {
    'close-modal': closeModal,
    goto: (el) => goTo(el.dataset.tab),
    'new-item': () => openItemForm(null),
    'bulk-add': openBulkAdd,
    'edit-item': (el) => openItemForm(state.items.find((i) => i.id === el.dataset.id)),
    'delete-item': (el) => {
      const item = state.items.find((i) => i.id === el.dataset.id);
      state.items = state.items.filter((i) => i.id !== el.dataset.id);
      addHistory('ajuste', `Excluiu ${item.name}`);
      save(); closeModal(); render(); toast('Item excluído');
    },
    consume: (el) => openConsume(el.dataset.id),
    'consume-all': (el) => {
      const item = state.items.find((i) => i.id === el.dataset.id);
      const form = $('#consume-form');
      applyConsume(item, item.quantity, form.reason.value, form.shop.checked);
    },
    discard: (el) => {
      const item = state.items.find((i) => i.id === el.dataset.id);
      state.items = state.items.filter((i) => i.id !== item.id);
      addHistory('descarte', `Descartou ${C.formatQty(item.quantity, item.unit)} de ${item.name} (vencido)`);
      save(); render(); toast(`${item.name} descartado`);
    },
    'discard-expired': () => {
      const t = today();
      const expired = state.items.filter((i) => C.isExpired(i, t));
      confirmDialog('Descartar vencidos', `Remover ${expired.length} item(ns) vencido(s) do estoque?`, 'Descartar', () => {
        state.items = state.items.filter((i) => !C.isExpired(i, t));
        addHistory('descarte', `Descartou vencidos: ${expired.map((i) => i.name).join(', ')}`);
        save(); closeModal(); render();
      });
    },
    'stock-loc': (el) => { ui.stock.loc = el.dataset.loc; render(); },
    'recipe-filter': (el) => { ui.recipes.filter = el.dataset.filter; render(); },
    'open-recipe': (el) => openRecipe(el.dataset.id),
    cook: (el) => openCook(el.dataset.id),
    'new-recipe': () => openRecipeForm(null),
    'ai-recipe': () => openAiForm(),
    'ai-stop': () => { if (aiCtl) aiCtl.abort(); },
    'ai-again': () => runAi(),
    'ai-save': () => {
      const id = saveAiDraft();
      if (id) { toast('Receita salva em “Minhas receitas”'); openRecipe(id); }
    },
    'ai-cook': () => {
      const id = saveAiDraft();
      if (id) openCook(id);
    },
    'edit-recipe': (el) => openRecipeForm(findRecipe(el.dataset.id)),
    'copy-recipe': (el) => openRecipeForm(findRecipe(el.dataset.id), true),
    'delete-recipe': (el) => {
      const r = findRecipe(el.dataset.id);
      confirmDialog('Excluir receita', `Excluir “${esc(r.name)}”?`, 'Excluir', () => {
        state.customRecipes = state.customRecipes.filter((x) => x.id !== r.id);
        save(); closeModal(); render(); toast('Receita excluída');
      });
    },
    'hide-recipe': (el) => {
      state.hiddenRecipes.push(el.dataset.id);
      save(); closeModal(); render(); toast('Receita ocultada (pode ser reexibida em “Mais”)');
    },
    'restore-recipes': () => { state.hiddenRecipes = []; save(); render(); toast('Receitas padrão reexibidas'); },
    'add-needs': (el) => {
      const pn = store.pendingNeeds;
      if (!pn) return;
      const picked = $$('[data-need]', $('#modal-body')).filter((c) => c.checked && !c.disabled).map((c) => pn.needs[+c.dataset.need]);
      const added = picked.filter((n) => addToShopping(n.name, n.qty, n.unit, pn.recipeName));
      save(); render();
      const box = el.closest('.shop-box');
      if (box) {
        $$('[data-need]', box).forEach((c) => { if (c.checked) { c.disabled = true; c.closest('.need').classList.add('in-list'); } });
        el.outerHTML = `<p class="ok-text small">${icon('check')} ${plural(added.length, 'item adicionado', 'itens adicionados')} à lista de compras.</p>`;
      }
      toast(added.length ? `${plural(added.length, 'item foi', 'itens foram')} para a lista de compras` : 'Esses itens já estão na lista');
    },
    'quick-shop': (el) => {
      if (addToShopping(el.dataset.name)) { save(); render(); toast(`${el.dataset.name} na lista`); }
    },
    'recipe-to-shop': (el) => {
      const a = C.analyzeRecipe(findRecipe(el.dataset.id), state.items, state.settings, today());
      const added = a.missing.concat(a.partial).filter((row) => addToShopping(row.ing.name.split(/\s+ou\s+/i)[0], row.status === 'faltando' ? row.needed : 0, row.ing.unit));
      save(); render();
      toast(added.length ? `${added.length} item(ns) na lista de compras` : 'Esses itens já estão na lista');
    },
    'toggle-shop': (el) => {
      const s = state.shopping.find((x) => x.id === el.dataset.id);
      s.done = el.checked;
      save(); render();
    },
    'del-shop': (el) => { state.shopping = state.shopping.filter((x) => x.id !== el.dataset.id); save(); render(); },
    'clear-shop': () => { state.shopping = state.shopping.filter((x) => !x.done); save(); render(); },
    'shop-to-stock': (el) => {
      const s = state.shopping.find((x) => x.id === el.dataset.id);
      const unit = C.STOCK_UNITS.includes(s.unit) ? s.unit : 'un';
      openItemForm(null, { name: s.name, quantity: s.qty && unit === s.unit ? s.qty : 1, unit }, () => {
        state.shopping = state.shopping.filter((x) => x.id !== s.id);
      });
    },
    'copy-shop': async () => {
      const text = 'Lista de compras:\n' + state.shopping.filter((s) => !s.done).map((s) => `- ${s.qty ? C.formatQty(s.qty, s.unit) + ' ' : ''}${s.name}`).join('\n');
      try {
        if (navigator.share && !window.claude) await navigator.share({ text });
        else { await navigator.clipboard.writeText(text); toast('Lista copiada — cole no WhatsApp'); }
      } catch (e) { /* compartilhamento cancelado */ }
    },
    export: () => download(`despensa-backup-${today()}.json`, JSON.stringify(state, null, 2), 'application/json'),
    'export-csv': exportCsv,
    'load-sample': () => {
      const go = () => {
        state.items = state.items.concat(sampleItems());
        addHistory('entrada', 'Carregou dados de exemplo');
        save(); closeModal(); goTo('inicio'); toast('Dados de exemplo carregados');
      };
      if (state.items.length) confirmDialog('Dados de exemplo', 'Adicionar itens de exemplo ao seu estoque atual?', 'Adicionar', go);
      else go();
    },
    reset: () => confirmDialog('Apagar tudo', 'Isso apaga estoque, receitas próprias, lista de compras e histórico deste navegador. Recomendo exportar um backup antes.', 'Apagar tudo', () => {
      state = emptyState();
      save(); closeModal(); goTo('inicio'); toast('Dados apagados');
    }),
  };

  document.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-tab].tab');
    if (tab) return goTo(tab.dataset.tab);
    const el = e.target.closest('[data-action]');
    if (!el || !actions[el.dataset.action]) return;
    if (el.type === 'checkbox') return actions[el.dataset.action](el);
    e.preventDefault();
    actions[el.dataset.action](el);
  });

  // Campos que re-renderizam a lista mantendo o foco.
  function rerenderKeepingFocus(id) {
    const el = document.getElementById(id);
    const pos = el.selectionStart;
    render();
    const again = document.getElementById(id);
    again.focus();
    try { again.setSelectionRange(pos, pos); } catch (e) { /* select */ }
  }

  document.addEventListener('input', (e) => {
    if (e.target.id === 'stock-q') { ui.stock.q = e.target.value; rerenderKeepingFocus('stock-q'); }
    if (e.target.id === 'recipe-q') { ui.recipes.q = e.target.value; rerenderKeepingFocus('recipe-q'); }
  });

  document.addEventListener('change', (e) => {
    if (e.target.id === 'stock-sort') { ui.stock.sort = e.target.value; render(); }
    if (e.target.id === 'recipe-cat') { ui.recipes.category = e.target.value; render(); }
    if (e.target.id === 'import-file') {
      const file = e.target.files[0];
      if (!file) return;
      file.text().then((txt) => {
        try {
          const data = JSON.parse(txt);
          if (!Array.isArray(data.items)) throw new Error('formato');
          state = { ...emptyState(), ...data, settings: { ...DEFAULT_SETTINGS, ...(data.settings || {}) } };
          save(); render(); toast('Backup importado');
        } catch (err) {
          toast('Arquivo inválido. Use um backup exportado por este app.');
        }
      });
    }
  });

  document.addEventListener('submit', (e) => {
    if (e.target.id === 'shop-form') {
      e.preventDefault();
      const input = $('#shop-input');
      const parts = input.value.split(/[;\n]+|,(?!\d)/).map((t) => C.parseIngredientLine(t)).filter(Boolean);
      if (!parts.length) return;
      const added = parts.filter((p) => addToShopping(p.name, p.qty, p.unit));
      if (!added.length) toast('Esses itens já estão na lista');
      else if (added.length > 1) toast(`${added.length} itens adicionados`);
      save(); render();
      $('#shop-input').focus();
    }
    if (e.target.id === 'settings-form') {
      e.preventDefault();
      const f = e.target;
      state.settings.basics = f.basics.value.split(',').map((s) => s.trim()).filter(Boolean);
      state.settings.soonDays = Math.max(1, parseInt(f.soonDays.value, 10) || 3);
      save(); render(); toast('Preferências salvas');
    }
  });

  window.addEventListener('hashchange', () => { ui.tab = location.hash.slice(1); render(); });
  window.addEventListener('storage', (e) => { if (e.key === STORAGE_KEY) { state = loadState(); render(); } });

  $$('[data-icon]').forEach((el) => (el.innerHTML = icon(el.dataset.icon, '')));
  boot();
})();
