// Seed script — mirrors the prototype's deterministic demo dataset.
// Produces 23 orders spanning every workflow state plus two demo accounts:
//   shop@workbench.sa   / password123   (SHOP, Nakheel)
//   workshop@workbench.sa / password123 (WORKSHOP)

import { PrismaClient, Role, OrderStatus, Priority, ItemType, Material } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

// Five SHOP branches (customer-facing intake) + one central WORKSHOP
// (repair centre). The WORKSHOP row is NOT used as an order's branchId —
// orders always belong to the shop that received them.
const SHOP_BRANCHES = [
  { id: 'riyadh-olaya',    nameEn: 'Riyadh · Olaya',    nameAr: 'الرياض · العليا',    phone: '966112345001', location: 'Olaya St, Riyadh' },
  { id: 'riyadh-nakheel',  nameEn: 'Riyadh · Nakheel',  nameAr: 'الرياض · النخيل',    phone: '966112345002', location: 'Nakheel Mall, Riyadh' },
  { id: 'jeddah-tahlia',   nameEn: 'Jeddah · Tahlia',   nameAr: 'جدة · التحلية',      phone: '966122345003', location: 'Tahlia St, Jeddah' },
  { id: 'dammam-corniche', nameEn: 'Dammam · Corniche', nameAr: 'الدمام · الكورنيش', phone: '966132345004', location: 'Corniche Rd, Dammam' },
  { id: 'madinah-quba',    nameEn: 'Madinah · Quba',    nameAr: 'المدينة · قباء',    phone: '966142345005', location: 'Quba Rd, Madinah' },
];

const WORKSHOP_BRANCH = {
  id: 'central-workshop',
  nameEn: 'Central Workshop',
  nameAr: 'الورشة المركزية',
  phone: '966112345000',
  location: 'Industrial Zone, Riyadh',
};

const BRANCHES = SHOP_BRANCHES;

const TECHNICIANS = [
  { id: 't1', nameEn: 'Khalid A.', nameAr: 'خالد ع.', skill: 'Stone setting' },
  { id: 't2', nameEn: 'Rania M.',  nameAr: 'رانيا م.', skill: 'Polishing' },
  { id: 't3', nameEn: 'Hassan B.', nameAr: 'حسن ب.',   skill: 'Soldering' },
  { id: 't4', nameEn: 'Noura S.',  nameAr: 'نورة س.',  skill: 'Engraving' },
  { id: 't5', nameEn: 'Majed F.',  nameAr: 'ماجد ف.',  skill: 'Repair' },
];

const PIECES = [
  { type: ItemType.RING,     en: 'Ring',     ar: 'خاتم' },
  { type: ItemType.BRACELET, en: 'Bracelet', ar: 'سوار' },
  { type: ItemType.NECKLACE, en: 'Necklace', ar: 'عقد' },
  { type: ItemType.EARRINGS, en: 'Earrings', ar: 'حلق' },
  { type: ItemType.WATCH,    en: 'Watch',    ar: 'ساعة' },
  { type: ItemType.PENDANT,  en: 'Pendant',  ar: 'قلادة' },
  { type: ItemType.BAND,     en: 'Band',     ar: 'دبلة' },
];

const CUSTOMERS = [
  { name: 'Mohammed Al-Otaibi', nameAr: 'محمد العتيبي',   phone: '966501234567' },
  { name: 'Sara Al-Dosari',     nameAr: 'سارة الدوسري',   phone: '966553214590' },
  { name: 'Yousef Al-Harbi',    nameAr: 'يوسف الحربي',    phone: '966547890102' },
  { name: 'Layla Al-Qahtani',   nameAr: 'ليلى القحطاني',  phone: '966566001122' },
  { name: 'Fahad Al-Rashid',    nameAr: 'فهد الرشيد',     phone: '966592334455' },
  { name: 'Hessa Al-Mutairi',   nameAr: 'حصة المطيري',    phone: '966530112233' },
  { name: 'Abdulrahman N.',     nameAr: 'عبدالرحمن ن.',   phone: '966558998877' },
  { name: 'Reem Al-Farsi',      nameAr: 'ريم الفارسي',    phone: '966501122334' },
  { name: 'Omar Al-Shehri',     nameAr: 'عمر الشهري',     phone: '966544557788' },
  { name: 'Ghada Al-Sulaiman',  nameAr: 'غادة السليمان',  phone: '966522887766' },
  { name: 'Turki Al-Ghamdi',    nameAr: 'تركي الغامدي',   phone: '966515678901' },
  { name: 'Maram Al-Zahrani',   nameAr: 'مرام الزهراني',  phone: '966539876543' },
];

