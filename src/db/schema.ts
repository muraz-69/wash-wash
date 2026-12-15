import {
  pgTable,
  uuid,
  text,
  boolean,
  integer,
  numeric,
  timestamp,
  index,
} from 'drizzle-orm/pg-core';

export const staff = pgTable('staff', {
  id: uuid('id').defaultRandom().primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull(),
  role: text('role').notNull().default('owner'), // 'owner' | 'counter' | 'wash'
  active: boolean('active').notNull().default(true),
  preferredLang: text('preferred_lang').notNull().default('en'), // 'en' | 'sw'
  pinHash: text('pin_hash'),
  pinSalt: text('pin_salt'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const customers = pgTable(
  'customers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull(),
    phoneNormalized: text('phone_normalized').notNull(),
    whatsappAllowed: boolean('whatsapp_allowed').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_customers_phone').on(table.phoneNormalized),
    index('idx_customers_name').on(table.name),
  ]
);

export const rates = pgTable('rates', {
  id: uuid('id').defaultRandom().primaryKey(),
  label: text('label').notNull(),
  unit: text('unit').notNull(), // 'kg' | 'piece' | 'bundle'
  priceMinor: integer('price_minor').notNull(), // in cents (KES * 100)
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const orders = pgTable(
  'orders',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ticketNo: text('ticket_no').notNull().unique(),
    paperTagNo: text('paper_tag_no'),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customers.id),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => staff.id),
    intakeMode: text('intake_mode').notNull().default('drop_off'), // 'drop_off' | 'shop_pickup'
    returnMode: text('return_mode').notNull().default('collect_at_shop'), // 'collect_at_shop' | 'delivery'
    broughtBy: text('brought_by').notNull().default('Customer'),
    collectedBy: text('collected_by').notNull().default('Customer'),
    pickupAddress: text('pickup_address'),
    pickupAt: timestamp('pickup_at', { withTimezone: true }),
    deliveryAddress: text('delivery_address'),
    deliveryAt: timestamp('delivery_at', { withTimezone: true }),
    pieces: integer('pieces'),
    weightKg: numeric('weight_kg', { precision: 10, scale: 3 }),
    readyAt: timestamp('ready_at', { withTimezone: true }).notNull(),
    readyAtActual: timestamp('ready_at_actual', { withTimezone: true }),
    status: text('status').notNull().default('Received'), // 'Received' | 'Washing' | 'Ready' | 'Out for delivery' | 'Handed over' | 'Cancelled'
    careChecked: boolean('care_checked').notNull().default(false),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelledReason: text('cancelled_reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    version: integer('version').notNull().default(1),
    requestKey: text('request_key').notNull().unique(),
  },
  (table) => [
    index('idx_orders_status_ready').on(table.status, table.readyAt),
    index('idx_orders_customer_id').on(table.customerId),
  ]
);

export const orderLines = pgTable(
  'order_lines',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id),
    rateId: uuid('rate_id').references(() => rates.id),
    label: text('label').notNull(),
    unit: text('unit').notNull(), // 'kg' | 'piece' | 'bundle'
    quantity: numeric('quantity', { precision: 10, scale: 3 }).notNull(),
    rateMinor: integer('rate_minor').notNull(), // copied at sale in cents
    included: boolean('included').notNull().default(false), // included lines contribute zero
  },
  (table) => [index('idx_order_lines_order_id').on(table.orderId)]
);

export const careNotes = pgTable(
  'care_notes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id),
    lineId: uuid('line_id').references(() => orderLines.id),
    item: text('item').notNull(),
    issue: text('issue').notNull(), // 'Stain' | 'Tear' | 'Loose button' | 'Colour may run' | 'Other'
    detail: text('detail').notNull(),
  },
  (table) => [index('idx_care_notes_order_id').on(table.orderId)]
);

export const orderEvents = pgTable(
  'order_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id),
    staffId: uuid('staff_id')
      .notNull()
      .references(() => staff.id),
    action: text('action').notNull(), // 'created' | 'status_change' | 'care_edit' | 'line_correction' | 'payment' | 'credit_decision' | 'handover' | 'delivery_failed'
    oldStatus: text('old_status'),
    newStatus: text('new_status'),
    reason: text('reason'),
    deltaMinor: integer('delta_minor').notNull().default(0), // signed charge delta or completed charge on handover
    deviceAt: timestamp('device_at', { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_order_events_order_id').on(table.orderId)]
);

export const payments = pgTable(
  'payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id),
    staffId: uuid('staff_id')
      .notNull()
      .references(() => staff.id),
    amountMinor: integer('amount_minor').notNull(), // positive integer cents
    method: text('method').notNull(), // 'Cash' | 'M-Pesa'
    reference: text('reference'),
    kind: text('kind').notNull().default('receipt'), // 'receipt' | 'reversal'
    reversesId: uuid('reverses_id'),
    reason: text('reason'),
    requestKey: text('request_key').notNull().unique(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_payments_order_id').on(table.orderId)]
);

export const expenses = pgTable('expenses', {
  id: uuid('id').defaultRandom().primaryKey(),
  category: text('category').notNull(), // 'detergent' | 'water' | 'electricity' | 'rent' | 'wages' | 'Other'
  amountMinor: integer('amount_minor').notNull(), // positive integer cents
  paidAt: timestamp('paid_at', { withTimezone: true }).notNull(),
  note: text('note'),
  staffId: uuid('staff_id')
    .notNull()
    .references(() => staff.id),
  reversesId: uuid('reverses_id'),
  reason: text('reason'),
  requestKey: text('request_key').notNull().unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const creditRequests = pgTable(
  'credit_requests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id),
    requestedBy: uuid('requested_by')
      .notNull()
      .references(() => staff.id),
    amountMinor: integer('amount_minor').notNull(),
    decision: text('decision').notNull().default('pending'), // 'pending' | 'approved' | 'declined'
    decidedBy: uuid('decided_by').references(() => staff.id),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    reason: text('reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_credit_requests_order_id').on(table.orderId)]
);

export const shopSettings = pgTable('shop_settings', {
  id: text('id').primaryKey(), // singleton 'default'
  shopName: text('shop_name').notNull().default('Laundry Desk'),
  location: text('location').notNull().default(''),
  phone: text('phone').notNull().default(''),
  mpesaType: text('mpesa_type').notNull().default('till'), // 'till' | 'paybill' | 'send_money'
  mpesaNumber: text('mpesa_number').notNull().default(''),
  mpesaAccount: text('mpesa_account').notNull().default(''),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const dayClosings = pgTable('day_closings', {
  id: uuid('id').defaultRandom().primaryKey(),
  businessDate: text('business_date').notNull().unique(), // Nairobi YYYY-MM-DD
  expectedCashMinor: integer('expected_cash_minor').notNull(),
  expectedMpesaMinor: integer('expected_mpesa_minor').notNull(),
  cashExpensesMinor: integer('cash_expenses_minor').notNull().default(0),
  countedCashMinor: integer('counted_cash_minor').notNull(),
  varianceMinor: integer('variance_minor').notNull(),
  staffNote: text('staff_note'),
  submittedBy: uuid('submitted_by')
    .notNull()
    .references(() => staff.id),
  submittedAt: timestamp('submitted_at', { withTimezone: true }).defaultNow().notNull(),
  verifiedBy: uuid('verified_by').references(() => staff.id),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  ownerNote: text('owner_note'),
  status: text('status').notNull().default('submitted'), // 'submitted' | 'verified'
});
