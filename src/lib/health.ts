export async function getHealthLiveness(): Promise<{
  alive: true;
  timestamp: string;
  uptimeSeconds: number;
}> {
  return {
    alive: true,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
  };
}
