# Auditoria independente — Wallet Tracker V2

Data: 21/11/2026. Branch exclusiva: `feature/7x-wallet-tracker-v2`.
Base preservada: `b77b280f31389789f51e8a728f1784f01b560101`.

A revisão examinou o Terminal Pro, navegação, leitores, coletor ativo e escrita de analytics. As conclusões foram verificadas no código e com regressões locais; declarações anteriores de conclusão não foram usadas como prova. Não houve deploy, merge, acesso ao banco de produção nem execução de migração. Modelos, palpites, liquidação e históricos imutáveis não foram alterados.

## Problemas reproduzidos e correções

| Problema | Consequência | Correção |
| --- | --- | --- |
| `require("lucide-react")` no módulo de navegação do navegador | `ReferenceError: require is not defined`, reproduzido no Chromium com o código original | Imports estáticos e configuração centralizada |
| Grupos de um item ocultos fora da própria rota; duas rotas ativas | Painel/admin/configurações inacessíveis e seleção ambígua | Destinos simples sempre visíveis, seleção exata da visão geral, IDs de grupos válidos |
| Busca, filtros, atualização, paginação e botões de configuração sem ação | Controles aparentavam funcionar, mas não alteravam os dados | Estado real de filtros/paginação, refetch, links de perfil/partida e preferências persistidas por conta/navegador |
| Resposta Supabase `{data,error}` usada como array no painel | Volume de 24h sempre zero | Leitor desembrulha linhas, propaga erro e soma somente valores válidos |
| `SELECT` com parêntese ausente e relacionamento direto inexistente de trades para partidas | Perfis/leituras falhavam | Relação válida por `condition_id → match_market_links → matches`; vínculos ambíguos não são escolhidos |
| Analytics 1:N tratado como objeto; falhas convertidas em vazio | Métricas ausentes/incorretas e sucesso aparente | Última linha global normalizada; erros permanecem visíveis e repetíveis |
| Totais calculados com uma consulta sujeita ao limite de linhas do servidor | Amostra truncada sobrescrevia total global | Paginação por ID até concluir; limite explícito com recusa de total parcial |
| `price || 1`, zero tratado como ausente e P&L exibido como ROI | Volume e interpretação financeira incorretos | Zero preservado, preço ausente não inventado, P&L em moeda e ROI não calculado sem base de aquisição |
| Sync sobrescrevia `source` e `is_watched` | Desmarcava descobertas acompanhadas; carteira manual violava guard de identidade | INSERT com conflito ignorado e leitura do UUID existente; identidade e flags preservadas |
| Watchlist manual não entrava no coletor | Botão adicionava carteira, mas ela não era consultada | Watchlist entra antes da amostra descoberta, com limite explícito |
| Falhas de descoberta, prazo e limites podiam resultar em `success` | Monitoramento ocultava coleta incompleta | Orçamento compartilhado, abort/timeout, status parcial/erro e registro iniciado antes da rede |
| Carteiras existentes contadas como novas e mercados ignorados contados como processados | Contadores não representavam trabalho realizado | Contagens de inserção/consulta reais e pendências explícitas |
| Replay duplicava anomalias; primeira correção perdia retry após falha | Evidência repetida ou perdida | UUID determinístico por evidência confirmada no ledger; INSERT com conflito ignorado; retry recupera janela ainda disponível |
| Atualização global podia escolher analytics de mercado ou apagar métricas financeiras não recalculadas | Guard recusava escrita ou métricas medidas eram apagadas | Escopo global/mercado separado; métricas desconhecidas nulas somente na criação e preservadas na atualização |
| Datas de criação usadas como atividade | Carteira sem negociação parecia ativa | Exibição deriva da última negociação armazenada; novas descobertas têm horários reais e atividade avança sem reescrever primeira observação |

Operações globais da watchlist e leitura de logs exigem autenticação e papel admin no servidor. O navegador não consulta `wallet_sync_runs` diretamente. Preferências visuais não alegam ligar/desligar coleta global. O botão de atualização apenas relê dados; não dispara coleta nem operações de produção.

## Verificação de controles

- Visão geral: atualização, volume, destinos rápidos e links de anomalias/carteiras.
- Carteiras: busca por endereço/apelido, filtros, atualização e abertura de perfil.
- Partidas: status, formato, busca, atualização, paginação e análise vinculada.
- Fluxo: mercados realmente vinculados, busca, formato e atualização; uma consulta compartilhada de trades, sem requisição por cartão.
- Radar: cache distinto do top 10 do painel, busca, ordenação, paginação, atualização e mínimo visual salvo.
- Perfil: abas de negociações/posições/mercados/análise, atualização, erro recuperável e zeros preservados.
- Configurações: persistência das preferências, erro de armazenamento, validação e adição de carteira admin, links da watchlist e status real dos registros.
- Celular: acesso às seis seções do terminal, incluindo fluxo/configurações; oito telas verificadas a 390 px sem rolagem horizontal.

## Validação

- Baseline: 2.367 testes passando e 1 falha preexistente no teste que ainda buscava rótulos no antigo arquivo do menu. TypeScript e build já passavam apesar do erro de navegador.
- Regressões novas demonstram os defeitos de leitores, coletor, interface, navegação, escopo e autorização com banco/APIs em memória.
- Resultado final: **2.437 testes em 335 arquivos passando**, `bunx tsc --noEmit` sem erros, `bun run build` concluído e `git diff --check` limpo.
- Chromium local: 1440×1000 e 390×844; fluxos acima passaram, sem erro JavaScript no código corrigido. Código original reproduziu `require is not defined`.
- O teste de navegador usa serviços/auth simulados e bloqueia tráfego externo. Ele valida componentes e roteamento; não representa login, RLS remoto, Worker ou APIs reais.
- Nenhuma dependência nova; instalação com lockfile congelado. Nenhum SQL foi aplicado.

## Limites e pendências reais

1. Coleta continua limitada por rodada: até 5 mercados na descoberta, 20 carteiras e uma página por consulta, dentro do orçamento do Worker. Limites/páginas adicionais aparecem como pendência. Não há cursor persistido nem backfill completo; a rotação além dessas amostras é trabalho posterior.
2. Recuperação de anomalias depende da evidência ainda disponível na página do provider. Janelas com evidências adicionais podem se sobrepor; suas contagens não são observações estatisticamente independentes. Linhas antigas não foram apagadas ou reclassificadas.
3. Analytics é eventual, sem transação de snapshot entre páginas e escritores concorrentes; leitura acima de 20 mil trades recusa atualização parcial. Backlog consulta até 200 carteiras e processa até 60 analytics por rodada.
4. O coletor não cria identidade de partida automaticamente, posições conciliadas/P&L, nem ranking agregado por partida. Essas telas dependem de registros/vínculos reais; ausência é mostrada explicitamente. Não foram criados vínculos por semelhança de nomes.
5. Métricas e datas legadas foram preservadas. Valores financeiros antigos gerados com defaults não podem ser certificados como medidos sem reconciliação da origem; nenhum histórico foi corrigido por suposição.
6. Estado de migração/RLS, integração com APIs e execução de produção não foram certificados, conforme a restrição do proprietário. Esta auditoria não comprova aumento de WinRate ou lucro.
