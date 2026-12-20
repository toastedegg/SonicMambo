// One browser destination for lesson samples, local audio and browser monitoring.
// The ASIO host owns its separate low-latency monitor and optional Windows mirror.
type Routable = AudioContext & { setSinkId?: (id: string) => Promise<void> };
let selected = '';
const outputs = new Set<Routable>();
export const currentOutput = () => selected;
export async function registerOutput(context: Routable) {
  outputs.add(context);
  if (selected && context.setSinkId) {
    try {
      await context.setSinkId(selected);
    } catch {
      await changeOutput('');
      throw Error('Output disconnected. System default restored. Press play again.');
    }
  }
}
export function releaseOutput(ctx: AudioContext) {
  outputs.delete(ctx);
}
export async function changeOutput(id: string) {
  const live = [...outputs].filter((c) => c.state !== 'closed' && c.setSinkId);
  const results = await Promise.allSettled(live.map((c) => c.setSinkId!(id)));
  if (results.some((r) => r.status === 'rejected')) {
    await Promise.allSettled(live.map((c) => c.setSinkId!(selected)));
    throw Error('Output unavailable. Choose another device.');
  }
  selected = id;
}
