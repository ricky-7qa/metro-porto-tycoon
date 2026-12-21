# Metro Porto Tycoon

Jogo de gestão / construção no browser baseado na rede real do Metro do Porto.

Liga estações vizinhas, abre linhas, compra comboios, instala serviços e ganha dinheiro com os passageiros — com as 85 estações e 6 linhas reais do Metro do Porto.

## Como jogar

1. Abre o jogo (GitHub Pages ou `index.html` localmente).
2. Começas com as estações **Trindade** e **Lapa** abertas na **Linha A** e €500.
3. Clica numa estação **disponível** (cápsula tracejada ou com o sinal **+**) e compra-a na linha que quiseres para construir o troço.
4. Clica numa estação **tua** para a melhorares, abrires noutras linhas (hubs) ou instalares serviços.
5. O dinheiro aumenta automaticamente com as estações e os comboios. O progresso fica guardado no browser.
6. O painel lateral tem três abas: **Linhas** (progresso, avisos de sobrelotação, reparar linha), **Frota** (comprar e gerir comboios) e **Finanças** (controlo de bilhete, empréstimo, upgrades globais e registo).
7. O botão **☰** abre o menu da rede: estatísticas, bónus ativos, metas, tema do mapa, exportar/importar save e a reforma da rede.
8. No mapa: **×1** muda a velocidade (⏸, ×1, ×2, ×4), **◎** centra a rede, o **minimapa** salta para qualquer zona, e o objeto perdido (**Lost & Found**) aparece de vez em quando para dares um clique.

## Regras

### Estações e linhas (hubs partilhados)
- **Rendimento base**: cada estação vale `base × nível`. A base depende das linhas que passam na estação: 1 linha = base 1, 2 a 3 linhas = base 2, 4 ou mais linhas = base 4. O painel da estação mostra a base e o motivo.
- **Propriedade por linha**: quando compras uma estação, ela fica aberta **só nessa linha**. Nos pontos da cápsula e nos troços, só acendem as linhas onde a estação já foi comprada. As outras linhas ficam bloqueadas (🔒) até a comprares lá.
- **Troços**: comprar uma estação liga-a às estações vizinhas que já tens **na mesma linha**.
- **Hubs**: uma estação que já existe noutra linha pode ser aberta noutra linha com **-50%** (expansão de plataforma). Cada linha extra onde a estação está aberta dá **+10%** ao rendimento dela (interface).
- **Começar uma linha nova**: enquanto uma linha não tem estações, podes começar por um dos extremos da linha (ou por um hub já teu, com desconto). A meio da linha, sem troços, fica bloqueada.
- **Linha completa**: quando todas as estações de uma linha estão abertas nessa linha, essa linha dá **+25%** de rendimento às estações dela e fica destacada no mapa.
- **Estações especiais**: Trindade ×1,25 (interface central), Campanhã ×1,25 (interface ferroviária), São Bento ×1,5 (estação histórica). Ter o Aeroporto dá +25% às estações da Linha E.
- **Ganhos offline**: ao abrir o jogo, recebes 50% do teu €/s pelo tempo em que estiveste fora, até 2 horas.

### Frota
- Quatro modelos: **Eurotram** (2 carruagens, €600), **Flexity Swift** (2, €1400), **Tram-Train** (3, €3200) e **CRRC CT** (3, €6500). Cada modelo acima é mais caro, mais espaçoso e mais rápido.
- Cada comboio precisa de uma linha com **duas estações seguidas abertas** nessa linha.
- Cada comboio tem **nível** (até 5: mais capacidade e velocidade, menos desgaste), **saúde** (desgasta-se com o tempo; a 0% para e não rende), **passageiros a bordo**, **viagens** e **receita**.
- Receita do comboio = velocidade × capacidade × 0,05 × controlo de bilhete × saúde − manutenção. O nível 3 dá a **3.ª carruagem** (Eurotram e Flexity; os outros já têm 3).
- **Reparar comboio** ou **Reparar linha** (na aba Linhas) repõe a saúde a 100%.

### Serviços de estação (instaláveis em estações tuas)
- **Máquinas Andante** €320: +3 €/s por nível e +5% na tarifa.
- **Lojas & Quiosques** €900: +12 €/s por nível.
- **Segurança & Limpeza** €480: +8% na tarifa.
- **Elevadores & Acessos** €520: +25% de capacidade (reduz a lotação).
- **Wi-Fi & Painéis LED** €760: +5 €/s por nível, +15% de capacidade e +5% na tarifa.

