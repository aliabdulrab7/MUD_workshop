// Live Workflow Execution Monitor — SSE fan-out hub.
// Docs/LIVE_WORKFLOW_EXECUTION_MONITOR.md.
//
// Every order mutation route calls `publishOrderEvent` fire-and-forget.
// `addSubscriber(res)` attaches an Express response as an SSE stream; events
// are broadcast to every attached subscriber with no backlog (late joiners
// just see the live tail — callers refetch the snapshot to catch up).

const subscribers = new Set();

export function addSubscriber(res) {
  subscribers.add(res);
  res.on('close', () => subscribers.delete(res));
}

export function publishOrderEvent(event) {
  if (subscribers.size === 0) return;
  const payload = { ...event, timestamp: new Date().toISOString() };
  const frame = `event: order\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of subscribers) {
    try { res.write(frame); } catch { subscribers.delete(res); }
  }
}
