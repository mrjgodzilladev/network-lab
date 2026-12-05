# Network Lab V2 — checkpoint

Branch `feature/network-lab-v2`, criada sobre `be1f5fa981c7bff31b7fa630d824bb04c1db8c89`. Árvore inicial limpa. A V1 passou em 27 testes Vitest, build e 10 testes Chromium.

## Onda 1 — Baseline e achados

- NL-01 medido com 100 dispositivos e 200 enlaces cadastrados. O cenário original é conectado por 99 enlaces ativos. A variante de falha mantém o layout e isola o servidor. Veja [NL-01](NL-01.md).
- NL-02 reproduzido com relógio falso e corrigido no Worker. Velocidade inicial passa no comando de início e comandos de execução são filtrados por ID. Veja [NL-02](NL-02.md).
- TypeScript, build e 28 testes Vitest passaram ao concluir esta etapa.
- Nenhum bloqueio nesta etapa. A comparação de performance de navegador ainda precisa ser repetida após a evolução da interface.
- Próxima operação. Integrar busca de topologias, análise estrutural e inspeção das rotas usando os contratos existentes.

## Ondas 2 a 4 — Workspace, motor e inspeção

- Busca de projetos por nome, arraste de seleção em grupo, movimentação por teclado e atualização dos enlaces durante o arraste. Undo e redo preservados.
- Catálogo mantém cinco tipos. Roteamento, IP, Ethernet, ARP e ICMP reutilizam a implementação existente. Escolha de velocidade e controles ficam no Worker sem acoplar playback ao relógio virtual.
- Aba Rotas consulta os candidatos do motor e a mesma função de seleção. Diagnósticos mostram componentes estruturais, enlaces efetivos e descartes observados.
- Cenário novo de duas LANs passou no motor, com resolução de vizinhança, ida e retorno com TTL 63, isolamento de falha e restauração por JSON.
- Próxima operação. Validar o fluxo no Chromium, ampliar recuperação local e fechar documentação e pacote.

## Onda 5 — Laboratórios, dados e segurança

- Os seis laboratórios históricos permanecem. O sétimo é o cenário integrado Estúdio · duas LANs.
- Até cinco revisões persistidas por projeto com recuperação em cópia confirmada, teto de 64 projetos e controle transacional de conflitos. O banco permanece na versão 2 e lê registros sem revisões anteriores.
- Exportações JSON, SVG, PNG e Markdown preservadas. Markdown ganhou inventário de sub-redes, estado efetivo dos enlaces, diagnósticos e limites.
- Chromium confirmou importação em armazenamento isolado, SVG com texto escapado e apenas a carga local do Worker durante sondas. Revisão de escopo em [Modelo de ameaças](ameacas.md).
- Próxima operação. Confirmar métricas e pacote da Onda 6.

## Onda 6 — Validação e entrega local

- Identidade Network Engineering Studio aplicada aos temas, com paleta e foco próprios. Capturas reais produzidas em quatro dimensões e no cenário de duas LANs.
- Encerramento funcional local validado com TypeScript, build, 31 testes Vitest e 12 Chromium com sandbox habilitado. Fluxo integrado cobre entrega local, ida e retorno, passo, falha, restauração, inspeção e transferência por JSON.
- Benchmark conectado preservou 953 eventos. Distribuição dos exemplos, tempos, comparação de versões e limites registrados em [Validação](validacao.md).
- ZIP fonte `network-lab-v0.2.0.zip` e arquivo `network-lab-v0.2.0.zip.sha256` gerados pelo empacotador.
- Pendências de CI remota, escala acima de 100 dispositivos, memória dedicada do Worker e avaliação assistiva estão no [backlog V3](BACKLOG-V3.md).
- Nome e versão de entrega. **Network Lab · Network Engineering Studio 0.2.0**.
- Commit sugerido. `feat: evolve Network Lab into Network Engineering Studio`.
- Próxima operação, sob autorização do proprietário. Revisar a branch e criar o commit da V2.
