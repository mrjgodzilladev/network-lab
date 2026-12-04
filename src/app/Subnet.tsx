import { createMemo, createSignal, For, Show } from 'solid-js'
import { cidr, formatIP, overlaps } from '../core/ip'

export function Subnet() {
  const [input, setInput] = createSignal('192.0.2.10/24')
  const [second, setSecond] = createSignal('')
  const [split, setSplit] = createSignal('')
  const parse = (value: string) => { try { return cidr(value) } catch { return undefined } }
  const network = createMemo(() => parse(input()))
  return <section class="tool-page">
    <h1>Calculadora CIDR</h1>
    <div class="controls"><label>IPv4 / prefixo<input value={input()} onInput={e => setInput(e.currentTarget.value)} /></label>
    <label>Comparar com<input placeholder="192.0.2.128/25" value={second()} onInput={e => setSecond(e.currentTarget.value)} /></label></div>
    <Show when={network()} fallback={<p role="status">Informe um IPv4 e um prefixo entre /0 e /32.</p>}>{net => <>
      <dl class="facts">
        <dt>IPv4</dt><dd>{formatIP(net().address)}</dd><dt>Prefixo</dt><dd>/{net().prefix}</dd>
        <dt>Máscara decimal</dt><dd>{net().mask}</dd><dt>Máscara binária</dt><dd>{net().mask.split('.').map(o => (+o).toString(2).padStart(8, '0')).join('.')}</dd>
        <dt>Endereço de rede</dt><dd>{formatIP(net().network)}</dd><dt>Broadcast</dt><dd>{net().broadcast ?? 'Sem broadcast dirigido'}</dd>
        <dt>Primeiro / último utilizável</dt><dd>{net().first} / {net().last}</dd>
        <dt>Total / utilizável</dt><dd>{net().size.toLocaleString('pt-BR')} / {net().usable.toLocaleString('pt-BR')}</dd>
      </dl>
      <div class="bits" aria-label="Bits IPv4 de rede e host"><For each={net().address.toString(2).padStart(32, '0').split('')}>{(bit, i) =>
        <span classList={{ 'network-bit': i() < net().prefix }} title={i() < net().prefix ? 'Rede' : 'Host'}>{bit}</span>
      }</For></div><p>Os primeiros {net().prefix} bits representam a rede. Os {32 - net().prefix} restantes representam hosts.</p>
      <Show when={net().prefix === 31}><p>/31 utiliza os dois endereços em enlaces ponto a ponto (RFC 3021).</p></Show>
      <Show when={net().prefix === 32}><p>/32 representa um endereço individual.</p></Show>
      <Show when={net().prefix === 0}><p>/0 cobre o espaço IPv4 e costuma representar a rota padrão. As contagens são matemáticas e incluem blocos reservados.</p></Show>
      <Show when={second()}><p role="status">{parse(second()) ? overlaps(net(), parse(second())!) ? 'As sub-redes se sobrepõem.' : 'As sub-redes são disjuntas.' : 'A segunda sub-rede é inválida.'}</p></Show>
      <label>Dividir até o prefixo<input type="number" min={net().prefix + 1} max={Math.min(32, net().prefix + 6)} placeholder="Até 64 sub-redes" value={split()} onInput={e => setSplit(e.currentTarget.value)} /></label>
      <Show when={split()}><Show when={/^\d+$/.test(split()) && +split() > net().prefix && +split() <= Math.min(32, net().prefix + 6)} fallback={<p>Escolha um prefixo maior que o atual, com até 64 sub-redes.</p>}>
        <ol class="split"><For each={Array.from({ length: 2 ** (+split() - net().prefix) }, (_, i) => formatIP(net().network + i * 2 ** (32 - +split())) + '/' + split())}>{n => <li>{n}</li>}</For></ol>
      </Show></Show>
    </>}</Show>
  </section>
}
