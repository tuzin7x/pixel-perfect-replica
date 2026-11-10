# Sondas da rubrica (sem agente)

Medem os critérios mecânicos de `docs/agents/rubrica-avaliacao.md` contra o site publicado, sem gastar tokens com um agente avaliador. Só leem o site; não escrevem nada.

Pré-requisitos: `NODE_PATH` apontando para um Playwright instalado e um estado de login em `STATE` (gerado por `scripts/e2e/login.cjs`; as credenciais nunca entram no repositório).

- `designer.cjs <largura>` (360 e 1440): axe sério/crítico, contraste, alvos < 44 px, rolagem horizontal, palavras em inglês, chips por card. Precisa de `AXE_JS=<caminho>/axe.min.js` (axe-core instalado fora do repositório). Saída em `OUT_DIR/designer-<largura>.json`.
- `passeio.cjs` (estado de admin em `STATE`): Caçador de Bugs, critério 5: erros de console e respostas 5xx no passeio logado pelas 7 páginas.
- `desempenho-paginas.cjs`: LCP, CLS e TBT (celular, 4G, CPU 4x, mediana de `REPS`=3) das páginas em `PAGES`.
- `desempenho-agregados.cjs`: tempo das funções de servidor com cache em `VISITS`=3 visitas.
- `tempo-pagina-logada.cjs`: tempo até a página logada REAL aparecer na primeira carga (mediana de `REPS`=5 em `ROUNDS`=3 rodadas), em `PATHS`, para uma ou mais versões em `BASES` (`nome=url`, intercaladas; padrão: o site publicado); `KIND=cookie` manda também o espelho do token, `THROTTLE=1` usa 4G lento + CPU 4x.

Critérios de banco (Auditor, Gestor, Dados, Quant) são consultas `SELECT` descritas na própria rubrica; resultado de cada rodada vai para o diário.
