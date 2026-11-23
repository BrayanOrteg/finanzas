import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /**
   * Acceso desde el celular en la misma WiFi (desarrollo).
   * Next bloquea los recursos de desarrollo para orígenes distintos a
   * localhost; estos patrones dejan entrar a la red local (incluida la IP
   * que asigna el router por DHCP).
   */
  allowedDevOrigins: ["192.168.*.*", "10.*.*.*", "172.*.*.*", "*.local"],
  // Oculta el indicador flotante de Next en desarrollo (tapaba la UI en el celular).
  devIndicators: false,
  experimental: {
    serverActions: {
      bodySizeLimit: "8mb",
    },
  },
};

export default nextConfig;
