# Liquipedia — histórico de elencos, somente pesquisa

## Política verificada em 2026-11-05

A [página atual de termos](https://liquipedia.net/api-terms-of-use) respondeu HTTP 200 e permite acesso gratuito à **MediaWiki API**. A antiga página de diretrizes, consultada pela API Commons, revisão `835535` de `2025-02-07T20:03:53Z`, remete a esses termos. Não se usa LiquipediaDB, que é outro serviço com autorização e limites próprios.

- User-Agent próprio com identificação e contato. O proprietário forneceu o contato usado no cabeçalho padrão; `LIQUIPEDIA_USER_AGENT` pode substituí-lo no servidor, mantendo identificação e contato válidos. Não precisa de chave API.
- No máximo uma requisição a cada 2 segundos; `action=parse` teria limite de 30 segundos e não é usado.
- Suporte a gzip, reutilização do cliente HTTP e cache pelo maior período viável.
- Dados sob **CC BY-SA 3.0**: atribuir Liquipedia e colaboradores, indicar adaptações, preservar links de origem/revisão e licença/compartilhamento pela mesma licença ao distribuir dados derivados.
- Os termos proíbem acesso automatizado a HTML gerado. O provedor usa exclusivamente `https://liquipedia.net/counterstrike/api.php` com `action=query`, sem seguir citações ou recorrer a HTML, HLTV, proxies ou solução de CAPTCHA.

A consulta `siteinfo` confirmou `rightsinfo.text = CC-BY-SA`. Duas páginas de equipe retornaram revisões JSON utilizáveis em testes de leitura. A página HTML antiga exigiu verificação humana; nenhum bloqueio foi contornado. Isso verifica acesso de leitura nesta sessão, sem garantir disponibilidade futura ou cobertura de produção.

## Coleta e identidades

O Lovable informou que aplicou a migração e verificou as quatro tabelas, suas restrições de acesso e as seis RPCs. O commit `48c5491` registrou a cópia aplicada como `drizzle/migrations/0020_liquipedia_roster_research.sql` no journal e atualizou os tipos do banco. Seu conteúdo é igual ao arquivo revisado originalmente como 0024, removendo somente `BEGIN/COMMIT` externos porque a ferramenta gerencia a transação.

**Não reaplicar a migração.** A única versão executável é a 0020 registrada no journal. O original foi preservado, byte por byte, em `docs/research/archive/0024_liquipedia_roster_research.sql.txt`, fora da pasta de migrações, apenas para referência. Não mudar hashes, journal ou histórico do banco para simular uma nova aplicação.

A fonte foi criada pendente e desabilitada para automações. Segundo o relatório do Lovable, ainda não havia vínculos revisados de equipes nem pesquisa real. Nesta sessão Codex, o backend administrativo permanece inacessível: os metadados do repositório e o relato do operador não substituem uma verificação autenticada dos registros atuais. O [roteiro de conclusão](liquipedia-completion-handoff.md) e a consulta somente leitura `scripts/research/liquipedia-pending-teams.sql` permitem retomar no backend autorizado atual.

Na Administração, selecionar uma equipe com jogo nas próximas 48 h e registrar o ID numérico da sua página Counter-Strike após conferir a identidade exata. O ID aparece em Informações da página na Liquipedia. O servidor verifica a página pela API e grava vínculo e comprovante de revisão atomicamente. Vínculos conflitantes não são substituídos; nomes parecidos nunca comprovam a identidade de uma equipe, academia ou reserva.

O botão de sincronização do cartão Liquipedia executa uma pesquisa isolada. Só entram equipes com jogos `upcoming`, início estritamente no futuro e até 48 h, com vínculo externo inequívoco. Não usa os jobs de partidas, liquidação ou modelos. Não há agendamento novo nesta etapa.

Cada jogador é resolvido pelo ID canônico retornado pela própria API, incluindo normalizações e redirecionamentos. Páginas ausentes, interwiki e desambiguações permanecem sem ID. IDs resolvidos reutilizam vínculos Liquipedia existentes ou criam jogadores próprios dessa fonte com slug baseado no ID da página e vínculo em `external_ids`; não se fundem automaticamente jogadores PandaScore/FACEIT por apelido.

## Datas e proveniência

O parser extrai apenas templates `Squad` / `Person`, sem interpretar prosa de timeline, tabelas avulsas de stand-ins ou formatos desconhecidos. Mantém passagens repetidas, papel, estado do elenco, entrada, inatividade e saída. Treinadores e stand-ins identificados dentro de `Squad` conservam seu papel: contagens são de passagens, não de cinco titulares confirmados.

Datas ISO completas e válidas têm precisão de dia. Mês/ano parcial, intervalos, `abbr`, empréstimos, dias desconhecidos e conflitos não viram datas inventadas. O texto remanescente após retirada de referências fica preservado como texto, nunca HTML. Formato não suportado e elenco vazio são estados distintos.

Snapshots e passagens são imutáveis. Cada passagem carrega `source_id`, `source_url` da revisão e `fetched_at`; o snapshot preserva também ID/horário da revisão, hash do conteúdo e payload normalizado, versão do parser, atribuição e licença. Nova revisão gera novos registros. A mesma revisão/parser é idempotente; divergência inesperada do conteúdo ou normalização interrompe a importação para revisão, sem sobrescrever dados.

**Data efetiva não é data de conhecimento.** Um texto coletado hoje sobre uma entrada em 2017 não prova que o sistema sabia disso em 2017. Uso prospectivo futuro exige revisão e coleta anteriores ao corte. Esta implementação não alimenta o V7, treino, probabilidades, palpites, stakes ou WinRate.

## Limites e falhas

- Até 2 equipes / 4 requisições por execução, 50 títulos por consulta de identidade, 300 passagens por página. Ao atingir o orçamento, interrompe sem gravar um snapshot incompleto; uma equipe já concluída permanece preservada e as seguintes podem avançar na próxima execução.
- Descoberta paginada de até 1.000 jogos; limites de leitura e truncamentos falham explicitamente. Leituras avançam pela quantidade realmente recebida, mesmo com limite menor imposto pelo backend.
- Cache persistente de 24 h para revisões/resultado vazio e 6 h para formato não suportado. Revalidação da mesma revisão atualiza apenas o cache, mantendo a coleta original imutável. Erros de rede não viram cache de sucesso.
- Orçamento cooperativo de 20 s, timeout de 10 s por chamada, corpo de até 2 MB e wikitext de até 1 MB. O orçamento é conferido entre operações; não é uma garantia de término exato de todas as consultas em trânsito.
- Lease atômico de job por 60 s, com token de fencing para gravação/finalização. Gate global separado mantém a requisição ativa até cancelar/consumir a resposta e aguarda ao menos 2 s adicionais; UUID novo em cada requisição impede liberações antigas de interferirem nas seguintes. Sem coordenador/migração, nenhuma chamada é enviada.
- `429`/`503` respeitam `Retry-After`, inclusive acima de um dia, sem tentativa dentro da mesma execução. Esperas fora da representação segura suspendem o gate até revisão administrativa. `401`/`403` suspendem novas consultas por um dia; nenhum mecanismo alternativo tenta vencer o bloqueio.
- Logs de fonte exclusivos e estado de conexão só mudam junto da finalização do job. Zero registros com identidade resolvida não anuncia fonte conectada. As tabelas são administrativas, e gravação/RPCs exigem service role.

Ao apresentar/exportar esses dados, incluir a atribuição armazenada, URL da revisão e `https://creativecommons.org/licenses/by-sa/3.0/`, indicando extração/normalização e preservando CC BY-SA nos dados derivados. Não anunciar cobertura histórica completa, escalação confirmada ou melhoria de modelo a partir dessa pesquisa.

## Verificação

`bun run test`, `bunx tsc --noEmit` e `bun run build` validam o código. O teste adicional `python3 scripts/research/verify-liquipedia-db.py` cria um PostgreSQL 17 descartável, isolado de rede e sem portas, testa a migração com uma base mínima e remove o container ao terminar. Ele não aceita URL, host ou credencial de banco de produção. Exige Docker local e a imagem pública `postgres:17-alpine`.

Nesta tarefa, 15 grupos de verificação SQL passaram, incluindo concorrência, fencing, waits superiores a 24 h, atribuição/vínculo atômico, rollback de cache, proveniência por passagem e RLS. A suíte da aplicação passou 987 testes. O parser processou as amostras oficiais previamente lidas de FURIA e PARIVISION, distinguindo cinco jogadores ativos em cada amostra dos demais papéis históricos. Esses testes não comprovam cobertura completa nem desempenho preditivo.
