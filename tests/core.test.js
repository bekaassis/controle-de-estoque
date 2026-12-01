const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../js/core.js');
const { build } = require('../js/recipes.js');

const TODAY = '2026-11-30';
const settings = { basics: ['sal', 'água', 'pimenta-do-reino'], soonDays: 3 };
let n = 0;
const item = (name, quantity, unit, expiry = '', extra = {}) => ({
  id: 'i' + ++n, name, quantity, unit, expiry, location: 'despensa', addedAt: '2026-11-01T00:00:' + String(n).padStart(2, '0'), ...extra,
});

test('nomes: acentos, plural e palavras que mudam o produto', () => {
  assert.ok(C.matchScore('Ovos', 'ovo') >= 0);
  assert.ok(C.matchScore('limões', 'Limão Taiti') >= 0);
  assert.ok(C.matchScore('arroz', 'Arroz branco tipo 1') >= 0);
  assert.ok(C.matchScore('farinha de trigo', 'Farinha') >= 0);
  assert.equal(C.matchScore('leite', 'Leite condensado'), -1);
  assert.equal(C.matchScore('leite', 'Creme de leite'), -1);
  assert.equal(C.matchScore('leite condensado', 'Leite integral'), -1);
  assert.equal(C.matchScore('tomate', 'Molho de tomate'), -1);
  assert.equal(C.matchScore('batata', 'Batata palha'), -1);
  assert.ok(C.matchScore('manteiga ou margarina', 'Margarina') >= 0);
});

test('conversão de unidades', () => {
  assert.equal(C.convert(1, 'kg', 'g').value, 1000);
  assert.equal(C.convert(2, 'xicara', 'ml').value, 480);
  assert.equal(C.convert(1, 'duzia', 'un').value, 12);
  assert.equal(C.convert(1, 'lata', 'un').value, 1);
  const farinha = C.convert(2, 'xicara', 'g', 'farinha de trigo');
  assert.equal(farinha.value, 240);
  assert.ok(farinha.approx);
  assert.equal(C.convert(3, 'un', 'kg', 'tomate').value, 0.36);
  assert.equal(C.convert(4, 'dente', 'un', 'alho').value, 0.4);
  assert.equal(C.convert(1, 'un', 'g', 'coisa desconhecida'), null);
});

test('validade', () => {
  assert.equal(C.expiryInfo('2026-11-29', TODAY).status, 'vencido');
  assert.equal(C.expiryInfo('2026-11-30', TODAY).label, 'vence hoje');
  assert.equal(C.expiryInfo('2026-12-03', TODAY).status, 'urgente');
  assert.equal(C.expiryInfo('2026-12-06', TODAY).status, 'atencao');
  assert.equal(C.expiryInfo('2027-01-30', TODAY).status, 'ok');
  assert.equal(C.expiryInfo('', TODAY).status, 'sem');
});

test('leitura de ingrediente digitado', () => {
  assert.deepEqual(C.parseIngredientLine('200 g de farinha de trigo'), { name: 'Farinha de trigo', qty: 200, unit: 'g', optional: false });
  assert.deepEqual(C.parseIngredientLine('1 1/2 xícara de leite'), { name: 'Leite', qty: 1.5, unit: 'xicara', optional: false });
  assert.deepEqual(C.parseIngredientLine('2 colheres de sopa de manteiga (opcional)'), { name: 'Manteiga', qty: 2, unit: 'colher_sopa', optional: true });
  assert.deepEqual(C.parseIngredientLine('Sal a gosto'), { name: 'Sal', qty: 0, unit: 'un', optional: false });
  assert.deepEqual(C.parseIngredientLine('3 ovos'), { name: 'Ovos', qty: 3, unit: 'un', optional: false });
  assert.deepEqual(C.parseIngredientLine('meia cebola'), { name: 'Cebola', qty: 0.5, unit: 'un', optional: false });
});

test('todas as receitas padrão são lidas', () => {
  const recipes = build(C);
  assert.ok(recipes.length >= 30);
  for (const r of recipes) {
    assert.ok(r.ingredients.length > 0, r.id);
    for (const i of r.ingredients) assert.ok(C.UNITS[i.unit], `${r.id}: ${i.name}`);
  }
});

