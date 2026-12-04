# Network Lab · Signal Atlas

Simulador educacional de redes IPv4 que roda no navegador. Monte uma topologia, configure os endereços e acompanhe o que cada dispositivo decide ao receber um quadro. Os tempos e perdas são calculados pelo motor virtual e representam os parâmetros escolhidos para o laboratório.

![Workspace Signal Atlas com três dispositivos fictícios no Chromium](docs/screenshots/workspace-1440x900.png)

## CachyOS

No diretório do projeto, use o Node.js e o Chromium já instalados. O terminal pode ser Fish ou Bash.

```sh
npm ci
npm run build
npm run preview -- --host 127.0.0.1
```

Abra `http://127.0.0.1:4173`. Para desenvolvimento com atualização dos arquivos, execute `npm run dev -- --host 127.0.0.1` e abra o endereço exibido pelo Vite.

O lockfile fixa SolidJS 1.9.20, Vite 8.4.1, TypeScript 5.9.3, Vitest 5.1.2 e Playwright 1.65.2. O campo `engines` declara Node 22.12+, 24 e 26. A validação local foi feita no Node 26.13.1. SVG nativo mantém as portas e os nós acessíveis sem uma biblioteca de gráficos, e CSS nativo cuida de layout, tema e movimento reduzido.

## Uso

- Comece pela rede local de exemplo ou crie uma [topologia do zero](docs/topologias.md).
- Use os [seis laboratórios](docs/laboratorios.md) para estudar ARP, comutação, roteamento e congestionamento.
- Abra o Packet Inspector para examinar eventos por protocolo, dispositivo, execução, ID de pacote e estado.
- Exporte a configuração como JSON, SVG, PNG ou relatório Markdown. Importações criam projetos independentes.
- O IndexedDB guarda os projetos, as preferências e o progresso neste navegador. Limpar os dados do site pode apagar esses dados. Guarde uma cópia JSON dos projetos importantes.

## Validação

```sh
npm ci
npm run check
npm test
npm run build
npm audit --audit-level=high
env CHROMIUM_PATH=/usr/bin/chromium npm run e2e
env CHROMIUM_PATH=/usr/bin/chromium NETWORK_LAB_SCREENSHOTS=1 npm run e2e
```

O Playwright usa o build de produção no loopback e não precisa de serviços externos. Sem `CHROMIUM_PATH`, use o Chromium gerenciado pelo Playwright com `npx --no-install playwright install chromium`. A opção de capturas é independente das verificações de layout.

Capturas reais em [1920×1080](docs/screenshots/workspace-1920x1080.png), [1440×900](docs/screenshots/workspace-1440x900.png), [768×1024](docs/screenshots/workspace-768x1024.png) e [375×812](docs/screenshots/workspace-375x812.png).

- [Arquitetura e relógio virtual](docs/arquitetura.md)
- [Protocolos e limitações](docs/protocolos.md)
- [Modelo de ameaças](docs/ameacas.md)
- [Relatório de validação](docs/validacao.md)
- [Contribuição](CONTRIBUTING.md) e [licença MIT](LICENSE)
