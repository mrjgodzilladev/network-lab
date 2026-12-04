import { expect, test, type Page } from '@playwright/test'
import { mkdir, readFile } from 'node:fs/promises'

const nav = (page: Page, label: string) => page.getByRole('navigation').getByRole('button', { name: label, exact: true })
const speed = (page: Page) => page.getByLabel('Velocidade').selectOption('8')
const execute = (page: Page) => page.getByRole('button', { name: /Executar teste/ }).click()
const done = (page: Page) => expect(page.getByRole('status').filter({ hasText: 'Concluída' })).toBeVisible()
async function fields(page: Page, label: string, value: string) {
  await page.getByLabel(label, { exact: true }).fill(value)
  await page.getByLabel(label, { exact: true }).blur()
}

test('cria, conecta, configura, testa e desabilita um enlace', async ({ page, context }) => {
  const network: string[] = []
  context.on('request', r => {
    if (new URL(r.url()).hostname !== '127.0.0.1') network.push(r.url())
  })
  await page.goto('/')
  await page.getByRole('button', { name: '+ Nova topologia' }).click()
  await page.getByRole('button', { name: /Computador\s*\+/ }).click()
  await fields(page, 'IPv4', '192.0.2.1')
  await page.getByRole('button', { name: /Servidor\s*\+/ }).click()
  await fields(page, 'IPv4', '192.0.2.2')
  await page.getByRole('button', { name: /Conectar portas/ }).click()
  await page.getByLabel('Primeira porta').selectOption({ label: 'Computador 1 / eth0' })
  await page.getByLabel('Segunda porta').selectOption({ label: 'Servidor 1 / eth0' })
  await page.getByRole('button', { name: 'Criar enlace' }).click()
  await fields(page, 'IPv4 de destino', '192.0.2.2')
  await speed(page)
  await execute(page)
  await done(page)
  await expect(page.getByText('3/3 respostas')).toBeVisible()
  await page.getByRole('combobox', { name: 'Protocolo', exact: true }).selectOption('ARP')
  await page.getByRole('button', { name: /ARP Request #/ }).first().click()
  await expect(page.getByText('ff:ff:ff:ff:ff:ff', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Fechar detalhes' }).click()
  await page.getByRole('combobox', { name: 'Protocolo', exact: true }).selectOption('ICMP')
  await expect(page.getByRole('button', { name: /echo-reply #/ }).first()).toBeVisible()
  await page.getByLabel('Enlace ativo').uncheck()
  await execute(page)
  await done(page)
  await expect(page.getByText('0/3 respostas')).toBeVisible()
  await nav(page, 'Diagnósticos').click()
  await expect(page.getByText('Enlace ou interface indisponível')).toBeVisible()
  expect(network).toEqual([])
})

test('corrige gateway e rota, valida laboratório e persiste o progresso', async ({ page }) => {
  await page.goto('/')
  await nav(page, 'Laboratórios').click()
  await page.locator('article').filter({ hasText: 'Rota interrompida' }).getByRole('button', { name: 'Abrir laboratório' }).click()
  await fields(page, 'Gateway padrão', '192.0.2.1')
  await page.getByRole('button', { name: 'Roteador A', exact: true }).press('Enter')
  await fields(page, 'Novo destino CIDR', '203.0.113.0/24')
  await fields(page, 'Novo próximo salto', '198.51.100.2')
  await page.getByLabel('Interface da nova rota').selectOption('rp1')
  await page.getByRole('button', { name: 'Adicionar rota' }).click()
  await speed(page)
  await execute(page)
  await done(page)
  await expect(page.getByText('Laboratório concluído: Rota interrompida')).toBeVisible()
  await expect(page.getByText('Salvo neste navegador')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Rota interrompida' })).toBeVisible()
  await nav(page, 'Laboratórios').click()
  await expect(page.locator('article').filter({ hasText: 'Rota interrompida' }).getByText('Concluído')).toBeVisible()
})

test('pausa, avança, cancela e recupera a execução', async ({ page }) => {
  await page.goto('/')
  await execute(page)
  await page.getByRole('button', { name: 'Pausar' }).click()
  await expect(page.getByText('Pausada', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Avançar evento' }).click()
  await page.getByRole('button', { name: 'Cancelar' }).click()
  await expect(page.getByText('Cancelada', { exact: true })).toBeVisible()
  await speed(page)
  await execute(page)
  await done(page)
  await expect(page.getByText('3/3 respostas')).toBeVisible()
})

test('calcula CIDR, edita por teclado e salva tema', async ({ page }) => {
  await page.goto('/')
  const node = page.getByRole('button', { name: 'Estação A', exact: true })
  const position = await node.getAttribute('transform')
  await node.press('ArrowRight')
  await expect(node).not.toHaveAttribute('transform', position!)
  await node.press('Control+z')
  await expect(node).toHaveAttribute('transform', position!)
  await nav(page, 'Calculadora CIDR').click()
  await page.getByLabel('IPv4 / prefixo').fill('192.0.2.10/31')
  await expect(page.getByText(/RFC 3021/)).toBeVisible()
  await expect(page.getByText('255.255.255.254', { exact: true })).toBeVisible()
  await page.getByLabel('Comparar com').fill('192.0.2.0/24')
  await expect(page.getByText('As sub-redes se sobrepõem.')).toBeVisible()
  await nav(page, 'Preferências').click()
  await page.getByLabel('Tema').selectOption('dark')
  await expect(page.locator('.shell')).toHaveAttribute('data-theme', 'dark')
  await page.reload()
  await expect(page.locator('.shell')).toHaveAttribute('data-theme', 'dark')
})

test('exporta SVG seguro, PNG, Markdown e importa JSON como nova cópia', async ({ page }) => {
  await page.goto('/')
  await page.getByLabel('Nome do dispositivo').fill('<script>alert(1)</script>')
  await page.getByLabel('Nome do dispositivo').blur()
  await page.getByText('Exportar ↓', { exact: true }).click()
  const exportFile = async (name: string) => {
    const promise = page.waitForEvent('download')
    await page.getByRole('button', { name, exact: true }).click()
    const file = await promise
    return readFile((await file.path())!)
  }
  const svg = (await exportFile('SVG')).toString()
  expect(svg).toContain('&lt;script&gt;')
  expect(svg).not.toContain('<script>')
  expect((await exportFile('PNG')).subarray(1, 4).toString()).toBe('PNG')
  expect((await exportFile('Markdown')).toString()).toContain('Dados de simulação')
  const json = JSON.parse((await exportFile('JSON')).toString())
  json.name = 'Importação fictícia'
  await page.getByLabel('Arquivo JSON da topologia').setInputFiles({
    name: 'rede.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(json)),
  })
  await expect(page.getByRole('heading', { name: 'Importação fictícia' })).toBeVisible()
  await expect(page.getByText('Salvo neste navegador')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Importação fictícia' })).toBeVisible()
})

for (const [width, height] of [[1920, 1080], [1440, 900], [768, 1024], [375, 812]]) {
  test('layout e captura ' + width + '×' + height, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Rede local' })).toBeVisible()
    await expect(page.getByText('Salvo neste navegador')).toBeVisible()
    expect(await page.locator('body').evaluate(body => body.scrollWidth)).toBeLessThanOrEqual(width)
    if (process.env.NETWORK_LAB_SCREENSHOTS === '1') {
      await mkdir('docs/screenshots', { recursive: true })
      await page.screenshot({ path: 'docs/screenshots/workspace-' + width + 'x' + height + '.png' })
    }
    await speed(page)
    await execute(page)
    await done(page)
    await expect(page.getByText('3/3 respostas')).toBeVisible()
  })
}

test('editor e worker com 100 nós e 200 enlaces', async ({ page }) => {
  const { scaleScenario } = await import('../scenarios')
  // Playwright runs this fixture on Node. The browser only receives a virtual JSON project.
  await page.goto('/')
  await expect(page.getByText('Salvo neste navegador')).toBeVisible()
  const init = await page.evaluate(() => performance.now())
  const topology = scaleScenario(100, 200)
  const start = performance.now()
  await page.getByLabel('Arquivo JSON da topologia').setInputFiles({
    name: 'escala.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(topology)),
  })
  await expect(page.getByText('100 nós', { exact: false }).filter({ hasText: '200 enlaces' })).toBeVisible()
  const importMs = performance.now() - start
  const node = page.getByRole('button', { name: 'Nó fictício 0', exact: true })
  const before = await node.getAttribute('transform')
  const inputStart = performance.now()
  await node.press('ArrowRight')
  await expect(node).not.toHaveAttribute('transform', before!)
  const interactionMs = performance.now() - inputStart
  await fields(page, 'IPv4 de destino', '192.0.2.20')
  await speed(page)
  const workerStart = performance.now()
  await execute(page)
  await done(page)
  const workerMs = performance.now() - workerStart
  await expect(page.getByText('3/3 respostas')).toBeVisible()
  const heap = await page.evaluate(() => (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize)
  console.log('Medições do Chromium', JSON.stringify({ pageReadyMs: init, importMs, interactionMs, workerMs, heap }))
})