test('sugestão: receita possível, quase e itens vencidos ignorados', () => {
  const recipes = build(C);
  const items = [
    item('Ovos', 1, 'duzia', '2026-12-20'),
    item('Manteiga', 200, 'g', '2027-01-10'),
    item('Leite', 1, 'l', '2026-11-20'), // vencido
  ];
  const s = C.suggestRecipes(recipes, items, settings, TODAY);
  const mexidos = s.find((x) => x.recipe.id === 'ovos-mexidos');
  assert.equal(mexidos.category, 'pode');
  const mingau = s.find((x) => x.recipe.id === 'mingau-aveia');
  assert.notEqual(mingau.category, 'pode');
  assert.ok(mingau.missing.some((r) => r.ing.name === 'Leite'));
  assert.equal(s[0].category, 'pode');
});

test('quantidade insuficiente vira "parcial"', () => {
  const recipe = { name: 'X', ingredients: [{ name: 'Ovo', qty: 6, unit: 'un' }] };
  const a = C.analyzeRecipe(recipe, [item('ovo', 4, 'un')], settings, TODAY);
  assert.equal(a.rows[0].status, 'parcial');
  assert.equal(C.analyzeRecipe(recipe, [item('ovo', 4, 'un')], settings, TODAY, 0.5).canMake, true);
});

test('baixa de estoque usa primeiro o lote que vence antes', () => {
  const a = item('Leite', 1, 'l', '2026-12-10');
  const b = item('Leite', 1, 'l', '2026-12-02');
  const c = item('Arroz', 5, 'kg');
  const r = C.deductFromStock([a, b, c], C.itemKey('leite'), 1500, 'ml', TODAY);
  assert.equal(r.deducted, 1500);
  assert.equal(r.shortfall, 0);
  assert.deepEqual(r.emptied.map((l) => l.id), [b.id]);
  assert.equal(r.items.find((i) => i.id === a.id).quantity, 0.5);
  assert.equal(r.items.length, 2);
  assert.equal(a.quantity, 1, 'não altera o original');
});

test('baixa maior que o estoque informa a falta', () => {
  const r = C.deductFromStock([item('Ovo', 2, 'un')], 'ovo', 5, 'un', TODAY);
  assert.equal(r.deducted, 2);
  assert.equal(r.shortfall, 3);
  assert.equal(r.items.length, 0);
});

test('plano de baixa converte para a unidade do estoque', () => {
  const recipes = build(C);
  const bolo = recipes.find((r) => r.id === 'bolo-cenoura');
  const items = [
    item('Farinha de trigo', 1, 'kg', '2027-03-01'),
    item('Açúcar', 1, 'kg'),
    item('Cenoura', 1, 'kg', '2026-12-05'),
    item('Ovos', 12, 'un', '2026-12-15'),
    item('Óleo de soja', 900, 'ml'),
    item('Fermento em pó', 100, 'g'),
  ];
  const plan = C.planDeduction(bolo, items, settings, TODAY, 1);
  const get = (name) => plan.find((p) => p.ing.name === name);
  assert.equal(get('Farinha de trigo').unit, 'kg');
  assert.equal(get('Farinha de trigo').amount, 0.24);
  assert.equal(get('Cenouras').amount, 0.36);
  assert.equal(get('Ovos').amount, 3);
  assert.equal(get('Óleo').amount, 180);
  assert.equal(C.analyzeRecipe(bolo, items, settings, TODAY).canMake, true);
});

test('itens do local Limpeza não entram nas receitas', () => {
  const recipe = { name: 'X', ingredients: [{ name: 'Vinagre', qty: 1, unit: 'colher_sopa' }] };
  const limpeza = [item('Vinagre', 1, 'l', '', { location: 'limpeza' })];
  assert.equal(C.analyzeRecipe(recipe, limpeza, settings, TODAY).canMake, false);
  const cozinha = [item('Vinagre', 1, 'l', '', { location: 'despensa' })];
  assert.equal(C.analyzeRecipe(recipe, cozinha, settings, TODAY).canMake, true);
});

test('itens do local Higiene não entram nas receitas', () => {
  const recipe = { name: 'X', ingredients: [{ name: 'Óleo de coco', qty: 1, unit: 'colher_sopa' }] };
  const higiene = [item('Óleo de coco', 200, 'ml', '', { location: 'higiene' })];
  assert.equal(C.analyzeRecipe(recipe, higiene, settings, TODAY).canMake, false);
  assert.equal(C.usableItems(higiene, TODAY).length, 0);
});
