# Simulação

Um projeto do tipo «Simulação» é um ficheiro `estudo.js` com parâmetros e uma conta. O painel faz o resto.

## Começar

1. Na Oficina, cria um projeto novo e escolhe «Simulação».
2. Abre `estudo.js`. Vem um exemplo que funciona: uma chávena que arrefece.
3. Muda os parâmetros e a conta.
4. Carrega em «Correr».

Sem janela: `node sim/correr.mjs estudo.js tau=30 --csv curvas.csv`. Escreve os resultados em JSON.

## O estudo

```js
export default {
  nome: "Chávena",
  parametros: {
    tau: { rotulo: "Tempo próprio", valor: 25, unidade: "min", min: 0.1, max: 1000, fonte: "medido em casa" },
    passo: { rotulo: "Passo de tempo", valor: 0.5, unidade: "min", malha: true },
  },
  *calcular(p, s) {
    const c = s.serie("Temperatura", { x: "tempo (min)", y: "°C" });
    // ... c.junta(t, T); yield parteFeita;
    s.resultado("temperatura no fim", T, "°C");
    s.balanco("energia", antes, depois, 1e-6);
  },
};
```

- `yield` devolve a parte feita, de 0 a 1. Sem ele, o avanço não se vê.
- `malha: true` marca o parâmetro que o ensaio de três malhas muda.
- `s.acaso.normal(media, desvio)` e `s.acaso.uniforme(min, max)` repetem-se com a mesma semente. Não uses `Math.random`.
- `s.balanco` avisa quando uma quantidade que se devia conservar não fecha.
- `medidas` (opcional) compara com um CSV. Vê `../OficinaProjetos/VariacaoPH/estudo.js`.

## O que o painel faz

| Separador | O que dá |
|---|---|
| Corrida | gráficos durante a conta, resultados e balanços |
| Variar | uma corrida por valor de um parâmetro |
| Três malhas | ordem do erro, valor para célula zero e incerteza da malha (GCI de Roache) |
| Sorteio | entradas ao acaso com um desvio: média, desvio e intervalo de 95 % |
| Medidas | calculado contra medido, com desvio médio, erro médio e raiz do erro quadrático |
| Registo | todas as corridas, com parâmetros, semente, versão e data |

Todos exportam CSV. O registo fica no computador, até 5000 corridas.

## Difusão

`sim/difusao.js` resolve ∂C/∂t = ∇²Φ(C) em uma ou duas direções. Com Φ = D·C é a segunda lei de Fick. Usa volumes finitos e Euler explícito.

## Provas

`node motores/Simulacao/testes/testar.mjs` (21 provas) e `node testes/testar-simulacao.mjs` (o painel no Chrome, 16 provas).

| Prova | Comparação | Resultado |
|---|---|---|
| Ponta com concentração fixa | solução exata com erfc | erro 1,1e-4 com 200 células, ordem 2,00 |
| Onda em duas direções | solução exata | 0,034 % da amplitude |
| Difusão não linear | Barenblatt 1952 | erro 7,5e-4 |
| VariacaoPH, 15 tempos | saídas do notebook | maior diferença 0,31 min |

## Limites

- Só há um método pronto: a difusão. Para outra equação, escreves tu a conta. A física em Rust ainda não está ligada a este painel.
- As contas correm num só núcleo do processador.
- Os gráficos têm escalas lineares e mostram até 8 séries. Não há mapas a duas dimensões.
- A incerteza das três malhas só conta o erro da malha, não o do modelo.
- O programa copia `sim/` para cada projeto. Um projeto antigo não recebe as mudanças sozinho.
