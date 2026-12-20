# Metro Porto Tycoon

Jogo de gestão / construção no browser baseado na rede real do Metro do Porto.

Liga estações vizinhas, expande a tua rede e ganha dinheiro com os passageiros — no estilo dos jogos de anúncios de "ligar cidades", mas com as 85 estações e 6 linhas reais do Metro do Porto.

## Como jogar

1. Abre o jogo (GitHub Pages ou `index.html` localmente).
2. Começas com as estações **Trindade** e **Lapa** já tuas (verde).
3. Clica numa estação **laranja** (vizinha da tua rede) e compra-a para construir o troço.
4. Clica numa estação **verde** (tua) para a melhorares. Cada nível dá mais €/s.
5. O dinheiro aumenta automaticamente com a tua rede. O progresso fica guardado no browser.

## Correr localmente

Abre `index.html` num browser moderno com internet (usa Leaflet + tiles OpenStreetMap).

## Testes

Precisas de Node.js 22 ou mais recente. Não há dependências para instalar.

```sh
node --test tests/*.test.mjs
```

O workflow `.github/workflows/test.yml` corre os testes em cada push para `main` e em cada pull request.

## Estrutura

- `index.html` — interface
- `styles.css` — estilos
- `game.js` — lógica do jogo (estado, mapa, construção, economia)
- `data/metro-network.js` — estações + geometria das linhas (dados OSM + rede Metro do Porto)
- `scripts/refresh-route-geometry.mjs` — atualiza a geometria das linhas com dados do OpenStreetMap
- `tests/` — testes automáticos (Node `node:test`)

## Publicação

- `.github/workflows/pages.yml` publica o jogo no GitHub Pages após push para `main`.
- `.github/workflows/refresh-route-geometry.yml` volta a gerar a geometria das linhas quando o script ou o workflow mudam.

## Notas

- A rede usa as conexões reais entre estações consecutivas de cada linha.
- Uma estação fora do alcance da tua rede aparece como "Bloqueada". Expande a rede até chegar lá.
- Economia e passageiros são ainda simples (protótipo jogável).

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL).
