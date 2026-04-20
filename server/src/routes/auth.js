import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { prisma } from '../prisma.js';
import { config } from '../config.js';
import { validate } from '../middleware/validate.js';
import { requireAuth } from '../middleware/auth.js';
import { LoginSchema, ChangePasswordSchema } from '../schemas/index.js';
import { Unauthorized, Unprocessable } from '../errors.js';

const r = Router();

function issueToken(user) {
  return jwt.sign(
    { sub: user.id, role: user.role, email: user.email },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn },
  );
}

r.post('/login', validate({ body: LoginSchema }), async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const user = await prisma.user.findUnique({ where: { email }, include: { branch: true } });
    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      throw Unauthorized('Invalid email or password');
    }
    if (user.isActive === false) throw Unauthorized('This account is deactivated.');
    res.json({
      token: issueToken(user),
      user: {
        id: user.id, email: user.email, name: user.name, role: user.role,
        branch: user.branch, mustChangePassword: user.mustChangePassword,
      },
    });
  } catch (e) { next(e); }
});

r.get('/me', requireAuth, (req, res) => {
  const { id, email, name, role, branch, mustChangePassword } = req.user;
  res.json({ user: { id, email, name, role, branch, mustChangePassword } });
});

// Users call this to clear the mustChangePassword flag after an admin reset.
// Requires the current password so a stolen token can't silently rotate it.
r.post('/change-password', requireAuth, validate({ body: ChangePasswordSchema }), async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;
    const ok = await bcrypt.compare(currentPassword, req.user.passwordHash);
    if (!ok) throw Unprocessable('Current password is incorrect');
    const passwordHash = await bcrypt.hash(newPassword, 10);
    await prisma.user.update({
      where: { id: req.user.id },
      data: { passwordHash, mustChangePassword: false },
    });
    res.json({ ok: true });
  } catch (e) { next(e); }
});

export default r;
