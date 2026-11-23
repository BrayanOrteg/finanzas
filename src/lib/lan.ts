import os from "node:os";

/**
 * IP local de la PC para abrir la app desde el celular en la misma WiFi.
 * Se prefieren los rangos domésticos (192.168.x / 10.x) sobre Docker o VPN.
 */
export function getLanAddress(): string | null {
  const candidates: string[] = [];
  for (const addresses of Object.values(os.networkInterfaces())) {
    for (const address of addresses ?? []) {
      if (address.family !== "IPv4" || address.internal) continue;
      candidates.push(address.address);
    }
  }

  const isDocker = (ip: string) => /^172\.(1[6-9]|2\d|3[01])\./.test(ip);
  const rank = (ip: string) => {
    if (ip.startsWith("192.168.")) return 0;
    if (ip.startsWith("10.")) return 1;
    if (isDocker(ip)) return 3;
    return 2;
  };

  return candidates.sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

export function getLanUrl(port = process.env.PORT ?? "3000"): string | null {
  const address = getLanAddress();
  return address ? `http://${address}:${port}` : null;
}
