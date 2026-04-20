import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import path from 'node:path';
import { config } from './config.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';

import authRoutes      from './routes/auth.js';
import orderRoutes     from './routes/orders.js';
import diagnosisRoutes from './routes/diagnosis.js';
import repairRoutes    from './routes/repair.js';
import photoRoutes     from './routes/photos.js';
import referenceRoutes from './routes/reference.js';
import statsRoutes     from './routes/stats.js';
import scanRoutes      from './routes/scan.js';
import whatsappRoutes  from './routes/whatsapp.js';
import adminBranchRoutes from './routes/admin/branches.js';
import adminUserRoutes   from './routes/admin/users.js';
import workflowRoutes    from './routes/workflow.js';
import monitorRoutes     from './routes/monitor.js';

const app = express();

app.disable('x-powered-by');
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors({ origin: config.corsOrigin, credentials: true }));
app.use(express.json({ limit: '1mb' }));
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));

// Static serving for uploaded photos
app.use('/uploads', express.static(path.resolve(config.uploadDir), { maxAge: '7d' }));

app.get('/health', (_req, res) => res.json({ ok: true, service: 'workbench-api', ts: new Date().toISOString() }));

app.use('/auth',      authRoutes);
app.use('/orders',    orderRoutes);
app.use('/diagnosis', diagnosisRoutes);
app.use('/repair',    repairRoutes);
app.use('/photos',    photoRoutes);
app.use('/stats',     statsRoutes);
app.use('/scan',      scanRoutes);
app.use('/whatsapp',  whatsappRoutes);
app.use('/admin/branches', adminBranchRoutes);
app.use('/admin/users',    adminUserRoutes);
app.use('/workflow',  workflowRoutes);
app.use('/monitor',   monitorRoutes);
app.use('/',          referenceRoutes);   // exposes /branches /technicians /customers

app.use(notFound);
app.use(errorHandler);

app.listen(config.port, () => {
  console.log(`▲ workbench-api listening on :${config.port}`);
});
