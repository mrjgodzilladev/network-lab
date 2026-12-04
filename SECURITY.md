# Segurança

A versão em manutenção é 0.1.x. Para relatar um problema, use o canal privado de avisos de segurança do repositório quando estiver habilitado. Inclua a versão, o navegador, o impacto e uma descrição reproduzível com dados fictícios. Evite publicar dados de terceiros em issues.

O aplicativo usa um Dedicated Web Worker e uma política de conteúdo no HTML de produção. O host pode reforçar a política por cabeçalho HTTP e deve servir o aplicativo via HTTPS ou loopback. Veja o [modelo de ameaças](docs/ameacas.md).
