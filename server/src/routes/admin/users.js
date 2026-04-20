// Admin-only user management. Mirrors MULTI_BRANCH_SYSTEM.md §7 "Password
// management": admins can reset passwords (forcing change on next login) and
// deactivate accounts. Self-deactivation is blocked so an admin can't lock
// themselves out.

import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { prisma } from '../../prisma.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { CreateUserSchema, UpdateUserSchema, ResetPasswordSchema } from '../../schemas/index.js';
import { Conflict, NotFound, Unprocessable } from '../../errors.js';

const r = Router();

r.use(requireAuth, requireRole('ADMIN'));

const publicFields = {
  id: true, email: true, name: true, role: true, branchId: true,
  isActive: true, mustChangePassword: true, createdAt: true, updatedAt: true,
  branch: { select: { id: true, nameEn: true, nameAr: true, type: true } },
};

r.get('/', async (_req, res, next) => {
  try {
    const items = await prisma.user.findMany({
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
      select: publicFields,
    });
    res.json({ items });
  } catch (e) { next(e); }
});

r.post('/', validate({ body: CreateUserSchema }), async (req, res, next) => {
  try {
    const { email, password, name, role, branchId } = req.body;
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) throw Conflict('A user with that email already exists');
    const passwordHash = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: { email, name, role, branchId: branchId || null, passwordHash, mustChangePassword: true },
      select: publicFields,
    });
    res.status(201).json(user);
  } catch (e) { next(e); }
});

r.patch('/:id', validate({ body: UpdateUserSchema }), async (req, res, next) => {
  try {
    if (req.params.id === req.user.id && req.body.isActive === false) {
      throw Unprocessable('You cannot deactivate your own account.');
    }
    const existing = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!existing) throw NotFound('User not found');
    const user = await prisma.user.update({
      where: { id: req.params.id },
      data: req.body,
      select: publicFields,
    });
    res.json(user);
  } catch (e) { next(e); }
});

// Reset a user's password and force them to change it on next login. The
// admin chooses the temporary password; we don't email it — the UI shows it
// once so the admin can relay it out-of-band (WhatsApp, phone call, etc).
r.post('/:id/reset-password', validate({ body: ResetPasswordSchema }), async (req, res, next) => {
  try {
    const existing = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!existing) throw NotFound('User not found');
    const passwordHash = await bcrypt.hash(req.body.newPassword, 10);
    await prisma.user.update({
      where: { id: req.params.id },
      data: { passwordHash, mustChangePassword: true },
    });
    res.json({ ok: true });
  } catch (e) { next(e); }
});

export default r;
