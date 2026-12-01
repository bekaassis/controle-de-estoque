/*
 * Lógica central do controle de estoque: normalização de nomes,
 * conversão de unidades, validade, sugestão de receitas e baixa de estoque.
 * Não depende do navegador, então pode ser testada com Node.
 */
(function (global) {
  'use strict';

  // ---------------------------------------------------------------------------
  // Unidades
  // ---------------------------------------------------------------------------
  // Unidades do mesmo grupo convertem direto entre si (fator relativo à base).
  // Entre grupos diferentes a conversão passa por gramas, usando a densidade
  // ou o peso médio por unidade do ingrediente (aproximado).
  const UNITS = {
    g: { group: 'massa', factor: 1, label: 'g' },
    kg: { group: 'massa', factor: 1000, label: 'kg' },
    ml: { group: 'volume', factor: 1, label: 'ml' },
    l: { group: 'volume', factor: 1000, label: 'L' },
    xicara: { group: 'volume', factor: 240, label: 'xícara', plural: 'xícaras' },
    colher_sopa: { group: 'volume', factor: 15, label: 'colher (sopa)', plural: 'colheres (sopa)' },
    colher_cha: { group: 'volume', factor: 5, label: 'colher (chá)', plural: 'colheres (chá)' },
    un: { group: 'unidade', factor: 1, label: 'un' },
    duzia: { group: 'unidade', factor: 12, label: 'dúzia', plural: 'dúzias' },
    lata: { group: 'unidade', factor: 1, label: 'lata', plural: 'latas' },
    caixa: { group: 'unidade', factor: 1, label: 'caixa', plural: 'caixas' },
    pacote: { group: 'unidade', factor: 1, label: 'pacote', plural: 'pacotes' },
    maco: { group: 'unidade', factor: 1, label: 'maço', plural: 'maços' },
    fatia: { group: 'unidade', factor: 1, label: 'fatia', plural: 'fatias' },
    dente: { group: 'dente', factor: 1, label: 'dente', plural: 'dentes', grams: 5 },
    cabeca: { group: 'dente', factor: 10, label: 'cabeça', plural: 'cabeças', grams: 50 },
  };

  // Unidades oferecidas no cadastro de estoque (as demais aparecem só em receitas).
  const STOCK_UNITS = ['un', 'g', 'kg', 'ml', 'l', 'duzia', 'pacote', 'lata', 'caixa', 'maco', 'cabeca', 'fatia'];

  const LOCATIONS = {
    geladeira: 'Geladeira',
    despensa: 'Despensa',
    freezer: 'Freezer',
    cafe: 'Café',
    limpeza: 'Limpeza',
    higiene: 'Higiene',
  };

  // Locais cujos itens não são comida: ficam no estoque, mas nunca entram nas receitas.
  const NON_FOOD_LOCATIONS = new Set(['limpeza', 'higiene']);

  // Densidade aproximada (g/ml) para converter medidas caseiras em peso.
  const DENSITY = {
    'farinha': 0.5, 'farinha trigo': 0.5, 'farinha mandioca': 0.6, 'farinha rosca': 0.45,
    'acucar': 0.8, 'acucar mascavo': 0.75, 'arroz': 0.8, 'feijao': 0.8, 'fuba': 0.6,
    'aveia': 0.35, 'polvilho': 0.6, 'tapioca': 0.6, 'goma tapioca': 0.6,
    'flocao': 0.4, 'flocao milho': 0.4, 'cuscuz': 0.4, 'macarrao': 0.4,
    'chocolate po': 0.45, 'achocolatado': 0.45, 'cacau': 0.45, 'canela': 0.5,
    'manteiga': 0.95, 'margarina': 0.95, 'oleo': 0.92, 'azeite': 0.92,
    'leite': 1.03, 'leite po': 0.5, 'leite condensado': 1.3, 'creme leite': 1.0,
    'sal': 1.2, 'queijo ralado': 0.4, 'coco ralado': 0.35, 'fermento': 0.8,
    'mel': 1.4, 'ketchup': 1.1, 'mostarda': 1.1, 'shoyu': 1.15, 'vinagre': 1.0,
    'molho tomate': 1.05, 'maionese': 0.95, 'granulado': 0.6,
  };

  // Peso médio (g) de uma unidade (ou embalagem / fatia / maço).
  const UNIT_WEIGHT = {
    'ovo': 50, 'tomate': 120, 'cebola': 150, 'batata': 170, 'cenoura': 120,
    'banana': 100, 'limao': 80, 'abobrinha': 250, 'pimentao': 150, 'maca': 150,
    'maracuja': 150, 'laranja': 180, 'alho': 50, 'alface': 300, 'couve': 200,
    'cheiro verde': 50, 'brocolis': 400, 'pao': 50, 'pao forma': 25,
    'presunto': 15, 'queijo': 20, 'louro': 0.2, 'pepino': 200, 'chuchu': 300,
    'leite condensado': 395, 'creme leite': 200, 'milho': 170, 'ervilha': 170,
    'atum': 120, 'sardinha': 125, 'molho tomate': 340, 'extrato tomate': 140,
    'leite coco': 200, 'linguica': 250, 'linguica calabresa': 250,
    'champignon': 100, 'requeijao': 200,
  };

  // ---------------------------------------------------------------------------
  // Nomes
  // ---------------------------------------------------------------------------
  const STOPWORDS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'com', 'a', 'o', 'para', 'tipo', 'sem']);

  // Palavras que transformam o produto em outro (ex.: "leite" x "leite condensado").
  // Se a diferença entre dois nomes inclui uma delas, eles NÃO são o mesmo item.
  const MODIFIERS = new Set([
    'condensado', 'creme', 'po', 'coco', 'molho', 'extrato', 'suco', 'polpa',
    'caldo', 'rosca', 'mandioca', 'milho', 'amendoim', 'pao', 'doce', 'palha',
    'farinha', 'codorna', 'achocolatado', 'gelatina', 'iogurte', 'requeijao',
    'tempero', 'essencia', 'calda', 'moida', 'biscoito', 'bolacha', 'sorvete', 'pudim',
  ]);

  function stripAccents(s) {
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }

  function normalize(s) {
    return stripAccents(s).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function singular(w) {
    if (w.length <= 3) return w;
    if (w.endsWith('oes') || w.endsWith('aes')) return w.slice(0, -3) + 'ao';
    if (w.endsWith('ns')) return w.slice(0, -2) + 'm';
    if (/[rz]es$/.test(w)) return w.slice(0, -2);
    if (w.endsWith('is') && w.length > 4) return w.slice(0, -2) + 'l';
    if (w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
    return w;
  }

  function tokens(name) {
    return normalize(name)
      .split(' ')
      .filter((t) => t && !STOPWORDS.has(t))
      .map(singular);
  }

  // Chave usada para agrupar lotes do mesmo produto.
  function itemKey(name) {
    return tokens(name).join(' ');
  }

  // Um ingrediente pode ter alternativas: "manteiga ou margarina".
  function alternatives(name) {
    return String(name || '')
      .split(/\s+ou\s+|\s*\/\s*/i)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  // Pontua quanto o nome de um item do estoque corresponde a um ingrediente.
  // -1 = não corresponde. Quanto maior, melhor.
  function tokenScore(a, b) {
    if (!a.length || !b.length) return -1;
    const A = new Set(a);
    const B = new Set(b);
    const aInB = a.every((t) => B.has(t));
    const bInA = b.every((t) => A.has(t));
    if (!aInB && !bInA) return -1;
    const extras = aInB ? b.filter((t) => !A.has(t)) : a.filter((t) => !B.has(t));
    if (extras.some((t) => MODIFIERS.has(t))) return -1;
    return 100 - extras.length * 10 - (aInB ? 0 : 5);
  }

  function matchScore(ingredientName, itemName) {
    const itemTokens = tokens(itemName);
    let best = -1;
    alternatives(ingredientName).forEach((alt, i) => {
      const s = tokenScore(tokens(alt), itemTokens);
      if (s >= 0) best = Math.max(best, s - i); // leve preferência pela 1ª opção
    });
    return best;
  }

  // As chaves das tabelas passam pela mesma normalização dos nomes.
  function normTable(table) {
    const out = {};
    for (const k of Object.keys(table)) out[itemKey(k)] = table[k];
    return out;
  }
  const DENSITY_N = normTable(DENSITY);
  const UNIT_WEIGHT_N = normTable(UNIT_WEIGHT);

  function lookupMeta(table, name) {
    const tk = tokens(name);
    const key = tk.join(' ');
    if (key in table) return table[key];
    let bestKey = null;
    let bestLen = 0;
    const set = new Set(tk);
    for (const k of Object.keys(table)) {
      const kt = k.split(' ');
      if (kt.length > bestLen && kt.every((t) => set.has(t))) {
        bestKey = k;
        bestLen = kt.length;
      }
    }
    return bestKey ? table[bestKey] : undefined;
  }

  // ---------------------------------------------------------------------------
  // Conversão
  // ---------------------------------------------------------------------------
  function toGrams(qty, unit, name) {
    const u = UNITS[unit];
    if (!u) return null;
    if (u.group === 'massa') return { g: qty * u.factor, approx: false };
    if (u.group === 'volume') {
      const d = lookupMeta(DENSITY_N, name);
      return { g: qty * u.factor * (d || 1), approx: true };
    }
    if (u.group === 'dente') return { g: qty * u.grams, approx: true };
    if (u.group === 'unidade') {
      const w = lookupMeta(UNIT_WEIGHT_N, name);
      if (!w) return null;
      return { g: qty * u.factor * w, approx: true };
    }
    return null;
  }

  function fromGrams(grams, unit, name) {
    const u = UNITS[unit];
    if (!u) return null;
    if (u.group === 'massa') return grams / u.factor;
    if (u.group === 'volume') return grams / ((lookupMeta(DENSITY_N, name) || 1) * u.factor);
    if (u.group === 'dente') return grams / u.grams;
    if (u.group === 'unidade') {
      const w = lookupMeta(UNIT_WEIGHT_N, name);
      return w ? grams / (w * u.factor) : null;
    }
    return null;
  }

  /**
   * Converte uma quantidade entre unidades. Retorna { value, approx } ou null
   * quando não é possível converter (ex.: "un" de algo sem peso conhecido em "g").
   */
  function convert(qty, from, to, name) {
    const a = UNITS[from];
    const b = UNITS[to];
    if (!a || !b) return null;
    if (from === to) return { value: qty, approx: false };
    if (a.group === b.group) return { value: (qty * a.factor) / b.factor, approx: false };
    const g = toGrams(qty, from, name);
    if (!g) return null;
    const v = fromGrams(g.g, to, name);
    if (v == null) return null;
    return { value: v, approx: true };
  }

  function round(n, d = 3) {
    const f = Math.pow(10, d);
    return Math.round(n * f) / f;
  }

  function formatNumber(n) {
    if (n == null || isNaN(n)) return '';
    const r = round(n, n < 10 ? 2 : 1);
    return r.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
  }

  function formatQty(qty, unit) {
    if (!qty) return 'a gosto';
    const u = UNITS[unit] || { label: unit };
    const label = qty > 1 && u.plural ? u.plural : u.label;
    return `${formatNumber(qty)} ${label}`;
  }

  // ---------------------------------------------------------------------------
  // Validade
  // ---------------------------------------------------------------------------
  function todayISO(d = new Date()) {
    const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
    return z.toISOString().slice(0, 10);
  }

  function daysUntil(dateStr, today) {
    if (!dateStr) return null;
    const t = Date.UTC(...today.split('-').map((n, i) => (i === 1 ? n - 1 : +n)));
    const d = Date.UTC(...dateStr.split('-').map((n, i) => (i === 1 ? n - 1 : +n)));
    return Math.round((d - t) / 86400000);
  }

  function expiryInfo(dateStr, today) {
    const days = daysUntil(dateStr, today);
    if (days == null) return { status: 'sem', days: null, label: 'sem validade' };
    if (days < 0) return { status: 'vencido', days, label: days === -1 ? 'venceu ontem' : `venceu há ${-days} dias` };
    if (days === 0) return { status: 'urgente', days, label: 'vence hoje' };
    if (days === 1) return { status: 'urgente', days, label: 'vence amanhã' };
    if (days <= 3) return { status: 'urgente', days, label: `vence em ${days} dias` };
    if (days <= 7) return { status: 'atencao', days, label: `vence em ${days} dias` };
    return { status: 'ok', days, label: `vence em ${days} dias` };
  }

  function isExpired(item, today) {
    const d = daysUntil(item.expiry, today);
    return d != null && d < 0;
  }

  // Ordem "primeiro que vence, primeiro que sai".
  function fefo(a, b) {
    if (a.expiry && b.expiry && a.expiry !== b.expiry) return a.expiry < b.expiry ? -1 : 1;
    if (a.expiry && !b.expiry) return -1;
    if (!a.expiry && b.expiry) return 1;
    return (a.addedAt || '') < (b.addedAt || '') ? -1 : 1;
  }

  function usableItems(items, today) {
    return items.filter((i) => i.quantity > 0 && !isExpired(i, today) && !NON_FOOD_LOCATIONS.has(i.location));
  }

  // ---------------------------------------------------------------------------
  // Receitas
  // ---------------------------------------------------------------------------
  function isBasic(ingredientName, basics) {
    return (basics || []).some((b) => matchScore(ingredientName, b) >= 0);
  }

  // Agrupa lotes compatíveis com o ingrediente por produto (chave), do mais
  // parecido para o menos parecido.
  function candidateGroups(ingredientName, items, today) {
    const groups = new Map();
    for (const it of usableItems(items, today)) {
      const score = matchScore(ingredientName, it.name);
      if (score < 0) continue;
      const key = itemKey(it.name);
      if (!groups.has(key)) groups.set(key, { key, name: it.name, score, lots: [] });
      groups.get(key).lots.push(it);
    }
    return [...groups.values()]
      .map((g) => ({ ...g, lots: g.lots.sort(fefo) }))
      .sort((a, b) => b.score - a.score || fefo(a.lots[0], b.lots[0]));
  }

  // Quanto existe de um grupo de lotes, expresso na unidade pedida.
  function availableIn(lots, unit, name) {
    let total = 0;
    let unknown = false;
    let approx = false;
    for (const lot of lots) {
      const c = convert(lot.quantity, lot.unit, unit, name || lot.name);
      if (!c) unknown = true;
      else {
        total += c.value;
        approx = approx || c.approx;
      }
    }
    return { total, unknown, approx };
  }

  /**
   * Analisa uma receita contra o estoque.
   * status por ingrediente: 'basico' | 'ok' | 'parcial' | 'faltando' | 'opcional'
   */
  function analyzeRecipe(recipe, items, settings, today, multiplier = 1) {
    const basics = (settings && settings.basics) || [];
    const soonDays = (settings && settings.soonDays) || 3;
    const rows = [];
    let required = 0;
    let ok = 0;
    let expiringUsed = [];

    for (const ing of recipe.ingredients) {
      const needed = (ing.qty || 0) * multiplier;
      if (isBasic(ing.name, basics)) {
        rows.push({ ing, needed, status: 'basico' });
        continue;
      }
      const groups = candidateGroups(ing.name, items, today);
      const lots = groups.flatMap((g) => g.lots);
      let status;
      let have = null;
      if (!lots.length) {
        status = ing.optional ? 'opcional' : 'faltando';
      } else if (!needed) {
        status = 'ok';
      } else {
        have = availableIn(lots, ing.unit, ing.name);
        status = have.unknown || have.total + 1e-9 >= needed ? 'ok' : 'parcial';
        if (ing.optional && status === 'parcial') status = 'ok';
      }
      if (!ing.optional) {
        required++;
        if (status === 'ok') ok++;
      }
      if (lots.length) {
        const soon = lots.filter((l) => {
          const d = daysUntil(l.expiry, today);
          return d != null && d <= soonDays;
        });
        expiringUsed = expiringUsed.concat(soon);
      }
      rows.push({ ing, needed, status, have, groups });
    }

    const missing = rows.filter((r) => r.status === 'faltando');
    const partial = rows.filter((r) => r.status === 'parcial');
    const canMake = missing.length === 0 && partial.length === 0;
    return {
      recipe,
      rows,
      required,
      ok,
      missing,
      partial,
      canMake,
      ratio: required ? ok / required : 1,
      expiringUsed: [...new Map(expiringUsed.map((l) => [l.id, l])).values()],
    };
  }

  function suggestRecipes(recipes, items, settings, today) {
    return recipes
      .map((r) => analyzeRecipe(r, items, settings, today))
      .map((a) => {
        const lacking = a.missing.length + a.partial.length;
        let category = 'outras';
        if (a.canMake) category = 'pode';
        else if (lacking <= 2 && a.ratio >= 0.5) category = 'quase';
        return { ...a, lacking, category };
      })
      .sort((a, b) => {
        const order = { pode: 0, quase: 1, outras: 2 };
        return (
          order[a.category] - order[b.category] ||
          b.expiringUsed.length - a.expiringUsed.length ||
          a.lacking - b.lacking ||
          b.ratio - a.ratio ||
          a.recipe.name.localeCompare(b.recipe.name, 'pt-BR')
        );
      });
  }

  /**
   * Quanto descontar de um produto (chave) para um ingrediente, na unidade do
   * lote que vence primeiro. Retorna { amount, unit, approx, manual }.
   */
  function suggestAmount(ing, multiplier, key, items, today) {
    const lots = usableItems(items, today).filter((i) => itemKey(i.name) === key).sort(fefo);
    if (!lots.length) return null;
    const unit = lots[0].unit;
    const needed = (ing.qty || 0) * multiplier;
    if (!needed) return { amount: 0, unit, approx: false, manual: true };
    const c = convert(needed, ing.unit, unit, ing.name);
    if (!c) return { amount: null, unit, approx: false, manual: true };
    return { amount: round(c.value, 3), unit, approx: c.approx, manual: false };
  }

  // Monta o plano de baixa sugerido ao preparar uma receita.
  function planDeduction(recipe, items, settings, today, multiplier = 1) {
    const analysis = analyzeRecipe(recipe, items, settings, today, multiplier);
    return analysis.rows
      .filter((r) => r.status !== 'basico')
      .map((r) => {
        const groups = r.groups || [];
        const chosen = groups[0] || null;
        const suggestion = chosen ? suggestAmount(r.ing, multiplier, chosen.key, items, today) : null;
        return {
          ing: r.ing,
          needed: r.needed,
          status: r.status,
          options: groups.map((g) => ({ key: g.key, name: g.name })),
          key: chosen ? chosen.key : null,
          ...(suggestion || { amount: null, unit: null, approx: false, manual: true }),
        };
      });
  }

  /**
   * Desconta `amount` (em `unit`) dos lotes do produto `key`, começando pelo
   * que vence primeiro. Não altera o array original.
   * Retorna { items, deducted, shortfall, emptied }.
   */
  function deductFromStock(items, key, amount, unit, today) {
    let remaining = amount;
    const next = items.map((i) => ({ ...i }));
    const lots = next
      .filter((i) => itemKey(i.name) === key && i.quantity > 0 && !isExpired(i, today))
      .sort(fefo);
    const emptied = [];
    for (const lot of lots) {
      if (remaining <= 1e-9) break;
      const inLot = convert(remaining, unit, lot.unit, lot.name);
      if (!inLot) continue;
      const take = Math.min(lot.quantity, inLot.value);
      lot.quantity = round(lot.quantity - take);
      const back = convert(take, lot.unit, unit, lot.name);
      remaining = round(remaining - (back ? back.value : 0), 6);
      if (lot.quantity <= 1e-6) {
        lot.quantity = 0;
        emptied.push(lot);
      }
    }
    const emptiedIds = new Set(emptied.map((l) => l.id));
    return {
      items: next.filter((i) => !emptiedIds.has(i.id)),
      deducted: round(amount - Math.max(remaining, 0)),
      shortfall: round(Math.max(remaining, 0)),
      emptied,
    };
  }

  // ---------------------------------------------------------------------------
  // Leitura de ingredientes digitados ("200 g de farinha de trigo")
  // ---------------------------------------------------------------------------
  const UNIT_PATTERNS = [
    [/^colher(?:es)?\s+(?:de\s+)?sopa\b/, 'colher_sopa'],
    [/^colher(?:es)?\s+(?:de\s+)?(?:cha|cafe)\b/, 'colher_cha'],
    [/^(?:xicaras?|xic\.?)(?:\s+de\s+cha)?(?=\s|$)/, 'xicara'],
    [/^copos?(?:\s+americanos?)?\b/, 'xicara'],
    [/^(?:kg|quilos?|kilos?)\b/, 'kg'],
    [/^(?:g|gr|gramas?)\b/, 'g'],
    [/^(?:ml|mililitros?)\b/, 'ml'],
    [/^(?:l|litros?)\b/, 'l'],
    [/^(?:un|und|unid|unidades?)\b\.?/, 'un'],
    [/^duzias?\b/, 'duzia'],
    [/^dentes?\b/, 'dente'],
    [/^cabecas?\b/, 'cabeca'],
    [/^latas?\b/, 'lata'],
    [/^caixas?(?:inhas?)?\b/, 'caixa'],
    [/^(?:pacotes?|saches?|saquinhos?)\b/, 'pacote'],
    [/^folhas?\b/, 'un'],
    [/^macos?\b/, 'maco'],
    [/^fatias?\b/, 'fatia'],
    [/^pitadas?\b/, 'pitada'],
  ];

  function parseNumber(s) {
    s = s.trim();
    let m = s.match(/^(\d+)\s+(\d+)\/(\d+)$/);
    if (m) return +m[1] + m[2] / m[3];
    m = s.match(/^(\d+)\/(\d+)$/);
    if (m) return m[1] / m[2];
    return parseFloat(s.replace(',', '.'));
  }

  function parseIngredientLine(line) {
    let text = String(line || '').trim().replace(/^[-*•]\s*/, '');
    if (!text) return null;
    let optional = false;
    if (/\(?\bopcional\b\)?/i.test(text)) {
      optional = true;
      text = text.replace(/\(?\bopcional\b\)?/gi, '').trim();
    }
    let toTaste = false;
    if (/\ba gosto\b/i.test(text)) {
      toTaste = true;
      text = text.replace(/\ba gosto\b/gi, '').trim();
    }
    let qty = 0;
    const qm = text.match(/^(\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:[.,]\d+)?)\s*/);
    if (qm) {
      qty = parseNumber(qm[1]);
      text = text.slice(qm[0].length);
    } else if (/^(meia|meio)\s+/i.test(text)) {
      qty = 0.5;
      text = text.replace(/^(meia|meio)\s+/i, '');
    } else if (/^uma?\s+/i.test(text)) {
      qty = 1;
      text = text.replace(/^uma?\s+/i, '');
    }
    // Comparação sem acento mantendo o mesmo comprimento do texto original.
    const plain = [...text.toLowerCase()].map((c) => c.normalize('NFD')[0]).join('');
    let unit = null;
    for (const [re, u] of UNIT_PATTERNS) {
      const m = plain.match(re);
      if (m) {
        unit = u;
        text = text.slice(m[0].length).trim();
        break;
      }
    }
    if (unit === 'pitada') {
      unit = 'un';
      qty = 0;
    }
    text = text.replace(/^(de|do|da|dos|das)\s+/i, '').replace(/[,.;]+$/, '').trim();
    if (!text) return null;
    if (toTaste) qty = 0;
    return {
      name: text.charAt(0).toUpperCase() + text.slice(1),
      qty: qty || 0,
      unit: unit || 'un',
      optional,
    };
  }

  function ingredientToLine(ing) {
    const opt = ing.optional ? ' (opcional)' : '';
    if (!ing.qty) return `${ing.name} a gosto${opt}`;
    const u = UNITS[ing.unit];
    const unitTxt = ing.unit === 'un' ? '' : ` ${ing.qty > 1 && u.plural ? u.plural : u.label} de`;
    return `${formatNumber(ing.qty)}${unitTxt} ${ing.name}${opt}`;
  }

  const api = {
    UNITS,
    STOCK_UNITS,
    LOCATIONS,
    normalize,
    tokens,
    itemKey,
    matchScore,
    convert,
    round,
    formatNumber,
    formatQty,
    todayISO,
    daysUntil,
    expiryInfo,
    isExpired,
    fefo,
    usableItems,
    isBasic,
    candidateGroups,
    analyzeRecipe,
    suggestRecipes,
    suggestAmount,
    planDeduction,
    deductFromStock,
    parseIngredientLine,
    ingredientToLine,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.Core = api;
})(typeof window !== 'undefined' ? window : globalThis);