### Economia, tempo e progressão
- **Controlo de bilhete**: Sem controlo (×1,00, reputação 60), Aleatório (×1,05, reputação ~52) e Total (×1,10, reputação ~42). A reputação muda devagar e altera o rendimento das estações até ±10%.
- **Empréstimo**: podes pedir até €500 + €250 por estação, com 20% de juro. Abates quando quiseres ou pagas tudo de uma vez.
- **Upgrades globais**: Bónus de tarifa (+6%/nível), Velocidade comercial (+5%/nível) e Manutenção preventiva (-8% de desgaste/nível).
- **Ciclo dia/noite** e velocidade: ⏸ (pausa), ×1, ×2 e ×4 (botão junto ao zoom; a barra de espaço também pausa).
- **Eventos aleatórios**: de vez em quando aparece um evento temporário com banner e temporizador (ex.: Jogo no Estádio do Dragão +35%, Greve parcial -25%).
- **Lost & Found**: um objeto perdido aparece no mapa; clica para receberes uma recompensa imediata (€120 + €15 por estação + €50 por reforma).
- **Metas**: Liga 10 estações (+€250), Completa a Linha A (+€500), Faz 5 melhorias (+€300), Abre estações em 3 linhas (+€400), Põe 2 comboios em serviço (+€350), Chega a 1.000 €/s (+€2000).
- **Reforma da rede**: quando ganhas €50 000 no total, podes reiniciar a rede em troca de +15% de rendimento permanente. O próximo valor sobe: €100 000, €150 000, etc.
- **Som** (botão 🔊 ou tecla M) e **ecrã inteiro** (botão ⛶ ou tecla F).
- **Save**: o jogo guarda sozinho a cada 5 segundos e em cada ação. O formato atual é a versão 7; saves das versões 5 e 6 são convertidos automaticamente sem perder estações, níveis, dinheiro nem troços.

## Mapa e visual

- **Cenário do Porto**: Rio Douro com contorno, reflexos à noite e rótulo; Oceano Atlântico; três pontes (Arrábida, D. Luís I com dois tabuleiros e São João); zonas verdes (Parque da Cidade, Serra do Pilar, Quinta do Covelo); marcos em silhueta (Torre dos Clérigos, Casa da Música, Estádio do Dragão, Sé, Livraria Lello, Serralves); grelha subtil de fundo.
- **Estações em cápsula**: orientação horizontal ou vertical conforme o troço, pontos coloridos por linha (cada ponto só acende na linha onde a estação está aberta), nome alternado acima/abaixo, barra de lotação e anel pulsante laranja (≥80%) ou vermelho (≥95%). A lotação é **só visual** (não altera a economia); os serviços de capacidade reduzem-na.
- **Troços e comboios**: os troços comprados mostram as pistas paralelas só das linhas onde o troço está aberto. Os comboios são articulados (2 carruagens, 3 a partir do nível 3), com faróis, feixe de luz e luzes traseiras à noite.
- **Zoom semântico**: longe, o mapa fica limpo (só hubs, estações tuas e marcos); a meio mostram-se parques e marcos; perto aparecem números de nível e percentagem de lotação.
- **Tooltips**: ao passar o rato numa estação ou comboio aparece um balão com nome, linhas, estado, rendimento, saúde e lotação.
- **Alertas no mapa**: sinal **+** nas estações disponíveis que já podes comprar; sinal **!** e anel pulsante nas estações sobrelotadas. Na aba Linhas, o aviso **⚠ sobrelotada** centra a câmara na estação.
- **Dia/noite**: o tema **Automático** usa mapa escuro entre as 20h e as 7h. À noite há halos nas estações tuas e nos hubs, faróis nos comboios e reflexos na água.
- **HUD**: caixa de dinheiro com sparkline do rendimento, chip da próxima meta com barra, abas Linhas/Frota/Finanças com a mesma linguagem de cartões, barras e badges, números flutuantes de ganhos/despesas, banner de eventos, minimapa clicável e menu com tema, metas e reforma. As animações desligam-se com `prefers-reduced-motion`.

Ainda não existe: ecrã de ajuda, contas de finanças mês a mês e gestão de pessoal. A lotação das estações e os alertas de comboio são apresentação, não regras.

## Correr localmente

Abre `index.html` num browser moderno com internet (usa Leaflet + tiles OpenStreetMap).

## Testes

Precisas de Node.js 22 ou mais recente. Não há dependências para instalar.

```sh
node --test tests/*.test.mjs
```

- `tests/engine.test.mjs` — regras puras (economia, compras, bónus, metas, offline, reforma, migração, import/export).
- `tests/management.test.mjs` — propriedade por linha e hubs, frota e desgaste, serviços, upgrades globais, controlo de bilhete, eventos, empréstimos, Lost & Found e save v7.
- `tests/visuals.test.mjs` — funções puras de apresentação (zoom semântico, pistas paralelas, orientação das cápsulas, lotação visual, tema, sparkline) e dados da cidade.
- `tests/game-station-clicks.test.mjs` — jogo com um DOM/Leaflet simulado (painéis, compra por linha, hub, serviços, frota, finanças, menu, save).
- `tests/refresh-route-geometry.test.mjs` — formatação dos dados de geometria.

O workflow `.github/workflows/test.yml` corre os testes em cada push para `main`, em cada pull request e depois do workflow das rotas.

## Estrutura

- `index.html` — interface (HUD, abas laterais, painéis, menu, minimapa, banner de eventos)
- `styles.css` — estilos (cápsulas, comboios, cenário, abas, tema claro/escuro, telemóvel)
- `engine.js` — regras puras do jogo (economia, linhas, frota, serviços, eventos, finanças, save); funciona no browser e em Node
- `visuals.js` — dados visuais da cidade e funções puras de apresentação; funciona no browser e em Node
- `game.js` — interface, mapa Leaflet, cápsulas, comboios, painéis, som, minimapa, menu e gravação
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
