# Design de referencia do app novo (7x Intelligence)

`app7x.html` e o layout aprovado (telas, cores, fonte Inter embutida, animacoes, graficos).
O app novo (Tauri) deve ficar **igual** a ele.

Os dados entram por 5 marcadores no `<script>`, vazios aqui de proposito (nada de dado real no git):
`/*LOGOS*/{}` logos dos times, `/*MIND*/{}` mente/analises do bot (so o que o usuario pode ver),
`/*ROOM*/{}` sala da partida, `/*LIVE*/{}` jogos ao vivo, `/*FIX*/[]` indice fix.
No app novo esses dados vem da API autenticada (https://7x.70-34-199-35.sslip.io/), nunca embutidos no executavel.

`brain-demo.html` e a referencia da tela **Cerebro**: modos PRE-JOGO / AO VIVO / FIX com fontes proprias (pre-jogo nao le round), pontos que se juntam durante a analise e formam o cerebro quando PALPITOU, funil de filtros e raciocinio. Dados de exemplo; `#palpite` na URL forca um palpite para ver a animacao.
