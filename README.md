# Minha Despensa — controle de estoque da casa

Aplicativo web para gerenciar o que tem na **despensa, geladeira e freezer**: validade dos itens,
baixa automática no estoque quando você cozinha e **sugestões de receitas com o que já existe em casa**.

Funciona no navegador do celular ou do computador, sem instalar nada e sem servidor.
Os dados ficam salvos no próprio navegador.

## Duas versões

| | Página no Claude (`artifact.html`) | Navegador / GitHub Pages (`index.html`) |
| --- | --- | --- |
| Onde ficam os dados | Banco compartilhado na nuvem | Só no navegador do aparelho |
| Várias pessoas na mesma despensa | Sim, ao vivo (com acesso de edição) | Não |
| Criar receita com IA | Sim (usa a conta Claude de quem pede) | Não |
| Precisa de conta no Claude | Sim | Não |

As duas usam os mesmos arquivos de estilo e de código (`css/`, `js/`); o app detecta sozinho onde está
rodando. Um backup exportado de uma versão pode ser importado na outra.

## Como usar

1. Abra o `index.html` no navegador (dois cliques no arquivo já funcionam).
2. Cadastre seus itens:
   - **+ Item**: nome, quantidade, unidade, local (geladeira/despensa/freezer/café/limpeza/higiene) e validade.
   - **Adicionar vários**: cole uma lista, um item por linha, com validade opcional no final:
     ```
     2 kg de arroz
     1 dúzia de ovos 15/12
     3 l de leite 10/12/2026
     500 g de carne moída 05/12
     ```
3. Veja em **Receitas** o que dá para fazer:
   - **Posso fazer agora**: você tem todos os ingredientes, na quantidade certa.
   - **Falta pouco**: falta só 1 ou 2 itens (dá para mandar para a lista de compras).
   - **Aproveitar o que vence**: receitas que usam itens que estão perto de vencer.
4. Cozinhou? Abra a receita e toque em **Fiz esta receita**. O app mostra o que vai sair do
   estoque (convertendo xícaras e colheres para g, kg, ml ou L), você ajusta se quiser e confirma.
   A baixa usa primeiro o lote que vence antes. O que acabar pode ir direto para a lista de compras.
5. Usou ou jogou fora algo fora de uma receita? Use **Usar** no item para dar baixa manual.

### Outras funções

- **Início**: resumo com itens vencidos, o que vence em 7 dias e sugestões para hoje.
- **Compras**: campo “O que você quer comprar no mercado?” (aceita vários itens separados por vírgula),
  sugestões de itens que liberam mais receitas, e a receita que pediu cada item. “Guardar” cadastra no
  estoque o que foi comprado; “Compartilhar” copia a lista para mandar no WhatsApp.
- **Lista de compras da receita**: cada receita mostra o que falta comprar (e quanto) e manda tudo para
  a lista de compras com um toque.
- **Criar receita com IA** (versão no Claude): escolha tipo, porções, “só com o que tenho” ou “pode faltar
  1 ou 2 itens” e um pedido livre; a receita pode ser salva, preparada (com baixa no estoque) ou trocada por outra.
- **Minhas receitas**: cadastre as suas escrevendo os ingredientes um por linha
  (`2 xícaras de farinha de trigo`, `Sal a gosto`, `Queijo ralado (opcional)`, `manteiga ou margarina`).
  As receitas padrão podem ser ocultadas ou copiadas para você editar.
- **Mais**: itens básicos que você sempre tem (sal, água…), backup (exportar/importar),
  exportação do estoque para planilha (CSV) e histórico de movimentações.

> **Importante:** os dados ficam no navegador em que você usa o app. Faça um backup em
> **Mais → Exportar backup** de vez em quando, e use **Importar backup** para levar os dados
> para outro aparelho.

## Usar no celular

Publique a pasta em qualquer hospedagem de site estático (por exemplo, GitHub Pages:
*Settings → Pages → Deploy from a branch*) e abra o endereço no celular. No navegador, use
“Adicionar à tela inicial” para ter um ícone como se fosse um app.

## Como funciona por dentro

| Arquivo | O que faz |
| --- | --- |
| `index.html`, `css/styles.css` | Página e visual (claro/escuro, celular e computador) |
| `js/core.js` | Lógica: nomes de ingredientes, conversão de unidades, validade, sugestões e baixa |
| `js/recipes.js` | 34 receitas caseiras que já vêm no app |
| `js/app.js` | Telas, formulários e armazenamento (localStorage) |
| `tests/core.test.js` | Testes da lógica |

- **Ingredientes x itens do estoque**: a comparação ignora acentos, maiúsculas e plural
  (“Ovos” = “ovo”, “Arroz branco tipo 1” serve para “arroz”), mas não confunde produtos
  diferentes (“leite” ≠ “leite condensado” ≠ “creme de leite”).
- **Unidades**: g/kg, ml/L, xícara e colheres, unidade/dúzia/lata/caixa/pacote, dentes e cabeças de alho.
  Conversões entre peso, volume e unidade usam densidades e pesos médios aproximados
  (ex.: 1 xícara de farinha ≈ 120 g, 1 tomate ≈ 120 g). Na hora da baixa você pode corrigir.
- **Itens vencidos** não entram nas sugestões nem na baixa automática.
- **Produtos de limpeza e de higiene** (locais “Limpeza” e “Higiene”) ficam no estoque e na lista de compras, mas nunca entram nas receitas.

Rodar os testes (precisa de Node.js 18+):

```bash
npm test
```
