// Admin-only branch management. Per Docs/MULTI_BRANCH_SYSTEM.md:
//  - admins can create/edit/deactivate SHOP branches
//  - admins CANNOT create additional WORKSHOP branches (exactly one exists)
// The single existing WORKSHOP row ships with the seed; edit is allowed but
// it cannot be deactivated (every order implicitly flows through it).

import { Router } from 'express';
import { prisma } from '../../prisma.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { CreateBranchSchema, UpdateBranchSchema } from '../../schemas/index.js';
import { Conflict, NotFound, Unprocessable } from '../../errors.js';

const r = Router();

r.use(requireAuth, requireRole('ADMIN'));

r.get('/', async (_req, res, next) => {
  try {
    const items = await prisma.branch.findMany({
      orderBy: [{ type: 'asc' }, { nameEn: 'asc' }],
      include: { _count: { select: { orders: true, users: true } } },
    });
    res.json({ items });
  } catch (e) { next(e); }
});

r.post('/', validate({ body: CreateBranchSchema }), async (req, res, next) => {
  try {
    const { type = 'SHOP', ...rest } = req.body;
    if (type === 'WORKSHOP') {
      throw Unprocessable('Only one WORKSHOP branch is permitted — the central workshop ships with the system.');
    }
    const existing = await prisma.branch.findUnique({ where: { id: rest.id } });
    if (existing) throw Conflict(`Branch id "${rest.id}" already exists`);
    const branch = await prisma.branch.create({ data: { ...rest, type } });
    res.status(201).json(branch);
  } catch (e) { next(e); }
});

r.patch('/:id', validate({ body: UpdateBranchSchema }), async (req, res, next) => {
  try {
    const existing = await prisma.branch.findUnique({ where: { id: req.params.id } });
    if (!existing) throw NotFound('Branch not found');
    if (existing.type === 'WORKSHOP' && req.body.isActive === false) {
      throw Unprocessable('The central workshop cannot be deactivated.');
    }
    const branch = await prisma.branch.update({ where: { id: req.params.id }, data: req.body });
    res.json(branch);
  } catch (e) { next(e); }
});

export default r;