const ISSUES = [
  { en: 'Broken clasp',         ar: 'كسر في الإبزيم' },
  { en: 'Missing stone',        ar: 'فقدان حجر' },
  { en: 'Polishing + rhodium',  ar: 'تلميع وروديوم' },
  { en: 'Resizing (−1)',        ar: 'تصغير مقاس (−1)' },
  { en: 'Resizing (+2)',        ar: 'تكبير مقاس (+2)' },
  { en: 'Deep scratch buffing', ar: 'إزالة خدش عميق' },
  { en: 'Chain weld',           ar: 'لحام السلسلة' },
  { en: 'Prong retipping',      ar: 'إعادة شوك الحجر' },
];

const SERVICES_POOL = [
  { nameEn: 'Rhodium plating', nameAr: 'طلاء روديوم', price: 180 },
  { nameEn: 'Prong retipping', nameAr: 'شوك الأحجار', price: 220 },
  { nameEn: 'Polish',          nameAr: 'تلميع',       price: 95 },
];

const STATUS_DIST = [
  'RECEIVED','RECEIVED','RECEIVED',
  'INSPECTION','INSPECTION',
  'WAITING_APPROVAL','WAITING_APPROVAL',
  'IN_REPAIR','IN_REPAIR','IN_REPAIR','IN_REPAIR',
  'QUALITY_CHECK','QUALITY_CHECK',
  'READY_FOR_RETURN','READY_FOR_RETURN','READY_FOR_RETURN',
  'RETURNED_TO_SHOP','RETURNED_TO_SHOP',
  'DELIVERED','DELIVERED','DELIVERED','DELIVERED',
  'CLOSED',
];

const STATUS_ORDER = [
  'RECEIVED','INSPECTION','WAITING_APPROVAL','IN_REPAIR',
  'QUALITY_CHECK','READY_FOR_RETURN','RETURNED_TO_SHOP','DELIVERED','CLOSED',
];

// Deterministic pseudo-random (mirror of prototype's seed=42)
function rnd(seed) {
  let s = seed % 2147483647; if (s <= 0) s += 2147483646;
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
}
function pad(n, w = 4) { return String(n).padStart(w, '0'); }

