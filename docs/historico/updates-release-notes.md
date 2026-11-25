# Updates: notas de versão para usuários

## Página pública autenticada

- Link /updates fica imediatamente abaixo de Painel no menu lateral e no menu móvel.
- O cabeçalho mostra a **versão do código integrado**, a hora da última mudança real e a etiqueta Beta.
- Cada nota inclui título orientado ao usuário, resumo, categoria, itens modificados, data e horário de Brasília (America/Sao_Paulo). A ordenação é da mais recente para a mais antiga.
- Busca textual, filtros de Novidades, Correções, Melhorias e Integrações, histórico completo paginado na interface (10 primeiras notas, opção de revelar todas).
- A página consulta /updates-feed.json a cada 60 segundos, ao focar a aba e pelo botão Conferir agora. Mantém notas estáticas do projeto como reserva se a consulta falhar.

## Histórico já documentado

- PRs #1 a #12 foram registrados a partir das datas reais de merge no GitHub em 02/11/2026. Cada entrada tem 2 a 3 melhorias confirmadas e não promete funcionalidades ainda condicionadas a provedores ou validação.
- Quatro marcos anteriores (estrutura inicial, motor Elo, sincronização OIDC, pré-jogo/azarões) usam datas de commits reais do mesmo repositório.
- Para estes marcos, números v0.0.x são identificadores retrospectivos de histórico, não lançamentos independentes anteriores.

## Automação de novas versões

O workflow `.github/workflows/updates-feed.yml` roda após push para main e manualmente:
1. O script `scripts/generate-updates.mjs` usa o token de curta duração do GitHub Actions para consultar PRs **merged** em main e commits diretos posteriores ao baseline verificado.
2. Cada PR integrado gera uma versão `v0.N.0` (N crescente desde o PR #12). Commits diretos posteriores recebem versões de manutenção `v0.N.P`. O commit automático do feed é ignorado para prevenir recursão.
3. O script publica apenas metadados, título e um resumo seguro de PRs/commits, nunca os diffs ou arquivos privados. Há suporte a uma seção de PR opcional `## Notas de versão` para três itens legíveis por usuários.
4. O workflow salva `public/updates-feed.json` na branch main com `[skip ci]`; a publicação do app deve ser executada/concluída pelo deploy do Lovable para que visitantes recebam a nova versão do arquivo.

### Modelo recomendado nas próximas PRs

```markdown
## Notas de versão
- Nova funcionalidade explicada em linguagem amigável e verificável.
- Como ela melhora a experiência dos usuários.
- Restrição conhecida, se ainda depender de API ou autorização.
```

## Diferença crítica entre merge e publicação

Um merge confirmado no GitHub **não garante** que o Lovable já publicou as mesmas alterações. A seção Updates identifica a versão do código integrado e avisa sobre essa distinção. Não há afirmação de "deploy concluído" sem status real da hospedagem. A página faz **polling de 60 segundos**, não usa socket e não promete notificação instantânea fora da sessão.

## Diagnóstico

- Consulte GitHub Actions → CS2 Intelligence release notes e veja se a escrita do feed foi concluída.
- Se main proibir push de GitHub Actions, habilite permissão contents:write ao workflow ou ajuste regras de branch protegida. Não compartilhe tokens manualmente.
- Abra /updates e pressione Conferir agora. Verifique /updates-feed.json e a versão correspondente no site publicado.
