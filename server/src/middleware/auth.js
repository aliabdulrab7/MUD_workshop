import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { prisma } from '../prisma.js';
import { Forbidden, Unauthorized } from '../errors.js';

export async function requireAuth(req, _res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) throw Unauthorized();
    let payload;
    try {
      payload = jwt.verify(token, config.jwtSecret);
    } catch {
      throw Unauthorized('Invalid or expired token');
    }
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      include: { branch: true },
    });
    if (!user) throw Unauthorized('Token references a user that no longer exists');
    if (user.isActive === false) throw Unauthorized('This account is deactivated.');
    req.user = user;
    next();
  } catch (e) {
    next(e);
  }
}

export function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.user) return next(Unauthorized());
    if (!roles.includes(req.user.role)) return next(Forbidden(`Requires role: ${roles.join(' or ')}`));
    next();
  };
}