async function main() {
  console.log('→ Seeding database…');

  // Clean slate — order matters because of FKs.
  await prisma.orderHistory.deleteMany();
  await prisma.orderService.deleteMany();
  await prisma.photo.deleteMany();
  await prisma.diagnosisReport.deleteMany();
  await prisma.repairReport.deleteMany();
  await prisma.jewelryItem.deleteMany();
  await prisma.order.deleteMany();
  await prisma.customer.deleteMany();
  await prisma.technician.deleteMany();
  await prisma.user.deleteMany();
  await prisma.branch.deleteMany();

  // Branches + technicians
  for (const b of SHOP_BRANCHES) {
    await prisma.branch.create({ data: { ...b, type: 'SHOP' } });
  }
  await prisma.branch.create({ data: { ...WORKSHOP_BRANCH, type: 'WORKSHOP' } });
  for (const t of TECHNICIANS) await prisma.technician.create({ data: t });

  // Users — workshop user is attached to the central workshop branch.
  const passwordHash = await bcrypt.hash('password123', 10);
  await prisma.user.createMany({
    data: [
      { email: 'shop@workbench.sa',     name: 'Rania M. (Shop)',      role: Role.SHOP,     branchId: 'riyadh-nakheel',  passwordHash },
      { email: 'workshop@workbench.sa', name: 'Hassan B. (Workshop)', role: Role.WORKSHOP, branchId: 'central-workshop', passwordHash },
      { email: 'admin@workbench.sa',    name: 'Admin',                role: Role.ADMIN,                                  passwordHash },
    ],
  });

  // Customers (unique by phone)
  const createdCustomers = [];
  for (const c of CUSTOMERS) {
    createdCustomers.push(await prisma.customer.create({ data: c }));
  }

  // Orders — deterministic, mirrors prototype/src/data.jsx:makeOrders()
  const r = rnd(42);
  const pick = (arr) => arr[Math.floor(r() * arr.length)];
  const now = new Date('2026-04-18T10:40:00Z').getTime();

  for (let i = 0; i < STATUS_DIST.length; i++) {
    const status = STATUS_DIST[i];
    const cust = pick(createdCustomers);
    const piece = pick(PIECES);
    const branch = pick(BRANCHES);
    const tech = r() < 0.78 ? pick(TECHNICIANS) : null;
    const issue = pick(ISSUES);
    const hoursAgo = Math.floor(r() * 240) + 1;
    const etaDays = Math.floor(r() * 7) + 1;
    const value = Math.floor((r() * 4800) + 400);
    const quantity = r() < 0.8 ? 1 : Math.floor(r() * 3) + 2;
    const priority = r() < 0.12 ? Priority.RUSH : r() < 0.25 ? Priority.LOW : Priority.NORMAL;
    const orderNumber = 'WB-' + pad(2048 + i);
    const createdAt = new Date(now - hoursAgo * 3600 * 1000);
    const etaAt = new Date(now + etaDays * 24 * 3600 * 1000);

    const serviceCount = Math.floor(r() * 3) + 1;
    const services = SERVICES_POOL.slice(0, serviceCount);

    const order = await prisma.order.create({
      data: {
        orderNumber,
        status: status,
        priority,
        customerId: cust.id,
        branchId: branch.id,
        technicianId: tech?.id,
        declaredValue: value,
        intakeNotes: `${issue.en}. Customer requested original finish.`,
        workshopNotes: ['Soldering required at 2 points', 'Stone setting prongs worn', 'Polish after structural work'][Math.floor(r() * 3)],
        etaAt,
        createdAt,
        items: {
          create: [{
            itemType: piece.type,
            material: Material.GOLD,
            quantity,
            intakeNotes: issue.en,
            customerRequest: issue.en,
          }],
        },
        services: { create: services.map(s => ({ nameEn: s.nameEn, nameAr: s.nameAr, price: s.price })) },
      },
    });

    // Build history chain up to the current status
    const chain = STATUS_ORDER.slice(0, STATUS_ORDER.indexOf(status) + 1);
    for (let idx = 0; idx < chain.length; idx++) {
      const at = new Date(now - (hoursAgo - idx * (hoursAgo / (chain.length + 1))) * 3600 * 1000);
      await prisma.orderHistory.create({
        data: { orderId: order.id, status: chain[idx], updatedAt: at },
      });
    }

    // If the order has progressed past WAITING_APPROVAL, a diagnosis report must exist
    const idx = STATUS_ORDER.indexOf(status);
    if (idx >= STATUS_ORDER.indexOf('IN_REPAIR')) {
      await prisma.diagnosisReport.create({
        data: {
          orderId: order.id,
          problem: issue.en,
          solution: `Perform ${issue.en.toLowerCase()} following standard procedure.`,
          materialsRequired: serviceCount > 1 ? 'Solder, rhodium plating solution' : 'Solder',
          estimatedCost: value * 0.3,
          estimatedTimeHours: 4 + Math.floor(r() * 20),
        },
      });
    }

    // Finished repair if at READY_FOR_RETURN or later
    if (idx >= STATUS_ORDER.indexOf('READY_FOR_RETURN')) {
      await prisma.repairReport.create({
        data: {
          orderId: order.id,
          workDone: `${issue.en} completed. Finish polished and verified.`,
          materialsAdded: serviceCount > 1 ? 'Solder, rhodium' : 'Solder',
          finalWeight: 8 + r() * 20,
          notes: 'Delivered to QC; passed on first inspection.',
        },
      });
    }
  }

  console.log('✓ Seed complete.');
  console.log('  users:    shop@workbench.sa / workshop@workbench.sa / admin@workbench.sa  (password: password123)');
  console.log('  branches:', BRANCHES.length);
  console.log('  orders:  ', STATUS_DIST.length);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
