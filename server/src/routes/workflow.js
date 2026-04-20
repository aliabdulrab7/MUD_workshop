import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import { WORKFLOW_CONFIG } from '../workflow.js';

const r = Router();

// GET /workflow — declarative state-machine config (Docs/WORKFLOW_STATE_MACHINE_ENGINE.md §7).
// Clients can use this to render the map, validate transitions client-side,
// and keep the workflow viewer in sync without hard-coding the edge list.
r.get('/', requireAuth, (_req, res) => {
  res.json(WORKFLOW_CONFIG);
});

export default r;
