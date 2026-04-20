import { Router } from 'express';
import { prisma } from '../prisma.js';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { upload } from '../lib/upload.js';
import { PhotoCreateSchema } from '../schemas/index.js';
import { BadRequest, NotFound } from '../errors.js';

const r = Router();

// POST /photos — multipart upload. Accepts a single "file" plus form fields
// { orderId, type }. Stores on disk; stores the public URL in the database.
r.post('/', requireAuth, upload.single('file'), async (req, res, next) => {
  try {
    const parsed = PhotoCreateSchema.safeParse(req.body);
    if (!parsed.success) throw BadRequest('Invalid photo metadata', parsed.error.errors);
    if (!req.file) throw BadRequest('No file uploaded (field name must be "file")');

    const order = await prisma.order.findUnique({ where: { id: parsed.data.orderId } });
    if (!order) throw NotFound('Order not found');

    // Enforce ordering: "after" photos only once repair is complete.
    if (parsed.data.type === 'AFTER_FINAL' && !['QUALITY_CHECK','READY_FOR_RETURN','RETURNED_TO_SHOP','DELIVERED','CLOSED'].includes(order.status)) {
      throw BadRequest('Final photo can only be uploaded after the repair is complete');
    }

    const photo = await prisma.photo.create({
      data: {
        orderId: parsed.data.orderId,
        type: parsed.data.type,
        url: `/uploads/${req.file.filename}`,
        mime: req.file.mimetype,
        sizeBytes: req.file.size,
      },
    });
    res.status(201).json(photo);
  } catch (e) { next(e); }
});

// GET /photos/:orderId
r.get('/:orderId', requireAuth, async (req, res, next) => {
  try {
    const photos = await prisma.photo.findMany({
      where: { orderId: req.params.orderId },
      orderBy: { uploadedAt: 'asc' },
    });
    res.json(photos);
  } catch (e) { next(e); }
});

// DELETE /photos/:id — removes the row; file cleanup is a future job.
r.delete('/:id', requireAuth, async (req, res, next) => {
  try {
    await prisma.photo.delete({ where: { id: req.params.id } });
    res.status(204).end();
  } catch (e) { next(e); }
});

export default r;
