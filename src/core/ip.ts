export function parseIP(ip: string): number {
  const parts = ip.split('.')
  if (parts.length !== 4 || parts.some(p => !/^(0|[1-9][0-9]{0,2})$/.test(p) || +p > 255)) {
    throw new Error('IPv4 inválido: ' + ip)
  }
  return parts.reduce((value, part) => value * 256 + +part, 0)
}

export function formatIP(value: number): string {
  if (!Number.isInteger(value) || value < 0 || value >= 2 ** 32) throw new Error('IPv4 fora do intervalo')
  return [24, 16, 8, 0].map(bits => Math.floor(value / 2 ** bits) % 256).join('.')
}

export function subnet(ip: string, prefix: number) {
  const address = parseIP(ip)
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) throw new Error('Prefixo inválido')
  const size = 2 ** (32 - prefix)
  const network = Math.floor(address / size) * size
  const end = network + size - 1
  const reserved = prefix < 31 ? 1 : 0
  return {
    address, prefix, network, end, size, usable: size - 2 * reserved,
    mask: formatIP(2 ** 32 - size), broadcast: reserved ? formatIP(end) : undefined,
    first: formatIP(network + reserved), last: formatIP(end - reserved),
    contains: (other: string) => {
      const value = parseIP(other)
      return network <= value && value <= end
    },
  }
}

export function cidr(input: string) {
  const [ip, bits, extra] = input.split('/')
  if (extra !== undefined || !/^(0|[1-9][0-9]?)$/.test(bits ?? '')) throw new Error('Use IPv4/prefixo')
  return subnet(ip, +bits)
}

export function overlaps(a: ReturnType<typeof subnet>, b: ReturnType<typeof subnet>) {
  return a.network <= b.end && b.network <= a.end
}

export function unicast(ip: string) {
  const value = parseIP(ip)
  return value >= 2 ** 24 && value < 224 * 2 ** 24 && Math.floor(value / 2 ** 24) !== 127
}
