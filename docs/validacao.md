# Validação local · 0.1.0

Ambiente testado em 3 de dezembro de 2026 — CachyOS, Ryzen 7 5700G, Node 26.13.1, npm 12.2.3, Chromium 158.0.8127.107, Git 2.56.1, Python 3.14.10, Go 1.27.4 e rustc 1.100.1. O aplicativo usa Node para construir e testar e Python para empacotar o ZIP.

| Verificação | Resultado |
| --- | --- |
| `npm ci --offline --cache /tmp/network-lab-npm` | Instalação limpa pelo lockfile após popular o cache. 98 pacotes instalados. |
| `npm run check` | TypeScript estrito passou. |
| `npm test` | 27 testes Vitest passaram em três arquivos. Inclui integração dos seis laboratórios, persistência e escala. |
| `npm run build` | Build estático passou. |
| `npm audit --audit-level=high --fetch-retries=0 --cache /tmp/network-lab-npm` | O registro npm retornou zero vulnerabilidades conhecidas. |
| `CHROMIUM_PATH=/usr/bin/chromium NETWORK_LAB_SCREENSHOTS=1 npm run e2e` | 10 testes Playwright passaram. Quatro capturas foram produzidas. |
| GitHub Actions | Workflow configurado. O pipeline remoto ainda não foi executado. |

O E2E cobriu a criação de topologia a partir de zero, conexões, IPv4, ping, inspeção de ARP e ICMP, falha de enlace, correção de gateway e rota, pausa e cancelamento, calculadora, progresso, exportações, importação, recarga, teclado, tema e quatro tamanhos de tela. O cenário de conectividade também verificou que os endereços virtuais não geraram requisições a outros hosts. A revisão da interface verificou foco, rótulos, alternativa por teclado, redução de movimento e ausência de rolagem horizontal na página. Uma auditoria completa de WCAG, tecnologias assistivas e outros motores de navegador fica pendente. A verificação de tipos é a validação estática da CI. O projeto não inclui uma configuração de lint.

## Desempenho

Na execução Playwright com 100 nós e 200 enlaces, a página ficou pronta em cerca de **301 ms**, a importação até o mapa visível levou **121 ms**, a movimentação por teclado até a atualização do SVG levou **114 ms** e a execução de três pings no worker, incluindo a espera do driver e a atualização da UI, levou **143 ms** em 8×. O Chromium reportou **17.415.018 bytes** (16,61 MiB) em `performance.memory.usedJSHeapSize` após o cenário. É uma amostra do heap JS exposto pelo Chromium, com resolução e escopo dependentes do navegador. Os tempos de interação incluem a instrumentação do Playwright.

HTML, JS e CSS iniciais somaram **30.904 bytes gzip** (30,18 KiB). O worker carregado no primeiro teste ficou em 18.840 bytes brutos e 7.047 bytes gzip, medidos com zlib. O bundle inicial ficou abaixo da meta de 150 kB gzip. Os valores de gzip descrevem os arquivos, independentemente da compressão que o host configurar.

Mediana de 15 execuções por cenário no Node. O tempo real inclui reconstrução e validação da topologia, execução de 20 pings e o snapshot final. Os dispositivos ativos constituem uma árvore de camada 2. Enlaces inativos completam a contagem nos cenários médio e máximo.

| Dispositivos / enlaces | Eventos | Tempo virtual final | Mediana real | Eventos/s |
| --- | ---: | ---: | ---: | ---: |
| 6 / 5 | 425 | 21.500 ms | 0,77 ms | 553 mil |
| 36 / 60 | 638 | 21.500 ms | 1,45 ms | 439 mil |
| 100 / 200 | 953 | 21.500 ms | 4,33 ms | 220 mil |

Para repetir as medições do núcleo e do bundle:

```sh
npm run build
env NETWORK_LAB_BENCH_PATH=/tmp/network-lab-core-bench.json npm test
```

O cenário de 100 dispositivos no Chromium mede a navegação até a confirmação do IndexedDB, a importação até o mapa exibir a contagem, um movimento de teclado até o SVG refletir a alteração, e a execução de três pings no modo 8× até a conclusão. Esses tempos incluem automação, transporte entre threads e atualizações da interface. A medida de heap reportada pelo Chromium é aproximada e não representa a memória total do processo ou do worker.

## Escopo verificado

Os testes são voltados ao subconjunto descrito em [Protocolos e limites](protocolos.md). O cap de CPU do worker depende da máquina. As métricas locais variam conforme hardware, carga e navegador. [Cenários de escala](../tests/scenarios.ts) e [testes Playwright](../tests/e2e/workspace.spec.ts).
