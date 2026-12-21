# Metro Porto Tycoon

Jogo de gestão / construção no browser baseado na rede real do Metro do Porto.

Liga estações vizinhas, expande a tua rede e ganha dinheiro com os passageiros — no estilo dos jogos de anúncios de "ligar cidades", mas com as 85 estações e 6 linhas reais do Metro do Porto.

## Como jogar

1. Abre o jogo (GitHub Pages ou `index.html` localmente).
2. Começas com as estações **Trindade** e **Lapa** já tuas (verde).
3. Clica numa estação **laranja** (vizinha da tua rede) e compra-a para construir o troço.
4. Clica numa estação **verde** (tua) para a melhorares. Cada nível dá mais €/s.
5. O dinheiro aumenta automaticamente com a tua rede. O progresso fica guardado no browser.
6. O botão **☰** abre o menu da rede: estatísticas, bónus ativos, metas, modo escuro, exportar/importar save e a reforma da rede.

## Regras

- **Rendimento base**: cada estação vale `base × nível`. A base depende das linhas que passam na estação: 1 linha = base 1, 2 a 3 linhas = base 2, 4 ou mais linhas = base 4. O painel da estação mostra a base e o motivo.
- **Linha completa**: quando todas as estações de uma linha são tuas, essa linha dá +25% de rendimento às estações dela e fica destacada no mapa.
- **Estações especiais**: Trindade ×1,25 (interface central), Campanhã ×1,25 (interface ferroviária), São Bento ×1,5 (estação histórica). Ter o Aeroporto dá +25% às estações da Linha E.
- **Ganhos offline**: ao abrir o jogo, recebes 50% do teu €/s pelo tempo em que estiveste fora, até 2 horas. O jogo avisa com "Enquanto estiveste fora ganhaste X €".
- **Metas**: Liga 10 estações (+€250), Completa a Linha A (+€500), Faz 5 melhorias (+€300), Chega a 1.000 €/s (+€2000). A recompensa é paga uma vez, quando a meta é atingida.
- **Reforma da rede**: quando ganhas €50 000 no total, podes reiniciar a rede em troca de +15% de rendimento permanente (acumula em cada reforma). O próximo valor sobe: €100 000, €150 000, etc. A reforma pede confirmação e explica o que se perde antes.
- **Save**: o jogo guarda sozinho a cada 5 segundos e em cada ação, e mostra "Guardado". O formato atual é a versão 6; saves da versão 5 são convertidos automaticamente sem perder estações, níveis, dinheiro nem troços.

## Correr localmente

Abre `index.html` num browser moderno com internet (usa Leaflet + tiles OpenStreetMap).

## Testes

Precisas de Node.js 22 ou mais recente. Não há dependências para instalar.

```sh
node --test tests/*.test.mjs
```

- `tests/engine.test.mjs` — regras puras (economia, compras, bónus, metas, offline, reforma, migração, import/export).
- `tests/game-station-clicks.test.mjs` — jogo com um DOM/Leaflet simulado (painéis, compra, melhoria, bloqueada, menu, save).
- `tests/refresh-route-geometry.test.mjs` — formatação dos dados de geometria.

O workflow `.github/workflows/test.yml` corre os testes em cada push para `main`, em cada pull request e depois do workflow das rotas.

## Estrutura

- `index.html` — interface
- `styles.css` — estilos (inclui modo escuro do mapa)
- `engine.js` — regras puras do jogo (economia, compras, bónus, metas, offline, reforma, save); funciona no browser e em Node
- `game.js` — interface, mapa Leaflet, painéis, menu e gravação
- `data/metro-network.js` — estações + geometria das linhas (dados OSM + rede Metro do Porto)
- `scripts/refresh-route-geometry.mjs` — atualiza a geometria das linhas com dados do OpenStreetMap
- `tests/` — testes automáticos (Node `node:test`)

## Publicação

- `.github/workflows/pages.yml` publica o jogo no GitHub Pages após push para `main` e depois do workflow das rotas.
- `.github/workflows/refresh-route-geometry.yml` volta a gerar a geometria das linhas quando o script ou o workflow mudam.

## Notas

- A rede usa as conexões reais entre estações consecutivas de cada linha.
- Uma estação fora do alcance da tua rede aparece como "Bloqueada" e o painel mostra os vizinhos e as linhas deles.
- A interface é minimalista e em português de Portugal; o jogo continua a funcionar se o `localStorage` estiver bloqueado ou cheio (avisa que não consegue guardar).
- Economia e passageiros são ainda simples (protótipo jogável).

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL).
