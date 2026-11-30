/*
 * Receitas que já vêm no aplicativo. Os ingredientes são escritos como texto
 * ("2 xícaras de farinha de trigo") e interpretados por Core.parseIngredientLine,
 * igual às receitas que você cadastra.
 * Use "ou" para alternativas e "(opcional)" para o que não é obrigatório.
 */
(function (global) {
  'use strict';

  const RAW = [
    {
      id: 'arroz-branco', emoji: '🍚', name: 'Arroz branco soltinho', category: 'Acompanhamento', time: 25, servings: 4,
      ingredients: ['1 xícara de arroz', '2 dentes de alho', '1/2 cebola', '1 colher de sopa de óleo', 'Sal a gosto', '2 xícaras de água'],
      steps: 'Refogue a cebola e o alho no óleo. Junte o arroz e frite por 1 minuto. Acrescente a água fervente e o sal, tampe parcialmente e cozinhe em fogo baixo até secar (cerca de 15 min).',
    },
    {
      id: 'feijao', emoji: '🫘', name: 'Feijão caseiro', category: 'Acompanhamento', time: 60, servings: 6,
      ingredients: ['250 g de feijão', '3 dentes de alho', '1 cebola', '2 colheres de sopa de óleo', '100 g de bacon (opcional)', '2 folhas de louro (opcional)', 'Sal a gosto'],
      steps: 'Deixe o feijão de molho por 8 h e descarte a água. Cozinhe na pressão com água e louro por 25-30 min. Refogue bacon, cebola e alho no óleo, junte uma concha de feijão, amasse e devolva à panela. Acerte o sal e ferva por 10 min.',
    },
    {
      id: 'omelete', emoji: '🍳', name: 'Omelete', category: 'Rápida', time: 10, servings: 1,
      ingredients: ['3 ovos', '2 colheres de sopa de leite (opcional)', '50 g de queijo (opcional)', '1 tomate (opcional)', 'Cheiro-verde a gosto (opcional)', '1 colher de chá de manteiga', 'Sal a gosto'],
      steps: 'Bata os ovos com leite e sal. Derreta a manteiga em frigideira, despeje os ovos e, quando começar a firmar, coloque o recheio. Dobre ao meio e sirva.',
    },
    {
      id: 'ovos-mexidos', emoji: '🍳', name: 'Ovos mexidos cremosos', category: 'Rápida', time: 5, servings: 1,
      ingredients: ['3 ovos', '1 colher de sopa de manteiga', '2 colheres de sopa de leite (opcional)', 'Sal a gosto'],
      steps: 'Bata levemente os ovos com o leite. Em fogo baixo, derreta a manteiga e mexa os ovos sem parar até ficarem cremosos. Tempere com sal.',
    },
    {
      id: 'misto-quente', emoji: '🥪', name: 'Misto quente', category: 'Rápida', time: 5, servings: 1,
      ingredients: ['2 fatias de pão de forma', '2 fatias de presunto', '2 fatias de queijo', '1 colher de chá de manteiga'],
      steps: 'Monte o sanduíche com presunto e queijo, passe manteiga por fora e doure dos dois lados em frigideira ou sanduicheira.',
    },
    {
      id: 'tapioca', emoji: '🫓', name: 'Tapioca recheada', category: 'Rápida', time: 10, servings: 1,
      ingredients: ['4 colheres de sopa de goma de tapioca ou tapioca', '50 g de queijo (opcional)', '2 fatias de presunto (opcional)', '1 colher de chá de manteiga (opcional)'],
      steps: 'Espalhe a goma peneirada em frigideira antiaderente quente. Quando as bolinhas se unirem, vire, recheie e dobre.',
    },
    {
      id: 'cuscuz', emoji: '🌽', name: 'Cuscuz nordestino', category: 'Café da manhã', time: 15, servings: 2,
      ingredients: ['2 xícaras de flocão de milho ou cuscuz', '1/2 xícara de água', '1 colher de sopa de manteiga (opcional)', '2 ovos (opcional)', 'Sal a gosto'],
      steps: 'Hidrate o flocão com a água e o sal por 10 min. Coloque na cuscuzeira e cozinhe no vapor por 10 min. Sirva com manteiga e ovo.',
    },
    {
      id: 'mingau-aveia', emoji: '🥣', name: 'Mingau de aveia', category: 'Café da manhã', time: 10, servings: 1,
      ingredients: ['4 colheres de sopa de aveia', '250 ml de leite', '1 colher de sopa de açúcar ou mel (opcional)', 'Canela a gosto (opcional)', '1 banana (opcional)'],
      steps: 'Leve o leite e a aveia ao fogo baixo, mexendo até engrossar (5 min). Adoce e finalize com canela e banana.',
    },
    {
      id: 'vitamina-banana', emoji: '🥤', name: 'Vitamina de banana', category: 'Café da manhã', time: 5, servings: 2,
      ingredients: ['2 bananas', '300 ml de leite', '2 colheres de sopa de aveia (opcional)', '1 colher de sopa de açúcar ou mel (opcional)'],
      steps: 'Bata tudo no liquidificador e sirva gelado.',
    },
    {
      id: 'panqueca-americana', emoji: '🥞', name: 'Panqueca americana', category: 'Café da manhã', time: 20, servings: 3,
      ingredients: ['1 1/2 xícara de farinha de trigo', '1 1/4 xícara de leite', '1 ovo', '2 colheres de sopa de açúcar', '1 colher de sopa de fermento em pó', '2 colheres de sopa de manteiga', 'Sal a gosto'],
      steps: 'Misture os secos. Junte leite, ovo e manteiga derretida sem bater demais. Doure conchas pequenas em frigideira untada, virando quando surgirem bolhas.',
    },
    {
      id: 'macarrao-alho-oleo', emoji: '🍝', name: 'Macarrão alho e óleo', category: 'Prato principal', time: 15, servings: 2,
      ingredients: ['250 g de macarrão', '4 dentes de alho', '4 colheres de sopa de azeite ou óleo', 'Cheiro-verde a gosto (opcional)', 'Sal a gosto'],
      steps: 'Cozinhe o macarrão em água com sal. Doure o alho fatiado no azeite em fogo baixo, junte o macarrão escorrido e misture. Finalize com cheiro-verde.',
    },
    {
      id: 'macarrao-bolonhesa', emoji: '🍝', name: 'Macarrão à bolonhesa', category: 'Prato principal', time: 35, servings: 4,
      ingredients: ['500 g de macarrão', '500 g de carne moída', '1 sachê de molho de tomate', '1 cebola', '2 dentes de alho', '2 colheres de sopa de óleo', '50 g de queijo ralado (opcional)', 'Sal a gosto'],
      steps: 'Refogue cebola e alho, junte a carne e frite até perder a cor. Adicione o molho e cozinhe por 15 min. Sirva sobre o macarrão cozido com queijo ralado.',
    },
    {
      id: 'strogonoff-frango', emoji: '🍛', name: 'Strogonoff de frango', category: 'Prato principal', time: 30, servings: 4,
      ingredients: ['500 g de frango', '1 caixinha de creme de leite', '2 colheres de sopa de ketchup', '1 colher de sopa de mostarda', '1 cebola', '2 dentes de alho', '100 g de champignon (opcional)', '1 colher de sopa de manteiga', 'Sal a gosto'],
      steps: 'Doure o frango em cubos na manteiga com cebola e alho. Junte ketchup, mostarda e champignon e cozinhe 10 min. Desligue o fogo e misture o creme de leite.',
    },
    {
      id: 'frango-grelhado', emoji: '🍗', name: 'Frango grelhado com limão', category: 'Prato principal', time: 25, servings: 2,
      ingredients: ['500 g de frango', '1 limão', '2 dentes de alho', '1 colher de sopa de azeite', 'Sal a gosto', 'Pimenta-do-reino a gosto'],
      steps: 'Tempere os filés com limão, alho amassado, sal e pimenta por 15 min. Grelhe em frigideira untada com azeite, 4 min de cada lado.',
    },
    {
      id: 'bife-acebolado', emoji: '🥩', name: 'Bife acebolado', category: 'Prato principal', time: 20, servings: 2,
      ingredients: ['500 g de bife ou carne', '2 cebolas', '2 dentes de alho', '2 colheres de sopa de óleo', 'Sal a gosto'],
      steps: 'Tempere os bifes com alho e sal. Frite em óleo bem quente e reserve. Na mesma frigideira, doure a cebola em rodelas e sirva por cima.',
    },
    {
      id: 'carne-panela', emoji: '🍲', name: 'Carne de panela com legumes', category: 'Prato principal', time: 70, servings: 5,
      ingredients: ['1 kg de carne', '3 batatas', '2 cenouras', '1 cebola', '3 dentes de alho', '2 tomates', '2 colheres de sopa de óleo', 'Sal a gosto'],
      steps: 'Sele a carne em pedaços no óleo. Junte cebola, alho e tomate, cubra com água e cozinhe na pressão por 35 min. Adicione batata e cenoura e cozinhe mais 10 min.',
    },
    {
      id: 'escondidinho', emoji: '🥘', name: 'Escondidinho de carne moída', category: 'Prato principal', time: 50, servings: 5,
      ingredients: ['1 kg de batata', '500 g de carne moída', '1/2 xícara de leite', '2 colheres de sopa de manteiga', '1 cebola', '2 dentes de alho', '150 g de queijo mussarela ou queijo', '1 sachê de molho de tomate (opcional)', 'Sal a gosto'],
      steps: 'Cozinhe as batatas e faça um purê com leite e manteiga. Refogue a carne com cebola, alho e molho. Monte camadas (carne, purê, queijo) e gratine no forno por 20 min.',
    },
    {
      id: 'panqueca-carne', emoji: '🌯', name: 'Panqueca de carne', category: 'Prato principal', time: 45, servings: 4,
      ingredients: ['1 xícara de farinha de trigo', '1 xícara de leite', '2 ovos', '1 colher de sopa de óleo', '300 g de carne moída', '1 sachê de molho de tomate', '100 g de queijo (opcional)', 'Sal a gosto'],
      steps: 'Bata farinha, leite, ovos, óleo e sal. Faça discos finos em frigideira. Recheie com a carne refogada, enrole, cubra com molho e queijo e leve ao forno por 15 min.',
    },
    {
      id: 'torta-liquidificador', emoji: '🥧', name: 'Torta salgada de liquidificador', category: 'Prato principal', time: 50, servings: 6,
      ingredients: ['3 ovos', '1 xícara de leite', '1/2 xícara de óleo', '1 1/2 xícara de farinha de trigo', '1 colher de sopa de fermento em pó', '300 g de frango', '1 lata de milho (opcional)', '1 tomate (opcional)', '1 cebola', 'Sal a gosto'],
      steps: 'Bata ovos, leite, óleo, farinha e sal; misture o fermento. Despeje metade em forma untada, espalhe o recheio de frango refogado com cebola, tomate e milho e cubra com o restante. Asse a 180 °C por 40 min.',
    },
    {
      id: 'sopa-legumes', emoji: '🍲', name: 'Sopa de legumes', category: 'Sopa', time: 40, servings: 4,
      ingredients: ['2 batatas', '2 cenouras', '1 abobrinha (opcional)', '1 cebola', '2 dentes de alho', '100 g de macarrão (opcional)', '1 colher de sopa de azeite', 'Sal a gosto'],
      steps: 'Refogue cebola e alho no azeite. Junte os legumes em cubos e 1,5 L de água. Cozinhe por 20 min, adicione o macarrão e cozinhe até ficar macio.',
    },
    {
      id: 'caldo-verde', emoji: '🥬', name: 'Caldo verde', category: 'Sopa', time: 40, servings: 4,
      ingredients: ['1 kg de batata', '1 maço de couve', '250 g de linguiça calabresa', '1 cebola', '3 dentes de alho', '2 colheres de sopa de azeite', 'Sal a gosto'],
      steps: 'Cozinhe as batatas com cebola e alho e bata no liquidificador. Doure a calabresa no azeite, junte o creme de batata e ferva. Acrescente a couve fatiada fininha e cozinhe 3 min.',
    },
    {
      id: 'pure-batata', emoji: '🥔', name: 'Purê de batata', category: 'Acompanhamento', time: 30, servings: 4,
      ingredients: ['1 kg de batata', '1 xícara de leite', '2 colheres de sopa de manteiga', 'Noz-moscada a gosto (opcional)', 'Sal a gosto'],
      steps: 'Cozinhe as batatas descascadas até ficarem macias. Amasse ainda quentes e misture leite quente, manteiga, sal e noz-moscada.',
    },
    {
      id: 'batata-assada', emoji: '🥔', name: 'Batata assada com alho', category: 'Acompanhamento', time: 45, servings: 4,
      ingredients: ['600 g de batata', '3 colheres de sopa de azeite', '3 dentes de alho', 'Alecrim a gosto (opcional)', 'Sal a gosto'],
      steps: 'Corte as batatas em gomos, misture com azeite, alho, alecrim e sal. Asse a 200 °C por 35-40 min, virando na metade.',
    },
    {
      id: 'farofa', emoji: '🥄', name: 'Farofa de manteiga', category: 'Acompanhamento', time: 15, servings: 6,
      ingredients: ['2 xícaras de farinha de mandioca', '3 colheres de sopa de manteiga', '1 cebola', '100 g de bacon (opcional)', '2 ovos (opcional)', 'Sal a gosto'],
      steps: 'Frite o bacon, junte a manteiga e doure a cebola. Mexa os ovos na panela, se usar. Adicione a farinha aos poucos, mexendo até tostar levemente.',
    },
    {
      id: 'legumes-salteados', emoji: '🥦', name: 'Legumes salteados', category: 'Acompanhamento', time: 15, servings: 3,
      ingredients: ['300 g de brócolis', '1 cenoura', '1 abobrinha (opcional)', '2 dentes de alho', '2 colheres de sopa de azeite', '2 colheres de sopa de shoyu (opcional)', 'Sal a gosto'],
      steps: 'Corte os legumes em pedaços pequenos. Salteie no azeite com alho em fogo alto por 5-7 min, mantendo crocantes. Tempere com shoyu ou sal.',
    },
    {
      id: 'salada-tomate', emoji: '🥗', name: 'Salada de tomate e cebola', category: 'Salada', time: 10, servings: 3,
      ingredients: ['3 tomates', '1/2 cebola', '2 colheres de sopa de azeite', '1 colher de sopa de vinagre (opcional)', 'Cheiro-verde a gosto (opcional)', 'Sal a gosto'],
      steps: 'Fatie tomates e cebola, tempere com azeite, vinagre, sal e cheiro-verde.',
    },
    {
      id: 'salada-atum', emoji: '🥗', name: 'Salada de atum', category: 'Salada', time: 10, servings: 2,
      ingredients: ['1 lata de atum', '1 alface', '2 tomates', '1/2 cebola (opcional)', '1 lata de milho (opcional)', '2 colheres de sopa de azeite', 'Sal a gosto'],
      steps: 'Lave e rasgue a alface, junte tomate, cebola, milho e o atum escorrido. Tempere com azeite e sal.',
    },
    {
      id: 'molho-tomate-caseiro', emoji: '🍅', name: 'Molho de tomate caseiro', category: 'Molho', time: 40, servings: 6,
      ingredients: ['1 kg de tomate', '1 cebola', '3 dentes de alho', '3 colheres de sopa de azeite', '1 colher de chá de açúcar', 'Manjericão a gosto (opcional)', 'Sal a gosto'],
      steps: 'Retire a pele e as sementes dos tomates e pique. Refogue cebola e alho no azeite, junte os tomates, açúcar e sal e cozinhe em fogo baixo por 30 min. Finalize com manjericão.',
    },
    {
      id: 'bolo-cenoura', emoji: '🥕', name: 'Bolo de cenoura', category: 'Doce', time: 60, servings: 10,
      ingredients: ['3 cenouras', '3 ovos', '3/4 xícara de óleo', '2 xícaras de açúcar', '2 xícaras de farinha de trigo', '1 colher de sopa de fermento em pó', '3 colheres de sopa de chocolate em pó ou achocolatado (opcional)'],
      steps: 'Bata cenoura, ovos e óleo no liquidificador. Misture com açúcar e farinha e, por último, o fermento. Asse a 180 °C por 40 min. Para a cobertura, ferva chocolate, açúcar e um pouco de leite até engrossar.',
    },
    {
      id: 'bolo-fuba', emoji: '🍰', name: 'Bolo de fubá', category: 'Doce', time: 55, servings: 10,
      ingredients: ['3 ovos', '1 xícara de leite', '1/2 xícara de óleo', '1 1/2 xícara de açúcar', '1 1/2 xícara de fubá', '1/2 xícara de farinha de trigo', '1 colher de sopa de fermento em pó'],
      steps: 'Bata tudo no liquidificador, menos o fermento. Misture o fermento, despeje em forma untada e asse a 180 °C por 40 min.',
    },
    {
      id: 'brigadeiro', emoji: '🍫', name: 'Brigadeiro', category: 'Doce', time: 20, servings: 20,
      ingredients: ['1 lata de leite condensado', '2 colheres de sopa de chocolate em pó ou achocolatado', '1 colher de sopa de manteiga', 'Chocolate granulado a gosto (opcional)'],
      steps: 'Cozinhe leite condensado, chocolate e manteiga em fogo baixo, mexendo até desgrudar do fundo (10 min). Espere esfriar, enrole e passe no granulado.',
    },
    {
      id: 'pudim', emoji: '🍮', name: 'Pudim de leite', category: 'Doce', time: 90, servings: 8,
      ingredients: ['1 lata de leite condensado', '400 ml de leite', '3 ovos', '1 xícara de açúcar'],
      steps: 'Derreta o açúcar até virar caramelo e forre a forma. Bata leite condensado, leite e ovos, despeje na forma e asse em banho-maria a 180 °C por 1 h. Gele antes de desenformar.',
    },
    {
      id: 'mousse-maracuja', emoji: '🍨', name: 'Mousse de maracujá', category: 'Doce', time: 15, servings: 6,
      ingredients: ['1 lata de leite condensado', '1 caixinha de creme de leite', '3 maracujás'],
      steps: 'Bata no liquidificador o leite condensado, o creme de leite e a polpa coada dos maracujás. Leve à geladeira por 3 h.',
    },
    {
      id: 'pao-queijo', emoji: '🧀', name: 'Pão de queijo', category: 'Lanche', time: 50, servings: 30,
      ingredients: ['500 g de polvilho', '1 xícara de leite', '1/2 xícara de óleo', '2 ovos', '200 g de queijo', 'Sal a gosto'],
      steps: 'Ferva leite, óleo e sal e escalde o polvilho. Quando amornar, junte os ovos e o queijo ralado e sove. Faça bolinhas e asse a 200 °C por 25 min.',
    },
  ];

  function build(Core) {
    return RAW.map((r) => ({
      ...r,
      builtin: true,
      ingredients: r.ingredients.map(Core.parseIngredientLine).filter(Boolean),
    }));
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { RAW, build };
  else global.DefaultRecipes = { RAW, build };
})(typeof window !== 'undefined' ? window : globalThis);
