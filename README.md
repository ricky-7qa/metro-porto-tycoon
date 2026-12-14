# Metro Porto Tycoon

Jogo de gestão / construção no browser baseado na rede real do Metro do Porto.

Liga estações vizinhas, expande a tua rede e ganha dinheiro com os passageiros — no estilo dos jogos de anúncios de "ligar cidades", mas com as 85 estações e 6 linhas reais do Metro do Porto.

## Como jogar

1. Abre o jogo (GitHub Pages ou `index.html` localmente).
2. Começas com a estação **Trindade** já tua.
3. Clica numa estação tua (verde) e depois numa **vizinha a laranja** para construir o troço.
4. Paga o custo, desbloqueia a estação e continua a expandir.
5. O dinheiro aumenta automaticamente com o tamanho da rede.

## Correr localmente

Abre `index.html` num browser moderno com internet (usa Leaflet + tiles OpenStreetMap).

## Estrutura

- `index.html` — interface
- `styles.css` — estilos
- `game.js` — lógica do jogo (estado, mapa, construção, economia)
- `data/metro-network.js` — estações + geometria das linhas (dados OSM + rede Metro do Porto)

## Publicação

O workflow `.github/workflows/pages.yml` publica automaticamente no GitHub Pages após push para `main`.

## Notas

- A rede usa as conexões reais entre estações consecutivas de cada linha.
- Economia e passageiros são ainda simples (protótipo jogável).
- Abas de gestão (comboios, loja, etc.) estão preparadas para futuras atualizações.

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL).
