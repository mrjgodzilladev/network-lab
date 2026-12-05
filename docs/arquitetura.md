# Arquitetura

```text
SolidJS e SVG ── comandos tipados ──► Dedicated Worker ──► Simulation
              ◄─ eventos em lotes ───                   ├── Scheduler
    │                                                   ├── Ethernet, ARP e links
    ├─ IndexedDB (projetos, metadados)                   └── IPv4, rotas e ICMP
    └─ importação, diagnósticos e exportação
```

`src/core` contém o modelo, validação, CIDR, decisões Ethernet, rotas, relógio, motor e exercícios. O motor reconstrói a configuração em um snapshot próprio. As tabelas operacionais, filas e sondas são privadas da execução. `src/workers` traduz comandos em ações no motor. `src/storage` implementa IndexedDB v2 e migra um banco v1 preservando os registros. `src/app` e `src/main.tsx` oferecem edição, visualização, persistência e exportação.

O relógio começa em zero e avança para a data virtual do próximo evento, em microssegundos inteiros. Uma heap ordena por tempo e, em empate, por ordem de inserção. A perda usa LCG de 32 bits com seed configurável. A ordem da configuração faz parte da entrada: interfaces recebem MACs derivados dessa ordem. As sondas pendentes têm seus próprios prazos, portanto o relógio final pode incluir timeouts agendados que não alteram sondas já respondidas.

Um worker por aba recebe IDs crescentes e emite lotes numerados por execução. O início transfere a configuração e a velocidade, e controles posteriores exigem o ID atual. Pausa impede agendamento, passo requer pausa e cancelamento limpa fila e temporizador. O Worker libera o motor depois do snapshot terminal. Passo, pausa, retomada e velocidade controlam quando o worker entrega lotes. O limite determinístico de 10 mil eventos e o limite de segurança de 3 s acumulados de processamento do worker encerram operações excessivas. Este último depende da máquina. A fila de eventos tem até 10 mil itens. Os registros usam um buffer circular de 5 mil por execução e a interface mantém até três execuções concluídas em memória.

O editor aplica alterações a cópias do modelo, valida na fronteira e guarda até 40 estados para desfazer e refazer. O armazenamento grava a revisão e a configuração na mesma transação. Uma revisão obsoleta gera um conflito visível. A duplicação permite salvar a edição com outro ID. Cada projeto guarda até cinco revisões anteriores para recuperação confirmada em uma cópia. O histórico persistido guarda até 30 resumos, e o salvamento em espera é enviado ao trocar de projeto. Fechar a aba abruptamente pode interromper escritas pendentes.

Referências de implementação: [SolidJS](https://docs.solidjs.com/), [Vite](https://vite.dev/), [Dedicated Workers](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API), [IndexedDB](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API) e [Playwright](https://playwright.dev/).
