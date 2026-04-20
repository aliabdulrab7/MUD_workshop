import { z } from 'zod';

export const ItemTypeEnum  = z.enum(['RING','BRACELET','NECKLACE','EARRINGS','PENDANT','WATCH','BAND','OTHER']);
export const MaterialEnum  = z.enum(['GOLD','SILVER','PLATINUM','MIXED']);
export const PriorityEnum  = z.enum(['LOW','NORMAL','RUSH','HIGH','URGENT']);
export const StatusEnum    = z.enum(['RECEIVED','INSPECTION','WAITING_APPROVAL','IN_REPAIR','QUALITY_CHECK','READY_FOR_RETURN','RETURNED_TO_SHOP','DELIVERED','CLOSED']);
export const PhotoTypeEnum = z.enum(['BEFORE_FRONT','BEFORE_BACK','BEFORE_DAMAGE','AFTER_FINAL']);
export const RoleEnum      = z.enum(['SHOP','WORKSHOP','ADMIN']);
export const BranchTypeEnum = z.enum(['SHOP','WORKSHOP']);

// Admin: branch CRUD. `type` is accepted on create for symmetry but the route
// rejects new WORKSHOP-typed rows — per Docs/MULTI_BRANCH_SYSTEM.md there is
// exactly one workshop and it ships with the seed.
export const CreateBranchSchema = z.object({
  id:       z.string().min(2).max(40).regex(/^[a-z0-9-]+$/i, 'slug-style id only'),
  nameEn:   z.string().min(1),
  nameAr:   z.string().min(1),
  phone:    z.string().nullish(),
  location: z.string().nullish(),
  type:     BranchTypeEnum.optional(),
});

export const UpdateBranchSchema = z.object({
  nameEn:   z.string().min(1).optional(),
  nameAr:   z.string().min(1).optional(),
  phone:    z.string().nullish(),
  location: z.string().nullish(),
  isActive: z.boolean().optional(),
});

// Admin: user CRUD.
export const CreateUserSchema = z.object({
  email:    z.string().email(),
  password: z.string().min(8),
  name:     z.string().min(1),
  role:     RoleEnum,
  branchId: z.string().nullish(),
});

export const UpdateUserSchema = z.object({
  name:     z.string().min(1).optional(),
  role:     RoleEnum.optional(),
  branchId: z.string().nullish(),
  isActive: z.boolean().optional(),
});

export const ResetPasswordSchema = z.object({
  newPassword: z.string().min(8),
});

export const ChangePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword:     z.string().min(8),
});

export const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});

// `.nullish()` = `.optional().nullable()` — the frontend nulls out empty
// optional fields rather than omitting them, so accept both `null` and
// `undefined` on anything that isn't required. See CLAUDE.md for context.
export const CustomerSchema = z.object({
  name: z.string().min(1),
  nameAr: z.string().nullish(),
  phone: z.string().min(6),
});

export const CreateOrderSchema = z.object({
  customer: CustomerSchema,
  branchId: z.string().min(1),
  priority: PriorityEnum.nullish(),
  technicianId: z.string().nullish(),
  declaredValue: z.number().nonnegative().nullish(),
  intakeNotes: z.string().nullish(),
  etaAt: z.coerce.date().nullish(),
  items: z.array(z.object({
    itemType: ItemTypeEnum,
    material: MaterialEnum.nullish(),
    weight: z.number().positive().nullish(),
    stoneType: z.string().nullish(),
    description: z.string().nullish(),
    quantity: z.number().int().positive().default(1),
    intakeNotes: z.string().nullish(),
    customerRequest: z.string().nullish(),
  })).min(1, 'At least one jewelry item is required'),
  services: z.array(z.object({
    nameEn: z.string().min(1),
    nameAr: z.string().nullish(),
    price: z.number().nonnegative(),
  })).nullish(),
});

export const OrderListQuerySchema = z.object({
  status: StatusEnum.optional(),
  branchId: z.string().optional(),
  technicianId: z.string().optional(),
  priority: PriorityEnum.optional(),
  q: z.string().optional(),           // search over order number / customer name / phone
  mine: z.enum(['true','false']).optional(),
  // 'priority' → sort by priorityScore DESC, createdAt ASC (Docs/AUTO_PRIORITY_ENGINE.md §5)
  // 'newest'   → createdAt DESC (legacy default)
  sort: z.enum(['priority', 'newest']).optional(),
  take: z.coerce.number().int().positive().max(200).default(100),
  skip: z.coerce.number().int().nonnegative().default(0),
});

export const UpdateStatusSchema = z.object({
  status: StatusEnum,
  note: z.string().optional(),
});

// Docs/WORKFLOW_STATE_MACHINE_ENGINE.md §7 — declarative transition payload.
export const TransitionSchema = z.object({
  toState: StatusEnum,
  note: z.string().optional(),
});

export const DiagnosisSchema = z.object({
  orderId: z.string().min(1),
  problem: z.string().min(1),
  solution: z.string().min(1),
  materialsRequired: z.string().optional(),
  estimatedCost: z.number().nonnegative(),
  estimatedTimeHours: z.number().int().positive(),
});

export const RepairSchema = z.object({
  orderId: z.string().min(1),
  workDone: z.string().min(1),
  materialsAdded: z.string().optional(),
  finalWeight: z.number().positive().optional(),
  notes: z.string().optional(),
});

export const PhotoCreateSchema = z.object({
  orderId: z.string().min(1),
  type: PhotoTypeEnum,
});

export const UpdateOrderSchema = z.object({
  technicianId: z.string().nullable().optional(),
  priority: PriorityEnum.optional(),
  workshopNotes: z.string().optional(),
  etaAt: z.coerce.date().optional(),
});

export const ScanModeEnum = z.enum(['arrival', 'return', 'lookup', 'start', 'finish']);

export const ScanSchema = z.object({
  orderCode: z.string().min(3),
  mode: ScanModeEnum.default('lookup'),
  note: z.string().optional(),
  // Required on `finish` — becomes the RepairReport.workDone text.
  workDone: z.string().min(1).max(2000).optional(),
});

export const SendWhatsappSchema = z.object({
  orderId: z.string().min(1),
  message: z.string().min(1).max(2000),
  phone: z.string().min(6).optional(),
});

// Customer cost-approval decision. The token is 32 hex chars (16 bytes) — see
// diagnosis.js where it's minted. `note` is optional free-form feedback the
// customer can leave with a rejection/revision request.
export const ApprovalDecisionSchema = z.object({
  token: z.string().regex(/^[a-f0-9]{32}$/i, 'Invalid approval token'),
  decision: z.enum(['APPROVED', 'REJECTED']),
  note: z.string().max(1000).optional(),
});
